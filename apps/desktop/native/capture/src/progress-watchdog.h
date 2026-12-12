// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <chrono>
#include <cstdint>

// A live transport is not proof of active media. Check the encoded VIDEO
// packet count separately from the total sent bytes (which include audio).
// This does not detect repeated images or estimate available bandwidth.
class ProgressWatchdog {
public:
    using Clock = std::chrono::steady_clock;
    enum class State { Healthy, VideoStalled, SendStalled, CounterReset };

    ProgressWatchdog(Clock::time_point now, uint64_t videoFrames, uint64_t bytes,
                     Clock::duration timeout = std::chrono::seconds(15))
        : lastVideo_(now), lastSend_(now), frames_(videoFrames), bytes_(bytes), timeout_(timeout) {}

    State observe(Clock::time_point now, uint64_t videoFrames, uint64_t bytes)
    {
        if (videoFrames < frames_ || bytes < bytes_) return State::CounterReset;
        if (videoFrames > frames_) lastVideo_ = now;
        if (bytes > bytes_) lastSend_ = now;
        frames_ = videoFrames;
        bytes_ = bytes;
        if (now - lastVideo_ >= timeout_) return State::VideoStalled;
        if (now - lastSend_ >= timeout_) return State::SendStalled;
        return State::Healthy;
    }

private:
    Clock::time_point lastVideo_, lastSend_;
    uint64_t frames_, bytes_;
    Clock::duration timeout_;
};
