// SPDX-License-Identifier: GPL-2.0-or-later
#include "windows-capture-source.h"
#include "windows-league-watcher.h"
#include "windows-capture-target.h"
#include "windows-capture-stage.h"
#include "managed-input.h"

#include <obs.h>
#include <util/windows/window-helpers.h>
#include <windows.h>
#include <atomic>
#include <chrono>
#include <iostream>
#include <memory>
#include <mutex>
#include <string>
#include <utility>

namespace {
using Clock = std::chrono::steady_clock;
using league_follow::Candidate;
using league_follow::Key;

std::shared_ptr<league_follow::Process> audioProcess;
struct WinrtCapture;

struct Dstr {
    dstr value{};
    ~Dstr() { dstr_free(&value); }
    std::string string() const { return value.array ? value.array : ""; }
};
std::wstring titleOf(HWND window) {
    // Limit allocations and reject truncated/empty titles, not a wildcard.
    wchar_t text[4096]{};
    const int size = GetWindowTextW(window, text, 4096);
    if (size <= 0 || size >= 4095) return {};
    return std::wstring(text, static_cast<size_t>(size));
}
std::wstring executableOf(const Candidate& candidate) {
    if (!candidate.valid()) return {};
    std::wstring value(32768, L'\0');
    DWORD size = static_cast<DWORD>(value.size());
    if (!QueryFullProcessImageNameW(candidate.process->handle, 0, value.data(), &size)) return {};
    value.resize(size);
    return league_follow::normalized(std::move(value));
}
std::wstring classOf(HWND window) {
    wchar_t text[256]{};
    const int size = GetClassNameW(window, text, 256);
    return size > 0 && size < 255 ? std::wstring(text, size) : std::wstring{};
}
struct RestartIdentity {
    std::wstring executable, windowClass, title;
    static RestartIdentity from(const Candidate& candidate) {
        return {executableOf(candidate), classOf(candidate.hwnd()), titleOf(candidate.hwnd())};
    }
    std::optional<Candidate> find(bool game) const {
        if (executable.empty() || windowClass.empty() || (!game && title.empty())) return {};
        struct Match { const RestartIdentity& identity; bool game; std::optional<Candidate> candidate; bool ambiguous = false; };
        Match result{*this, game, std::nullopt};
        const auto enumerated = EnumWindows([](HWND window, LPARAM opaque) -> BOOL {
            auto& match = *reinterpret_cast<Match*>(opaque);
            RECT rect{};
            if (!IsWindowVisible(window) || IsIconic(window) || GetWindow(window, GW_OWNER) ||
                !GetClientRect(window, &rect) || rect.right - rect.left < 320 || rect.bottom - rect.top < 180 ||
                !league_follow::equal(classOf(window), match.identity.windowClass) ||
                (!match.game && !league_follow::equal(titleOf(window), match.identity.title))) return TRUE;
            DWORD pid = 0;
            if (!GetWindowThreadProcessId(window, &pid)) return TRUE;
            bool complete = true;
            auto process = league_follow::openIdentity(pid, complete);
            if (!process) { match.ambiguous = true; return FALSE; }
            auto candidate = league_follow::makeCandidate(window, process);
            if (!candidate.valid() || !league_follow::equal(executableOf(candidate), match.identity.executable)) return TRUE;
            if (match.candidate) { match.ambiguous = true; return FALSE; }
            match.candidate = std::move(candidate);
            return TRUE;
        }, reinterpret_cast<LPARAM>(&result));
        return enumerated && !result.ambiguous ? result.candidate : std::nullopt;
    }
};
std::string escapeWindowField(const std::string& field) {
    std::string encoded;
    for (char c : field) {
        if (c == '#') encoded += "#22";
        else if (c == ':') encoded += "#3A";
        else encoded += c;
    }
    return encoded;
}
struct Match {
    std::wstring wideTitle;
    std::string title, cls, exe;
    bool uniqueTitle(const Candidate& target) const {
        if (!target.valid() || wideTitle.empty() ||
            !league_follow::equal(titleOf(target.hwnd()), wideTitle)) return false;
        // OBS 33's TITLE priority matches by title alone. Reject duplicate
        // titles and verify the actual OBS lookup resolves to the approved HWND.
        struct Context { const std::wstring& title; HWND selected; bool duplicate = false; };
        Context ctx{wideTitle, target.hwnd()};
        if (!EnumWindows([](HWND window, LPARAM opaque) -> BOOL {
            auto& ctx = *reinterpret_cast<Context*>(opaque);
            if (window != ctx.selected && IsWindowVisible(window) &&
                    league_follow::equal(titleOf(window), ctx.title)) ctx.duplicate = true;
            return TRUE;
        }, reinterpret_cast<LPARAM>(&ctx)) || ctx.duplicate) return false;
        return true;
    }
    bool valid(const Candidate& target) const {
        if (!uniqueTitle(target)) return false;
        return ms_find_window(INCLUDE_MINIMIZED, WINDOW_PRIORITY_TITLE,
            cls.c_str(), title.c_str(), exe.c_str()) == target.hwnd();
    }
    std::string encoded() const {
        return escapeWindowField(title) + ":" + escapeWindowField(cls) + ":" + escapeWindowField(exe);
    }
};
std::optional<Match> matchFor(const Candidate& target) {
    if (!target.valid() || ms_is_uwp_window(target.hwnd())) return {};
    Dstr title, cls, exe;
    ms_get_window_title(&title.value, target.hwnd());
    ms_get_window_class(&cls.value, target.hwnd());
    if (!ms_get_window_exe(&exe.value, target.hwnd())) return {};
    Match match{titleOf(target.hwnd()), title.string(), cls.string(), exe.string()};
    if (match.title.empty() || match.cls.empty() || match.exe.empty() ||
        match.cls == "dwm" || !match.valid(target)) return {};
    return match;
}
struct GameHook {
    Candidate target;
    Match match;
    obs_source_t* source = nullptr;
    Clock::time_point deadline = Clock::now() + std::chrono::seconds(8);
    bool verified = true, wasReady = false;
    GameHook(Candidate candidate, Match windowMatch)
        : target(std::move(candidate)), match(std::move(windowMatch)) {}
    ~GameHook() {
        if (source) {
            obs_source_dec_showing(source);
            obs_source_release(source);
        }
    }
    bool ready() const {
        return source && verified && target.valid() &&
            league_follow::equal(titleOf(target.hwnd()), match.wideTitle) &&
            obs_source_get_width(source) && obs_source_get_height(source);
    }
};
std::unique_ptr<GameHook> createGame(const Candidate& target) {
    auto match = matchFor(target);
    if (!match) return {};
    auto hook = std::make_unique<GameHook>(target, std::move(*match));
    std::unique_ptr<obs_data_t, decltype(&obs_data_release)> settings(obs_data_create(), obs_data_release);
    if (!settings) return {};
    obs_data_set_string(settings.get(), "capture_mode", "window");
    obs_data_set_string(settings.get(), "window", hook->match.encoded().c_str());
    obs_data_set_int(settings.get(), "priority", WINDOW_PRIORITY_TITLE);
    obs_data_set_bool(settings.get(), "capture_cursor", true);
    obs_data_set_bool(settings.get(), "capture_overlays", false);
    obs_data_set_bool(settings.get(), "capture_audio", false);
    // Never switch to any-fullscreen, hotkey, or anti-cheat compatibility mode.
    obs_data_set_bool(settings.get(), "anti_cheat_hook", false);
    hook->source = obs_source_create_private("game_capture", "Vibekord approved game", settings.get());
    if (!hook->source) return {};
    obs_source_inc_showing(hook->source);
    return hook;
}

struct Capture {
    HMODULE library = LoadLibraryExW(L"libobs-winrt.dll", nullptr, LOAD_LIBRARY_SEARCH_APPLICATION_DIR);
    HWND window = nullptr;
    HMONITOR monitor = nullptr;
    std::mutex access;
    WinrtCapture* handle = nullptr;
    std::optional<Candidate> fixed, onAir, opening;
    RestartIdentity restartIdentity;
    league_follow::Role lastLeagueRole = league_follow::Role::Client;
    std::unique_ptr<league_follow::Watcher> follow;
    WinrtCapture* pendingCapture = nullptr;
    Clock::time_point pendingDeadline{}, nextOpen{}, fixedDeadline{};
    // Only the helper's control thread creates/releases game_capture sources.
    std::unique_ptr<GameHook> game;
    std::optional<Key> attemptedGame;
    Clock::time_point nextGameCheck{};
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

    ~Capture() {
        std::atomic_store(&audioProcess, std::shared_ptr<league_follow::Process>{});
        game.reset();
        follow.reset();
        if (pendingCapture) freeCapture(pendingCapture);
        if (handle) freeCapture(handle);
        if (library) FreeLibrary(library);
    }
    bool load() {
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
    std::optional<Candidate> desired() const {
        return follow ? follow->target() : fixed;
    }
    bool gameReadyFor(const std::optional<Candidate>& candidate) const {
        return game && candidate && game->target.key == candidate->key && game->ready();
    }
    WinrtCapture* current() const {
        if (follow && (!onAir || !onAir->valid())) return nullptr;
        if (!follow && fixed && !fixed->valid()) return nullptr;
        if (window && !IsWindow(window) && !follow) return nullptr;
        return handle && active(handle) ? handle : nullptr;
    }
    const std::optional<Candidate>& committed() const { return follow ? onAir : fixed; }

    void publishAudio() {
        if (!managedApplicationAudio) return;
        auto& candidate = committed();
        auto* wgc = current();
        const bool ready = gameReadyFor(candidate) || (wgc && width(wgc) && height(wgc));
        const auto process = ready && candidate && candidate->valid() ? candidate->process : nullptr;
        std::atomic_store(&audioProcess, process);
    }

    // Re-evaluate the OBS matcher outside the graphics lock. This does not
    // authorize arbitrary replacements: one attempt per approved process/HWND.
    void pumpGame() {
        if (!managedGameCapture || Clock::now() < nextGameCheck) return;
        nextGameCheck = Clock::now() + std::chrono::milliseconds(100);
        auto target = desired();
        if (follow && target && target->key.role != league_follow::Role::Game) target.reset();
        if (target && !target->valid()) target.reset();
        std::unique_ptr<GameHook> retired;
        bool tryOpen = false;
        // the control thread alone mutates game; OBS getters read it under access.
        const bool stillMatched = game && target && game->target.key == target->key &&
            game->match.valid(game->target);
        {
            const std::lock_guard lock(access);
            if (game) {
                game->verified = stillMatched;
                const bool ready = game->ready();
                if (ready && !game->wasReady) {
                    game->wasReady = true;
                    std::cout << "managed\tgame-capture-ready\n" << std::flush;
                }
                if (!game->verified || (!ready && (game->wasReady || Clock::now() >= game->deadline))) {
                    retired = std::move(game);
                    std::cout << "managed\tgame-capture-fallback\n" << std::flush;
                }
            }
            if (target && !game && (!attemptedGame || *attemptedGame != target->key)) {
                attemptedGame = target->key;
                tryOpen = true;
            }
        }
        retired.reset();
        if (!tryOpen) return;
        auto next = createGame(*target);
        if (!next) {
            std::cout << "managed\tgame-capture-fallback\n" << std::flush;
            return;
        }
        const std::lock_guard lock(access);
        game = std::move(next);
    }

    void tickLeague() {
        const auto now = Clock::now();
        WinrtCapture* retiredActive = nullptr;
        WinrtCapture* retiredPending = nullptr;
        bool switched = false;
        obs_enter_graphics();
        {
            const std::lock_guard lock(access);
            if (follow) {
                const auto target = desired();
                if (onAir && !onAir->valid()) {
                    retiredActive = std::exchange(handle, nullptr);
                    onAir.reset();
                }
                const bool hookReady = gameReadyFor(target);
                if (pendingCapture && (!target || !opening || !opening->valid() ||
                        opening->key != target->key || now >= pendingDeadline || hookReady)) {
                    retiredPending = std::exchange(pendingCapture, nullptr);
                    opening.reset();
                }
                if (hookReady) {
                    if (handle) retiredActive = std::exchange(handle, nullptr);
                    if (!onAir || onAir->key != target->key) {
                        onAir = target;
                        follow->committed(onAir->key);
                        lastLeagueRole = onAir->key.role;
                        switched = true;
                    }
                } else {
                    const bool needsReplacement = target && target->valid() &&
                        (!onAir || onAir->key != target->key || !current() ||
                            !width(handle) || !height(handle));
                    if (needsReplacement && !pendingCapture && !retiredPending && now >= nextOpen) {
                        nextOpen = now + std::chrono::seconds(1);
                        pendingCapture = initWindow(TRUE, target->hwnd(), FALSE, FALSE);
                        if (pendingCapture) {
                            opening = target;
                            pendingDeadline = now + std::chrono::seconds(8);
                        }
                    }
                    if (pendingCapture && opening && opening->valid() && active(pendingCapture) &&
                            width(pendingCapture) && height(pendingCapture)) {
                        if (handle) retiredActive = handle;
                        handle = std::exchange(pendingCapture, nullptr);
                        switched = !onAir || onAir->key != opening->key;
                        onAir = std::move(opening);
                        opening.reset();
                        follow->committed(onAir->key);
                        lastLeagueRole = onAir->key.role;
                    }
                }
                publishAudio();
            }
        }
        obs_leave_graphics();
        if (retiredPending) freeCapture(retiredPending);
        if (retiredActive) freeCapture(retiredActive);
        if (switched) std::cout << "managed\tleague-target-updated\n" << std::flush;
    }

    void tickFixed() {
        WinrtCapture* retired = nullptr;
        std::optional<Candidate> restarted;
        std::optional<Key> original;
        RestartIdentity identity;
        bool gameCapture = false;
        {
            const std::lock_guard lock(access);
            if (fixed && !fixed->valid() && Clock::now() >= nextOpen) {
                original = fixed->key;
                identity = restartIdentity;
                gameCapture = managedGameCapture;
            }
        }
        if (original) restarted = identity.find(gameCapture);
        obs_enter_graphics();
        {
            const std::lock_guard lock(access);
            if (restarted && restarted->valid() && fixed && original && fixed->key == *original &&
                    !fixed->valid() && league_follow::equal(classOf(restarted->hwnd()), identity.windowClass) &&
                    (gameCapture || league_follow::equal(titleOf(restarted->hwnd()), identity.title))) {
                fixed = std::move(restarted);
                window = fixed->hwnd();
                retired = std::exchange(handle, nullptr);
                fixedDeadline = {};
            }
            if (gameReadyFor(fixed)) {
                if (handle) retired = std::exchange(handle, nullptr);
            } else if (Clock::now() >= nextOpen &&
                (!current() || ((!width(handle) || !height(handle)) && Clock::now() >= fixedDeadline))) {
                nextOpen = Clock::now() + std::chrono::seconds(1);
                WinrtCapture* next = nullptr;
                if (window && IsWindow(window) && (!fixed || fixed->valid()))
                    next = initWindow(TRUE, window, FALSE, FALSE);
                else if (monitor) next = initMonitor(TRUE, monitor, FALSE);
                if (next) {
                    auto* previous = std::exchange(handle, next);
                    if (previous) retired = previous;
                    fixedDeadline = Clock::now() + std::chrono::seconds(8);
                }
            }
            publishAudio();
        }
        obs_leave_graphics();
        if (retired) freeCapture(retired);
    }
};
// There is one selected capture source in this helper. The weak reference
// permits control-thread work without holding a lock across source destruction.
std::weak_ptr<Capture> liveCapture;
using OwnedCapture = std::shared_ptr<Capture>;
Capture& self(void* data) { return **static_cast<OwnedCapture*>(data); }

void* create(obs_data_t* settings, obs_source_t*) {
    std::string_view target = obs_data_get_string(settings, "target");
    auto capture = std::make_shared<Capture>();
    if (!capture->load()) return nullptr;
    if (target.substr(0, 7) == "window:") {
        const auto parsed = windows_target::parse(target, managedWindowFollow,
            managedGameCapture || managedApplicationAudio);
        if (!parsed) return nullptr;
        capture->window = reinterpret_cast<HWND>(parsed->hwnd);
        if (!IsWindow(capture->window)) return nullptr;
        if (managedWindowFollow) {
            try {
                capture->follow = league_follow::start(capture->window,
                    league_follow::decodeRoot(parsed->root), parsed->pid, parsed->started);
            } catch (...) { return nullptr; }
            if (!capture->follow) return nullptr;
            const auto initial = capture->follow->target();
            if (initial) capture->lastLeagueRole = initial->key.role;
        } else if (parsed->pid) {
            DWORD pid = 0;
            bool complete = true;
            if (!GetWindowThreadProcessId(capture->window, &pid) || pid != parsed->pid)
                return nullptr;
            auto process = league_follow::openIdentity(pid, complete);
            if (!process || process->started != parsed->started) return nullptr;
            auto candidate = league_follow::makeCandidate(capture->window, process);
            if (!candidate.valid()) return nullptr;
            capture->restartIdentity = RestartIdentity::from(candidate);
            capture->fixed = std::move(candidate);
        }
    } else if (target.substr(0, 7) == "screen:") {
        if (managedGameCapture || managedApplicationAudio) return nullptr;
        target.remove_prefix(7);
        const auto separator = target.find(':');
        POINT center{};
        if (separator == std::string_view::npos ||
            !windows_target::number(target.substr(0, separator), center.x) ||
            !windows_target::number(target.substr(separator + 1), center.y)) return nullptr;
        capture->monitor = MonitorFromPoint(center, MONITOR_DEFAULTTONULL);
        if (!capture->monitor) return nullptr;
    } else return nullptr;
    liveCapture = capture;
    return new OwnedCapture(std::move(capture));
}
} // namespace

std::shared_ptr<league_follow::Process> windowsCaptureAudioProcess() {
    return std::atomic_load(&audioProcess);
}
bool windowsCaptureWaitingForLeagueClient() {
    auto capture = liveCapture.lock();
    if (!capture) return false;
    const std::lock_guard lock(capture->access);
    return capture->follow && capture->lastLeagueRole == league_follow::Role::Game;
}
void pumpWindowsGameCapture() {
    if (auto capture = liveCapture.lock()) capture->pumpGame();
}
bool switchWindowsCapture(std::string_view target, bool enableGame, bool applicationAudio,
    const std::function<bool()>& cancelled, const std::function<void()>& pump,
    const std::function<void()>& beforeCommit) {
    const auto stage = [](const char* reason) {
        std::cout << "managed\tsource-switch-stage\t" << reason << '\n' << std::flush;
    };
    const auto fail = [&](const char* reason) {
        stage(reason);
        return false;
    };
    auto capture = liveCapture.lock();
    if (!capture) return fail("no-live-capture");
    HWND window = nullptr;
    HMONITOR monitor = nullptr;
    std::optional<Candidate> candidate;
    if (target.substr(0, 7) == "window:") {
        const auto parsed = windows_target::parse(target, false, true);
        if (!parsed) return fail("target-invalid");
        window = reinterpret_cast<HWND>(parsed->hwnd);
        DWORD pid = 0;
        bool complete = true;
        if (!GetWindowThreadProcessId(window, &pid) || pid != parsed->pid) return fail("target-invalid");
        auto process = league_follow::openIdentity(pid, complete);
        if (!process || process->started != parsed->started) return fail("target-invalid");
        candidate = league_follow::makeCandidate(window, process);
        if (!candidate->valid()) return fail("target-invalid");
    } else if (target.substr(0, 7) == "screen:" && !enableGame && !applicationAudio) {
        target.remove_prefix(7);
        const auto separator = target.find(':');
        POINT center{};
        if (separator == std::string_view::npos ||
            !windows_target::number(target.substr(0, separator), center.x) ||
            !windows_target::number(target.substr(separator + 1), center.y)) return fail("target-invalid");
        monitor = MonitorFromPoint(center, MONITOR_DEFAULTTONULL);
        if (!monitor) return fail("target-invalid");
    } else return fail("target-invalid");

    const auto targetValid = [&]() {
        if (candidate) return candidate->valid();
        MONITORINFO info{};
        info.cbSize = sizeof(info);
        return GetMonitorInfoW(monitor, &info) != FALSE;
    };

    // keep the approved old source and audio live while staging the replacement.
    // one fresh WGC session can recover a transient open/first-frame failure.
    std::unique_ptr<WinrtCapture, Capture::Free> next(nullptr, capture->freeCapture);
    const windows_stage::Operations ops{
        []() { return Clock::now(); },
        [&]() {
            obs_enter_graphics();
            auto* opened = window ? capture->initWindow(TRUE, window, FALSE, FALSE)
                                  : capture->initMonitor(TRUE, monitor, FALSE);
            obs_leave_graphics();
            next.reset(opened);
            return opened != nullptr;
        },
        [&]() {
            obs_enter_graphics();
            const bool ready = capture->active(next.get()) && capture->width(next.get()) && capture->height(next.get());
            obs_leave_graphics();
            return ready;
        },
        [&]() { next.reset(); },
        targetValid, cancelled, pump, stage
    };
    if (!windows_stage::wait(window != nullptr, ops)) return false;
    if (cancelled()) return fail("cancelled");
    if (!targetValid()) return fail("target-invalid");
    stage("ready");
    // never let the old system/application audio play over the new image.
    beforeCommit();
    if (cancelled()) return fail("cancelled");
    if (!targetValid()) return fail("target-invalid");
    std::unique_ptr<GameHook> oldGame;
    std::unique_ptr<league_follow::Watcher> oldFollow;
    WinrtCapture* oldHandle = nullptr;
    WinrtCapture* oldPending = nullptr;
    obs_enter_graphics();
    {
        const std::lock_guard lock(capture->access);
        oldHandle = std::exchange(capture->handle, next.release());
        oldPending = std::exchange(capture->pendingCapture, nullptr);
        oldGame = std::move(capture->game);
        oldFollow = std::move(capture->follow);
        capture->restartIdentity = candidate ? RestartIdentity::from(*candidate) : RestartIdentity{};
        capture->fixed = std::move(candidate);
        capture->onAir.reset();
        capture->opening.reset();
        capture->window = window;
        capture->monitor = monitor;
        capture->attemptedGame.reset();
        capture->nextOpen = {};
        capture->nextGameCheck = {};
        capture->fixedDeadline = Clock::now() + std::chrono::seconds(8);
        managedWindowFollow = false;
        managedGameCapture = enableGame;
        managedApplicationAudio = applicationAudio;
        std::atomic_store(&audioProcess, std::shared_ptr<league_follow::Process>{});
        capture->publishAudio();
    }
    obs_leave_graphics();
    if (oldHandle) capture->freeCapture(oldHandle);
    if (oldPending) capture->freeCapture(oldPending);
    return true;
}
void registerWindowsCaptureSource() {
    obs_source_info info{};
    info.id = windowsCaptureSourceId;
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW | OBS_SOURCE_DO_NOT_DUPLICATE | OBS_SOURCE_SRGB;
    info.get_name = [](void*) { return "Vibekord Windows Capture"; };
    info.create = create;
    info.destroy = [](void* data) { delete static_cast<OwnedCapture*>(data); };
    info.video_tick = [](void* data, float) {
        auto& capture = self(data);
        bool follows;
        {
            const std::lock_guard lock(capture.access);
            follows = bool(capture.follow);
        }
        if (follows) capture.tickLeague();
        else capture.tickFixed();
    };
    info.video_render = [](void* data, gs_effect_t*) {
        auto& capture = self(data);
        const std::lock_guard lock(capture.access);
        if (capture.gameReadyFor(capture.committed())) {
            if (capture.game->match.uniqueTitle(capture.game->target))
                obs_source_video_render(capture.game->source);
        } else if (auto* handle = capture.current()) capture.render(handle);
    };
    info.get_width = [](void* data) -> uint32_t {
        auto& capture = self(data);
        const std::lock_guard lock(capture.access);
        if (capture.gameReadyFor(capture.committed())) return obs_source_get_width(capture.game->source);
        auto* handle = capture.current();
        return handle ? capture.width(handle) : 0;
    };
    info.get_height = [](void* data) -> uint32_t {
        auto& capture = self(data);
        const std::lock_guard lock(capture.access);
        if (capture.gameReadyFor(capture.committed())) return obs_source_get_height(capture.game->source);
        auto* handle = capture.current();
        return handle ? capture.height(handle) : 0;
    };
    info.video_get_color_space = [](void* data, size_t count, const gs_color_space* preferred) {
        auto& capture = self(data);
        const std::lock_guard lock(capture.access);
        if (capture.gameReadyFor(capture.committed()))
            return obs_source_get_color_space(capture.game->source, count, preferred);
        auto* handle = capture.current();
        const auto actual = handle ? capture.colorSpace(handle) : GS_CS_SRGB;
        for (size_t i = 0; i < count; ++i) {
            if (preferred[i] == actual) return actual;
        }
        return count ? preferred[count - 1] : actual;
    };
    obs_register_source(&info);
}
