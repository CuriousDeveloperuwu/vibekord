// SPDX-License-Identifier: GPL-2.0-or-later
#include "windows-capture-source.h"
#include "windows-league-watcher.h"
#include "managed-input.h"

#include <obs.h>
#include <windows.h>
#include <atomic>
#include <charconv>
#include <chrono>
#include <cstdint>
#include <iostream>
#include <memory>
#include <mutex>
#include <string_view>

namespace {

struct WinrtCapture;

struct Capture {
    HMODULE library = LoadLibraryExW(L"libobs-winrt.dll", nullptr, LOAD_LIBRARY_SEARCH_APPLICATION_DIR);
    std::atomic<HWND> window{nullptr};
    HWND attemptedWindow = nullptr;
    std::chrono::steady_clock::time_point retryAt{};
    std::mutex access;
    HMONITOR monitor = nullptr;
    std::atomic<WinrtCapture*> handle{nullptr};
    bool attempted = false;
    std::unique_ptr<league_follow::Watcher> follow;
    std::optional<league_follow::Candidate> onAir, opening;
    WinrtCapture* pendingCapture = nullptr;
    std::chrono::steady_clock::time_point pendingDeadline{}, nextOpen{};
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
        follow.reset(); // join watcher before unloading libobs-winrt
        if (pendingCapture) freeCapture(pendingCapture);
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
        if (follow && (!onAir || !onAir->valid())) return nullptr;
        return capture && active(capture) ? capture : nullptr;
    }

    // Keep the old source on air until the replacement has received a texture.
    // The scene and its encoder never change. An invalid HWND is never rendered.
    void tickLeague()
    {
        const auto desired = follow->target();
        const auto now = std::chrono::steady_clock::now();
        WinrtCapture* retiredActive = nullptr;
        WinrtCapture* retiredPending = nullptr;
        bool switched = false;
        obs_enter_graphics();
        {
            const std::lock_guard lock(access);
            if (onAir && !onAir->valid()) {
                retiredActive = handle.exchange(nullptr);
                onAir.reset();
            }
            if (pendingCapture && (!desired || !opening || !opening->valid() ||
                    opening->key != desired->key || now >= pendingDeadline)) {
                retiredPending = pendingCapture;
                pendingCapture = nullptr;
                opening.reset();
            }
            const bool needsReplacement = desired && desired->valid() &&
                (!onAir || onAir->key != desired->key || !current() ||
                    !width(handle.load()) || !height(handle.load()));
            if (needsReplacement && !pendingCapture && !retiredPending && now >= nextOpen) {
                nextOpen = now + std::chrono::seconds(1);
                pendingCapture = initWindow(TRUE, desired->hwnd(), FALSE, FALSE);
                if (pendingCapture) {
                    opening = desired;
                    pendingDeadline = now + std::chrono::seconds(8);
                }
            }
            if (pendingCapture && opening && opening->valid() && active(pendingCapture) &&
                    width(pendingCapture) && height(pendingCapture)) {
                auto* old = handle.exchange(pendingCapture);
                if (old) retiredActive = old;
                pendingCapture = nullptr;
                onAir = std::move(opening);
                opening.reset();
                follow->committed(onAir->key);
                switched = true;
            }
        }
        obs_leave_graphics();
        if (retiredPending) freeCapture(retiredPending);
        if (retiredActive) freeCapture(retiredActive);
        if (switched) std::cout << "managed\tleague-target-updated\n" << std::flush;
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
        const auto separator = target.find(':', 7);
        const auto value = target.substr(7, separator == std::string_view::npos
            ? std::string_view::npos : separator - 7);
        if (!parseNumber(value, handle) || !handle) return nullptr;
        capture->window = reinterpret_cast<HWND>(handle);
        if (!IsWindow(capture->window.load())) return nullptr;
        if (managedWindowFollow) {
            if (separator == std::string_view::npos) return nullptr;
            try {
                capture->follow = league_follow::start(capture->window.load(),
                    league_follow::decodeRoot(target.substr(separator + 1)));
            } catch (...) { return nullptr; }
            if (!capture->follow) return nullptr;
        } else if (separator != std::string_view::npos) return nullptr;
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
        if (capture.follow) { capture.tickLeague(); return; }
        const auto window = capture.window.load();
        const bool sameWindow = capture.attempted && capture.attemptedWindow == window;
        if (sameWindow && std::chrono::steady_clock::now() < capture.retryAt) return;
        capture.attempted = true;
        capture.attemptedWindow = window;
        capture.retryAt = std::chrono::steady_clock::time_point::max();
        obs_enter_graphics();
        WinrtCapture* next = nullptr;
        if (window && IsWindow(window))
            next = capture.initWindow(TRUE, window, FALSE, FALSE);
        if (capture.monitor)
            next = capture.initMonitor(TRUE, capture.monitor, FALSE);
        WinrtCapture* previous = nullptr;
        if (next) {
            const std::lock_guard lock(capture.access);
            previous = capture.handle.exchange(next);
        }
        obs_leave_graphics();
        if (previous) capture.freeCapture(previous);
        if (!next) {
            if (window) capture.retryAt = std::chrono::steady_clock::now() + std::chrono::seconds(1);
            if (!sameWindow) std::cout << "managed\tfailure\twgc-open-failed\t0\n" << std::flush;
        }
    };
    info.video_render = [](void* data, gs_effect_t*) {
        auto& capture = *static_cast<Capture*>(data);
        const std::lock_guard lock(capture.access);
        if (auto* handle = capture.current()) capture.render(handle);
    };
    info.get_width = [](void* data) -> uint32_t {
        auto& capture = *static_cast<Capture*>(data);
        const std::lock_guard lock(capture.access);
        auto* handle = capture.current();
        return handle ? capture.width(handle) : 0;
    };
    info.get_height = [](void* data) -> uint32_t {
        auto& capture = *static_cast<Capture*>(data);
        const std::lock_guard lock(capture.access);
        auto* handle = capture.current();
        return handle ? capture.height(handle) : 0;
    };
    info.video_get_color_space = [](void* data, size_t count, const gs_color_space* preferred) {
        auto& capture = *static_cast<Capture*>(data);
        const std::lock_guard lock(capture.access);
        auto* handle = capture.current();
        const auto actual = handle ? capture.colorSpace(handle) : GS_CS_SRGB;
        for (size_t i = 0; i < count; ++i) {
            if (preferred[i] == actual) return actual;
        }
        return count ? preferred[count - 1] : actual;
    };
    obs_register_source(&info);
}
