// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "league-follow-policy.h"
#include <windows.h>
#include <tlhelp32.h>
#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <string>
#include <string_view>
#include <thread>
#include <utility>
#include <vector>

namespace league_follow {
inline bool equal(std::wstring_view a, std::wstring_view b) {
    if (a.empty() || b.empty()) return a.empty() && b.empty();
    return CompareStringOrdinal(a.data(), static_cast<int>(a.size()),
        b.data(), static_cast<int>(b.size()), TRUE) == CSTR_EQUAL;
}
inline std::wstring normalized(std::wstring value) {
    std::replace(value.begin(), value.end(), L'/', L'\\');
    return value;
}
// UTF-8 hex comes only from the locally approved installation in Electron.
inline std::wstring decodeRoot(std::string_view hex) {
    if (hex.empty() || hex.size() % 2 || hex.size() > 32768 * 8) return {};
    const auto digit = [](char c) -> int {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        return -1;
    };
    std::string bytes;
    for (size_t i = 0; i < hex.size(); i += 2) {
        const int hi = digit(hex[i]), lo = digit(hex[i + 1]);
        if (hi < 0 || lo < 0 || (!hi && !lo)) return {};
        bytes.push_back(static_cast<char>(hi * 16 + lo));
    }
    const int size = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, bytes.data(),
        static_cast<int>(bytes.size()), nullptr, 0);
    if (!size) return {};
    std::wstring root(size, L'\0');
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, bytes.data(),
        static_cast<int>(bytes.size()), root.data(), size)) return {};
    return normalized(std::move(root));
}
struct Process {
    HANDLE handle = nullptr;
    DWORD pid = 0;
    std::uint64_t started = 0;
    Role role = Role::Client;
    ~Process() { if (handle) CloseHandle(handle); }
    bool alive() const { return handle && WaitForSingleObject(handle, 0) == WAIT_TIMEOUT; }
};
struct Candidate {
    Key key;
    std::shared_ptr<Process> process;
    HWND hwnd() const { return reinterpret_cast<HWND>(key.window); }
    bool valid() const {
        DWORD pid = 0;
        return process && process->alive() && IsWindow(hwnd()) &&
            GetWindowThreadProcessId(hwnd(), &pid) && pid == key.pid;
    }
};
inline std::shared_ptr<Process> openIdentity(DWORD pid, bool& complete) {
    auto process = std::make_shared<Process>();
    process->handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, pid);
    if (!process->handle) { complete = false; return {}; }
    if (!process->alive()) return {};
    FILETIME creation{}, exit{}, kernel{}, user{};
    if (!GetProcessTimes(process->handle, &creation, &exit, &kernel, &user)) {
        complete = false; return {};
    }
    process->pid = pid;
    process->started = (static_cast<std::uint64_t>(creation.dwHighDateTime) << 32) | creation.dwLowDateTime;
    return process->alive() ? process : nullptr;
}
inline std::shared_ptr<Process> openProcess(DWORD pid, const std::wstring& root, bool& complete) {
    auto process = openIdentity(pid, complete);
    if (!process) return {};
    std::wstring executable(32768, L'\0');
    DWORD size = static_cast<DWORD>(executable.size());
    if (!QueryFullProcessImageNameW(process->handle, 0, executable.data(), &size)) {
        complete = false; return {};
    }
    executable.resize(size);
    executable = normalized(std::move(executable));
    if (equal(executable, root + L"\\LeagueClientUx.exe")) process->role = Role::Client;
    else if (equal(executable, root + L"\\Game\\League of Legends.exe")) process->role = Role::Game;
    else return {};
    return process->alive() ? process : nullptr;
}
inline Candidate makeCandidate(HWND hwnd, const std::shared_ptr<Process>& process) {
    return {{reinterpret_cast<std::uintptr_t>(hwnd), process->pid, process->started, process->role}, process};
}
struct Observation {
    Snapshot snapshot;
    std::vector<Candidate> candidates;
};
inline Observation observe(const std::wstring& root) {
    Observation result;
    HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshot == INVALID_HANDLE_VALUE) return result;
    std::vector<std::shared_ptr<Process>> processes;
    bool complete = true;
    PROCESSENTRY32W entry{};
    entry.dwSize = sizeof(entry);
    if (!Process32FirstW(snapshot, &entry)) complete = false;
    else {
        do {
            if (!equal(entry.szExeFile, L"LeagueClientUx.exe") &&
                !equal(entry.szExeFile, L"League of Legends.exe")) continue;
            if (auto process = openProcess(entry.th32ProcessID, root, complete)) {
                if (process->role == Role::Game) result.snapshot.gamePresent = true;
                processes.push_back(std::move(process));
            }
        } while (Process32NextW(snapshot, &entry));
        if (GetLastError() != ERROR_NO_MORE_FILES) complete = false;
    }
    CloseHandle(snapshot);
    struct Context { const std::vector<std::shared_ptr<Process>>& processes; Observation& result; };
    Context context{processes, result};
    const auto enumerated = EnumWindows([](HWND hwnd, LPARAM opaque) -> BOOL {
        auto& ctx = *reinterpret_cast<Context*>(opaque);
        DWORD pid = 0;
        RECT rect{};
        if (!GetWindowThreadProcessId(hwnd, &pid) || !IsWindowVisible(hwnd) ||
            IsIconic(hwnd) || !GetClientRect(hwnd, &rect) ||
            rect.right - rect.left < 320 || rect.bottom - rect.top < 180) return TRUE;
        for (const auto& process : ctx.processes) {
            if (process->pid != pid) continue;
            if (process->role == Role::Client && GetWindow(hwnd, GW_OWNER)) break;
            auto candidate = makeCandidate(hwnd, process);
            if (candidate.valid()) {
                ctx.result.snapshot.windows.push_back(candidate.key);
                ctx.result.candidates.push_back(std::move(candidate));
            }
            break;
        }
        return TRUE;
    }, reinterpret_cast<LPARAM>(&context));
    result.snapshot.complete = complete && enumerated;
    return result;
}
class Watcher {
    std::wstring root;
    std::mutex mutex;
    std::condition_variable wake;
    bool stopped = false;
    Policy policy;
    std::optional<Candidate> desired;
    std::thread worker;
    void run() {
        for (;;) {
            auto observation = observe(root);
            std::unique_lock lock(mutex);
            if (stopped) return;
            const auto key = policy.choose(observation.snapshot);
            if (observation.snapshot.complete || key) {
                desired.reset();
                if (key) for (auto& candidate : observation.candidates) {
                    if (candidate.key == *key) { desired = std::move(candidate); break; }
                }
            }
            if (wake.wait_for(lock, std::chrono::milliseconds(400), [&] { return stopped; })) return;
        }
    }
public:
    Watcher(std::wstring approvedRoot, Candidate initial)
        : root(std::move(approvedRoot)), desired(std::move(initial)) {
        // This is the explicitly selected initial source; do not treat a game
        // merely seen by enumeration as successfully captured.
        policy.committed(desired->key);
        worker = std::thread([this] { run(); });
    }
    ~Watcher() {
        { std::lock_guard lock(mutex); stopped = true; }
        wake.notify_all();
        if (worker.joinable()) worker.join();
    }
    std::optional<Candidate> target() { std::lock_guard lock(mutex); return desired; }
    void committed(const Key& key) { std::lock_guard lock(mutex); policy.committed(key); }
};
inline std::unique_ptr<Watcher> start(HWND hwnd, const std::wstring& root,
    DWORD approvedPid = 0, std::uint64_t approvedStarted = 0) {
    DWORD pid = 0;
    bool complete = true;
    if (root.empty() || !GetWindowThreadProcessId(hwnd, &pid)) return {};
    auto process = openProcess(pid, root, complete);
    if (!process || (approvedPid && (process->pid != approvedPid || process->started != approvedStarted)))
        return {};
    auto initial = makeCandidate(hwnd, process);
    if (!initial.valid()) return {};
    return std::make_unique<Watcher>(root, std::move(initial));
}
} // namespace league_follow
