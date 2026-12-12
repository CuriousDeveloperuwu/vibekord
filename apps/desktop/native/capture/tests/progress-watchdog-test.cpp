// SPDX-License-Identifier: GPL-2.0-or-later
#include "progress-watchdog.h"
#include <iostream>

int main()
{
    using namespace std::chrono_literals;
    using State = ProgressWatchdog::State;
    const auto start = ProgressWatchdog::Clock::time_point{};
    ProgressWatchdog video(start, 5, 1000);
    if (video.observe(start + 14s, 5, 2000) != State::Healthy) return 1;
    // Audio continues but video has not progressed for 15 seconds.
    if (video.observe(start + 15s, 5, 3000) != State::VideoStalled) return 2;
    ProgressWatchdog network(start, 10, 1000);
    if (network.observe(start + 14s, 850, 1000) != State::Healthy) return 3;
    if (network.observe(start + 15s, 910, 1000) != State::SendStalled) return 4;
    ProgressWatchdog healthy(start, 1, 100);
    if (healthy.observe(start + 10s, 601, 10000) != State::Healthy) return 5;
    if (healthy.observe(start + 24s, 601, 10000) != State::Healthy) return 6;
    if (healthy.observe(start + 25s, 602, 10001) != State::Healthy) return 7;
    if (healthy.observe(start + 26s, 0, 0) != State::CounterReset) return 8;
    std::cout << "progress-watchdog ok\n";
}
