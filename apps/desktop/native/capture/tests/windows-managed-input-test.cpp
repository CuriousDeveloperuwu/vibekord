// SPDX-License-Identifier: GPL-2.0-or-later
#include "managed-input.h"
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
    if (managedInputStopped(fd) || managedWindowTarget != 0) return 5;
    if (!send("42\nwindow:73\n") || managedInputStopped(fd) || managedWindowTarget != 73) return 6;
    if (!send("screen:0\n") || !managedInputStopped(fd)) return 7;
    CloseHandle(writePipe);
    if (!managedInputStopped(fd)) return 8;
    _close(fd);
    return 0;
}
