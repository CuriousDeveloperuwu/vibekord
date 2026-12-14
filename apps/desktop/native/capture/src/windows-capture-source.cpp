// SPDX-License-Identifier: GPL-2.0-or-later
#include "windows-capture-source.h"

#include <obs.h>
#include <windows.h>
#include <atomic>
#include <charconv>
#include <cstdint>
#include <memory>
#include <string_view>

namespace {

struct WinrtCapture;

struct Capture {
    HMODULE library = LoadLibraryExW(L"libobs-winrt.dll", nullptr, LOAD_LIBRARY_SEARCH_APPLICATION_DIR);
    HWND window = nullptr;
    HMONITOR monitor = nullptr;
    std::atomic<WinrtCapture*> handle{nullptr};
    bool attempted = false;
    FARPROC import(const char* name) const { return GetProcAddress(library, name); }
    using InitWindow = WinrtCapture* (*)(BOOL, HWND, BOOL, BOOL);
    using InitMonitor = WinrtCapture* (*)(BOOL, HMONITOR, BOOL);
    using Free = void (*)(WinrtCapture*);
    using Active = BOOL (*)(const WinrtCapture*);
    using Render = void (*)(WinrtCapture*);
    using Dimension = uint32_t (*)(const WinrtCapture*);
    using ColorSpace = gs_color_space (*)(const WinrtCapture*);
    InitWindow initWindow = nullptr;
    InitMonitor initMonitor = nullptr;
    Free freeCapture = nullptr;
    Active active = nullptr;
    Render render = nullptr;
    Dimension width = nullptr;
    Dimension height = nullptr;
    ColorSpace colorSpace = nullptr;

    ~Capture()
    {
        if (auto* capture = handle.load()) freeCapture(capture);
        if (library) FreeLibrary(library);
    }

    bool load()
    {
        if (!library) return false;
        initWindow = reinterpret_cast<InitWindow>(import("winrt_capture_init_window"));
        initMonitor = reinterpret_cast<InitMonitor>(import("winrt_capture_init_monitor"));
        freeCapture = reinterpret_cast<Free>(import("winrt_capture_free"));
        active = reinterpret_cast<Active>(import("winrt_capture_active"));
        render = reinterpret_cast<Render>(import("winrt_capture_render"));
        width = reinterpret_cast<Dimension>(import("winrt_capture_width"));
        height = reinterpret_cast<Dimension>(import("winrt_capture_height"));
        colorSpace = reinterpret_cast<ColorSpace>(import("winrt_capture_get_color_space"));
        return initWindow && initMonitor && freeCapture && active && render && width && height && colorSpace;
    }

    WinrtCapture* current() const
    {
        auto* capture = handle.load();
        return capture && active(capture) ? capture : nullptr;
    }
};

template<typename T>
bool parseNumber(std::string_view text, T& out)
{
    const auto result = std::from_chars(text.data(), text.data() + text.size(), out);
    return result.ec == std::errc{} && result.ptr == text.data() + text.size();
}

void* create(obs_data_t* settings, obs_source_t*)
{
    std::string_view target = obs_data_get_string(settings, "target");
    auto capture = std::make_unique<Capture>();
    if (!capture->load()) return nullptr;
    if (target.substr(0, 7) == "window:") {
        std::uintptr_t handle = 0;
        if (!parseNumber(target.substr(7), handle) || !handle) return nullptr;
        capture->window = reinterpret_cast<HWND>(handle);
        if (!IsWindow(capture->window)) return nullptr;
    } else if (target.substr(0, 7) == "screen:") {
        target.remove_prefix(7);
        const auto separator = target.find(':');
        POINT center{};
        if (separator == std::string_view::npos ||
            !parseNumber(target.substr(0, separator), center.x) ||
            !parseNumber(target.substr(separator + 1), center.y)) return nullptr;
        capture->monitor = MonitorFromPoint(center, MONITOR_DEFAULTTONULL);
        if (!capture->monitor) return nullptr;
    } else {
        return nullptr;
    }
    return capture.release();
}

} // namespace

void registerWindowsCaptureSource()
{
    obs_source_info info{};
    info.id = windowsCaptureSourceId;
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW | OBS_SOURCE_DO_NOT_DUPLICATE | OBS_SOURCE_SRGB;
    info.get_name = [](void*) { return "Vibekord Windows Graphics Capture"; };
    info.create = create;
    info.destroy = [](void* data) { delete static_cast<Capture*>(data); };
    info.video_tick = [](void* data, float) {
        auto& capture = *static_cast<Capture*>(data);
        if (capture.attempted) return;
        // the WGC session is tied to the selected HWND or HMONITOR and is
        // never rebound by title when the source closes.
        capture.attempted = true;
        obs_enter_graphics();
        if (capture.window && IsWindow(capture.window))
            capture.handle = capture.initWindow(TRUE, capture.window, FALSE, FALSE);
        if (capture.monitor)
            capture.handle = capture.initMonitor(TRUE, capture.monitor, FALSE);
        obs_leave_graphics();
    };
    info.video_render = [](void* data, gs_effect_t*) {
        const auto& capture = *static_cast<Capture*>(data);
        if (auto* handle = capture.current()) capture.render(handle);
    };
    info.get_width = [](void* data) -> uint32_t {
        const auto& capture = *static_cast<Capture*>(data);
        auto* handle = capture.current();
        return handle ? capture.width(handle) : 0;
    };
    info.get_height = [](void* data) -> uint32_t {
        const auto& capture = *static_cast<Capture*>(data);
        auto* handle = capture.current();
        return handle ? capture.height(handle) : 0;
    };
    info.video_get_color_space = [](void* data, size_t count, const gs_color_space* preferred) {
        const auto& capture = *static_cast<Capture*>(data);
        auto* handle = capture.current();
        const auto actual = handle ? capture.colorSpace(handle) : GS_CS_SRGB;
        for (size_t i = 0; i < count; ++i) {
            if (preferred[i] == actual) return actual;
        }
        return count ? preferred[count - 1] : actual;
    };
    obs_register_source(&info);
}
