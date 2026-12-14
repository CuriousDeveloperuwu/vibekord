// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#ifdef _WIN32
#include <charconv>
#include <cstdint>
#include <string_view>
#include <io.h>
#include <windows.h>

inline constexpr int managedStdin = 0;

inline bool isManagedPipe(int fd)
{
    const auto handle = _get_osfhandle(fd);
    return handle != -1 && GetFileType(reinterpret_cast<HANDLE>(handle)) == FILE_TYPE_PIPE;
}

inline std::uintptr_t managedWindowTarget = 0;
inline bool managedWindowFollow = false;

inline bool managedInputStopped(int fd)
{
    const auto handle = _get_osfhandle(fd);
    if (handle == -1) return true;
    DWORD available = 0;
    const auto pipe = reinterpret_cast<HANDLE>(handle);
    if (!PeekNamedPipe(pipe, nullptr, 0, nullptr, &available, nullptr)) return true;
    if (!managedWindowFollow) return available != 0;

    static char command[32];
    static size_t length = 0;
    if (available > 256) return true;
    while (available--) {
        char byte;
        DWORD read = 0;
        if (!ReadFile(pipe, &byte, 1, &read, nullptr) || read != 1) return true;
        if (byte != '\n') {
            if (length == sizeof(command)) return true;
            command[length++] = byte;
            continue;
        }
        const std::string_view line(command, length);
        length = 0;
        if (line.substr(0, 7) != "window:") return true;
        std::uintptr_t target = 0;
        const auto result = std::from_chars(line.data() + 7, line.data() + line.size(), target);
        if (!target || result.ec != std::errc{} || result.ptr != line.data() + line.size()) return true;
        managedWindowTarget = target;
    }
    return false;
}
#else
#include <cerrno>
#include <poll.h>
#include <sys/stat.h>
#include <unistd.h>

inline constexpr int managedStdin = STDIN_FILENO;

// The supervisor writes one token, then holds the pipe open for the entire
// session. EOF/HUP (including supervisor death) is the stop request.
// Node/libuv uses a Unix socket pair for child stdio on Linux.
inline bool isManagedPipe(int fd)
{
    struct stat status{};
    return fstat(fd, &status) == 0 && (S_ISFIFO(status.st_mode) || S_ISSOCK(status.st_mode));
}

inline bool managedInputStopped(int fd)
{
    pollfd input{fd, POLLIN, 0};
    const int result = poll(&input, 1, 0);
    if (result < 0) return errno != EINTR;
    // After the token, no further input is valid. Readability therefore
    // means either EOF (including socket half-close) or an invalid command.
    return result > 0 && (input.revents & (POLLIN | POLLHUP | POLLERR | POLLNVAL));
}

#endif
