// SPDX-License-Identifier: GPL-2.0-or-later
#include "managed-input.h"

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
    if (read(fds[0], &out, 1) != 1 || out != c || managedInputStopped(fds[0])) return 4;
    if (close(fds[1]) != 0 || !managedInputStopped(fds[0])) return 5;
    if (close(fds[0]) != 0 || !managedInputStopped(fds[0])) return 6;
    const int file = open("/dev/null", O_RDONLY);
    if (file < 0 || isManagedPipe(file)) return 7;
    close(file);
    // Electron child stdin can be a socket; half-close must stop too.
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, fds) != 0) return 8;
    if (!isManagedPipe(fds[0]) || managedInputStopped(fds[0])) return 9;
    if (shutdown(fds[1], SHUT_WR) != 0 || !managedInputStopped(fds[0])) return 10;
    close(fds[0]);
    close(fds[1]);
    std::cout << "managed-input ok\n";
}
