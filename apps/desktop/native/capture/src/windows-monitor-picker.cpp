// SPDX-License-Identifier: GPL-2.0-or-later
#include "windows-monitor-picker.h"
#include <obs.h>
#include <windows.h>
#include <commctrl.h>
#include <chrono>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <vector>
#include <utility>

namespace {
using Clock = std::chrono::steady_clock;
struct Choice {
    std::wstring label;
    std::string id;
};
struct DialogState {
    const std::function<bool()>& cancelled;
    Clock::time_point deadline;
    bool hasDefaultDisplay;
    bool closedByTimer = false;
};
std::wstring wide(const char* text)
{
    if (!text || !*text) return {};
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text, -1, nullptr, 0);
    if (size <= 1) return {};
    std::wstring result(size, L'\0');
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, text, -1, result.data(), size)) return {};
    result.pop_back();
    return result;
}
HRESULT CALLBACK onDialog(HWND window, UINT notification, WPARAM, LPARAM, LONG_PTR context)
{
    auto& state = *reinterpret_cast<DialogState*>(context);
    if (notification == TDN_CREATED) {
        // the picker is in a separate process and can open behind Electron.
        SetWindowPos(window, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
        SetForegroundWindow(window);
        if (!state.hasDefaultDisplay) {
            SendMessageW(window, TDM_ENABLE_BUTTON, IDOK, FALSE);
        }
        std::cout << "managed\tpicker-created\n" << std::flush;
    }
    if (notification == TDN_RADIO_BUTTON_CLICKED) {
        SendMessageW(window, TDM_ENABLE_BUTTON, IDOK, TRUE);
    }
    if (notification == TDN_TIMER) {
        if (state.cancelled()) {
            state.closedByTimer = true;
            std::cout << "managed\tpicker-supervisor-closed\n" << std::flush;
        } else if (Clock::now() >= state.deadline) {
            state.closedByTimer = true;
            std::cout << "managed\tpicker-timed-out\n" << std::flush;
        }
        if (state.closedByTimer) SendMessageW(window, TDM_CLICK_BUTTON, IDCANCEL, 0);
    }
    return S_OK;
}
}

std::string pickWindowsMonitor(const std::function<bool()>& cancelled)
{
    // OBS's D3D11 monitor_capture uses a persistent device string, not an
    // enumerated display index. Reject old/index-only implementations.
    std::unique_ptr<obs_properties_t, decltype(&obs_properties_destroy)> props(
        obs_get_source_properties("monitor_capture"), obs_properties_destroy);
    auto* monitors = props ? obs_properties_get(props.get(), "monitor_id") : nullptr;
    if (!monitors || obs_property_get_type(monitors) != OBS_PROPERTY_LIST ||
        obs_property_list_format(monitors) != OBS_COMBO_FORMAT_STRING) {
        throw std::runtime_error("Windows OBS monitor source does not expose supported display IDs");
    }
    std::vector<Choice> choices;
    for (size_t i = 0; i < obs_property_list_item_count(monitors); ++i) {
        const char* id = obs_property_list_item_string(monitors, i);
        auto label = wide(obs_property_list_item_name(monitors, i));
        if (!id || !*id || std::string(id) == "DUMMY" || label.empty()) continue;
        choices.push_back({std::move(label), id});
        if (choices.size() > 32) throw std::runtime_error("Too many Windows displays");
    }
    if (choices.empty()) throw std::runtime_error("No Windows display available");
    if (cancelled()) return {};
    std::vector<TASKDIALOG_BUTTON> buttons;
    for (size_t i = 0; i < choices.size(); ++i) {
        buttons.push_back({static_cast<int>(100 + i), choices[i].label.c_str()});
    }
    const bool singleDisplay = choices.size() == 1;
    DialogState state{cancelled, Clock::now() + std::chrono::seconds(60), singleDisplay};
    INITCOMMONCONTROLSEX controls{sizeof(controls), ICC_STANDARD_CLASSES};
    if (!InitCommonControlsEx(&controls)) throw std::runtime_error("Cannot initialize Windows source picker");
    TASKDIALOGCONFIG dialog{};
    dialog.cbSize = sizeof(dialog);
    dialog.dwFlags = static_cast<TASKDIALOG_FLAGS>(TDF_CALLBACK_TIMER | TDF_ALLOW_DIALOG_CANCELLATION |
        (singleDisplay ? 0 : TDF_NO_DEFAULT_RADIO_BUTTON));
    dialog.dwCommonButtons = static_cast<TASKDIALOG_COMMON_BUTTON_FLAGS>(TDCBF_OK_BUTTON | TDCBF_CANCEL_BUTTON);
    dialog.pszWindowTitle = L"Vibekord native capture (experimental)";
    dialog.pszMainInstruction = L"Select a display to share";
    dialog.pszContent = L"The entire selected display will be shared. Window and application audio capture are not enabled in this Windows build.";
    dialog.cRadioButtons = static_cast<UINT>(buttons.size());
    dialog.pRadioButtons = buttons.data();
    dialog.nDefaultButton = IDOK;
    if (singleDisplay) dialog.nDefaultRadioButton = buttons.front().nButtonID;
    dialog.pfCallback = onDialog;
    dialog.lpCallbackData = reinterpret_cast<LONG_PTR>(&state);
    int button = IDCANCEL, selected = 0;
    if (FAILED(TaskDialogIndirect(&dialog, &button, &selected, nullptr))) {
        throw std::runtime_error("Cannot open Windows source picker");
    }
    if (state.closedByTimer) return {};
    if (cancelled()) {
        std::cout << "managed\tpicker-supervisor-closed\n" << std::flush;
        return {};
    }
    if (button != IDOK || selected < 100 || static_cast<size_t>(selected - 100) >= choices.size()) {
        std::cout << "managed\tpicker-dismissed\n" << std::flush;
        return {};
    }
    std::cout << "managed\tpicker-confirmed\n" << std::flush;
    return choices[selected - 100].id;
}
