// SPDX-License-Identifier: GPL-2.0-or-later
#include "managed-input.h"
#include "managed-switch-command.h"
#include <string_view>

#include <fcntl.h>
#include <sys/socket.h>
#include <iostream>

int main()
{
    int fds[2];
    if (pipe(fds) != 0) return 1;
    if (!isManagedPipe(fds[0]) || managedInputStopped(fds[0])) return 2;
    const char c = 'x';
    // Any further input after the token is a protocol violation and stops.
    if (write(fds[1], &c, 1) != 1 || !managedInputStopped(fds[0])) return 3;
    char out = 0;
    if (read(fds[0], &out, 1) != 1 || out != c || !managedInputStopped(fds[0])) return 4;
    if (close(fds[1]) != 0 || !managedInputStopped(fds[0])) return 5;
    if (close(fds[0]) != 0 || !managedInputStopped(fds[0])) return 6;
    const int file = open("/dev/null", O_RDONLY);
    if (file < 0 || isManagedPipe(file)) return 7;
    close(file);
    managedInputInvalid = false;
    // Electron child stdin can be a socket; half-close must stop too.
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, fds) != 0) return 8;
    if (!isManagedPipe(fds[0]) || managedInputStopped(fds[0])) return 9;
    if (shutdown(fds[1], SHUT_WR) != 0 || !managedInputStopped(fds[0])) return 10;
    close(fds[0]);
    close(fds[1]);
    managedInputInvalid = false;
    // After negotiation, one fragmented, bounded switch command is allowed.
    if (pipe(fds) != 0) return 11;
    managedSwitchCommands = true;
    const std::string_view a = "switch\t12\t", b = "portal\toff\t0\n";
    if (write(fds[1], a.data(), a.size()) != static_cast<ssize_t>(a.size()) ||
        managedInputStopped(fds[0]) || managedCommand) return 12;
    if (write(fds[1], b.data(), b.size()) != static_cast<ssize_t>(b.size()) ||
        managedInputStopped(fds[0]) || !managedCommand) return 13;
    const auto request = managed_switch::parse(*managedCommand);
    if (!request || request->id != "12" || request->target != "portal") return 14;
    if (managed_switch::parse("switch\t12\twindow:2:3:4\tsystem\t0") ||
        managed_switch::parse("switch\t12\tscreen:0:0\tapplication\t0") ||
        managed_switch::parse("switch\t12\tportal\tsystem\t0")) return 15;
    managedCommand.reset();
    managedSwitchCommands = false;
    managedBitrateCommands = true;
    const std::string_view rate = "bitrate\t2000\n";
    if (write(fds[1], rate.data(), rate.size()) != static_cast<ssize_t>(rate.size()) ||
        managedInputStopped(fds[0]) || managedCommand != "bitrate\t2000") return 17;
    managedCommand.reset();
    if (close(fds[1]) != 0 || !managedInputStopped(fds[0])) return 16;
    close(fds[0]);
    std::cout << "managed-input ok\n";
}
