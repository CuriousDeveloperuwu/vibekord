// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <atomic>
#include <thread>
#include <obs.h>

// A separate OBS audio-only source fed by the Windows process-loopback API.
// Its lifetime is strictly shorter than that of the OBS source it writes to.
class WindowsProcessAudio {
public:
    // Without excludedPid only the captured application is heard. With it, everything
    // except that process and its children is, so a call never ends up in the share.
    explicit WindowsProcessAudio(obs_source_t* source, unsigned long excludedPid = 0);
    ~WindowsProcessAudio();
    WindowsProcessAudio(const WindowsProcessAudio&) = delete;
    WindowsProcessAudio& operator=(const WindowsProcessAudio&) = delete;
    bool ready() const { return initialized.load(); }
    bool failed() const { return initialFailure.load(); }
private:
    obs_source_t* source;
    const unsigned long excludedPid;
    std::atomic<bool> stop{false}, initialized{false}, initialFailure{false};
    std::thread worker;
    void run();
};
constexpr auto windowsProcessAudioSourceId = "vibekord_process_audio";
void registerWindowsProcessAudioSource();
