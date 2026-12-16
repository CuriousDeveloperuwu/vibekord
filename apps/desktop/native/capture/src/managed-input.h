// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#ifdef _WIN32
#include <cstdint>
#include <io.h>
#include <windows.h>

inline constexpr int managedStdin = 0;

inline bool isManagedPipe(int fd)
{
    const auto handle = _get_osfhandle(fd);
    return handle != -1 && GetFileType(reinterpret_cast<HANDLE>(handle)) == FILE_TYPE_PIPE;
}

inline bool managedWindowFollow = false;
inline bool managedGameCapture = false;
inline bool managedApplicationAudio = false;

inline bool managedInputStopped(int fd)
{
    const auto handle = _get_osfhandle(fd);
    if (handle == -1) return true;
    DWORD available = 0;
    return !PeekNamedPipe(reinterpret_cast<HANDLE>(handle), nullptr, 0, nullptr, &available, nullptr)
        || available != 0;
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
