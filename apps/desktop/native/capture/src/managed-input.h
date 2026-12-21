// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#include <cstddef>
#include <optional>
#include <string>
#include <utility>

// the supervisor sends a token before startup, then at most one bounded
// command at a time after the streaming capability marker. EOF always stops.
inline bool managedSwitchCommands = false;
inline bool managedBitrateCommands = false;
inline bool managedInputInvalid = false;
inline std::string managedCommandBuffer;
inline std::optional<std::string> managedCommand;
inline bool appendManagedCommand(const char* bytes, std::size_t count) {
    if ((!managedSwitchCommands && !managedBitrateCommands) || managedCommand ||
        managedCommandBuffer.size() + count > 256) return managedInputInvalid = true;
    managedCommandBuffer.append(bytes, count);
    const auto end = managedCommandBuffer.find('\n');
    if (end != std::string::npos) {
        if (end + 1 != managedCommandBuffer.size()) return managedInputInvalid = true;
        managedCommand = managedCommandBuffer.substr(0, end);
        managedCommandBuffer.clear();
    }
    return false;
}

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
inline bool managedSilentAudio = false;

inline bool managedInputStopped(int fd)
{
    if (managedInputInvalid) return true;
    const auto handle = _get_osfhandle(fd);
    if (handle == -1) return true;
    DWORD available = 0;
    if (!PeekNamedPipe(reinterpret_cast<HANDLE>(handle), nullptr, 0, nullptr, &available, nullptr)) return true;
    if (!available) return false;
    if ((!managedSwitchCommands && !managedBitrateCommands) || managedCommand || available > 256) return managedInputInvalid = true;
    char chunk[256];
    const int count = _read(fd, chunk, static_cast<unsigned>(available));
    if (count <= 0) return true;
    return appendManagedCommand(chunk, static_cast<std::size_t>(count));
}
#else
#include <cerrno>
inline bool managedPortalAudio = false;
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
    if (managedInputInvalid) return true;
    pollfd input{fd, POLLIN, 0};
    const int result = poll(&input, 1, 0);
    if (result < 0) return errno != EINTR;
    if (result == 0) return false;
    if (input.revents & (POLLHUP | POLLERR | POLLNVAL)) return true;
    if (!(input.revents & POLLIN)) return false;
    if ((!managedSwitchCommands && !managedBitrateCommands) || managedCommand) return managedInputInvalid = true;
    char chunk[256];
    const auto count = read(fd, chunk, sizeof chunk);
    if (count <= 0) return count == 0 || errno != EINTR;
    return appendManagedCommand(chunk, static_cast<std::size_t>(count));
}

#endif
