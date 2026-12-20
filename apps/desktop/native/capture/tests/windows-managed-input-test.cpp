// SPDX-License-Identifier: GPL-2.0-or-later
#include "managed-input.h"
#include "managed-switch-command.h"
#include <fcntl.h>
#include <string_view>

int main()
{
    HANDLE readPipe = nullptr, writePipe = nullptr;
    if (!CreatePipe(&readPipe, &writePipe, nullptr, 0)) return 1;
    const auto fd = _open_osfhandle(reinterpret_cast<std::intptr_t>(readPipe), _O_RDONLY | _O_BINARY);
    if (fd < 0 || !isManagedPipe(fd)) return 2;
    const auto send = [writePipe](std::string_view text) {
        DWORD written = 0;
        return WriteFile(writePipe, text.data(), static_cast<DWORD>(text.size()), &written, nullptr)
            && written == text.size();
    };
    if (managedInputStopped(fd) || !send("window:")) return 3;
    if (!managedInputStopped(fd)) return 4;
    managedWindowFollow = true;
    if (!managedInputStopped(fd)) return 5;
    char data[7];
    if (_read(fd, data, sizeof(data)) != sizeof(data) || !managedInputStopped(fd)) return 6;
    // A validated switch command is accepted only after negotiation.
    managedInputInvalid = false;
    managedSwitchCommands = true;
    if (!send("switch\t7\twindow:123:456:789") || managedInputStopped(fd) || managedCommand) return 7;
    if (!send("\tapplication\t1\n") || managedInputStopped(fd) || !managedCommand) return 8;
    const auto request = managed_switch::parse(*managedCommand);
    if (!request || request->id != "7" || !request->game || request->audio != "application") return 9;
    if (managed_switch::parse("switch\t7\twindow:123:456:789\tsystem\t1")) return 10;
    managedCommand.reset();
    managedSwitchCommands = false;
    managedBitrateCommands = true;
    if (!send("bitrate\t2000\n") || managedInputStopped(fd) ||
        managedCommand != "bitrate\t2000") return 12;
    managedCommand.reset();
    CloseHandle(writePipe);
    if (!managedInputStopped(fd)) return 11;
    _close(fd);
    return 0;
}
