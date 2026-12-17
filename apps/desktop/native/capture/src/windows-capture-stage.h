// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <chrono>
#include <functional>

namespace windows_stage {
using Clock = std::chrono::steady_clock;

struct Operations {
    std::function<Clock::time_point()> now;
    std::function<bool()> open;
    std::function<bool()> ready;
    std::function<void()> discard;
    std::function<bool()> valid;
    std::function<bool()> cancelled;
    std::function<void()> pump;
    std::function<void(const char*)> stage;
};

// stage only the exact approved target; the caller owns the old source and
// commits the replacement only after another identity/cancellation check.
inline bool wait(bool retryWindow, const Operations& ops) {
    using namespace std::chrono;
    const auto allowed = [&]() {
        if (ops.cancelled()) {
            ops.stage("cancelled");
            return false;
        }
        if (!ops.valid()) {
            ops.stage("target-invalid");
            return false;
        }
        return true;
    };
    const auto start = ops.now();
    const auto deadline = start + seconds(retryWindow ? 12 : 8);
    const unsigned attempts = retryWindow ? 2 : 1;
    for (unsigned attempt = 0; attempt < attempts; ++attempt) {
        if (!allowed()) return false;
        if (attempt) {
            ops.stage("retry");
            const auto retryAt = ops.now() + milliseconds(200);
            while (!ops.cancelled() && ops.now() < retryAt && ops.now() < deadline)
                ops.pump();
            if (!allowed()) return false;
        }
        if (ops.now() >= deadline) break;
        if (!ops.open()) {
            ops.stage("open-failed");
            continue;
        }
        const auto attemptDeadline = attempt == 0 ? start + seconds(8) : deadline;
        while (ops.now() < attemptDeadline) {
            if (!allowed()) return false;
            ops.pump();
            if (!allowed()) return false;
            if (ops.now() >= attemptDeadline) break;
            if (ops.ready()) return true;
        }
        ops.discard();
        if (!allowed()) return false;
        ops.stage("no-frame");
    }
    if (!allowed()) return false;
    ops.stage("not-ready");
    return false;
}
} // namespace windows_stage
