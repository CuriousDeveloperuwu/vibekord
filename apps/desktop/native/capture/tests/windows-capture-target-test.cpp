// SPDX-License-Identifier: GPL-2.0-or-later
#include "windows-capture-target.h"
#include "windows-capture-stage.h"
#include <cassert>
#include <string>
#include <vector>
using windows_target::parse;
namespace {
using namespace std::chrono_literals;
struct StageFixture {
    windows_stage::Clock::time_point now{};
    int openings = 0, discards = 0, readyOnAttempt = 1;
    bool failFirstOpen = false, invalidate = false, cancel = false;
    std::vector<std::string> phases;
    bool run(bool window = true) {
        const windows_stage::Operations ops{
            [&]() { return now; },
            [&]() { return ++openings != 1 || !failFirstOpen; },
            [&]() { return openings >= readyOnAttempt; },
            [&]() { ++discards; },
            [&]() { return !invalidate || now.time_since_epoch() < 100ms; },
            [&]() { return cancel && now.time_since_epoch() >= 100ms; },
            [&]() { now += 10ms; },
            [&](const char* phase) { phases.emplace_back(phase); }
        };
        return windows_stage::wait(window, ops);
    }
};
}
int main() {
    {
        StageFixture f;
        assert(f.run());
        assert(f.openings == 1 && f.discards == 0 && f.phases.empty());
    }
    {
        StageFixture f;
        f.failFirstOpen = true;
        assert(f.run());
        assert(f.openings == 2 && f.discards == 0);
        assert((f.phases == std::vector<std::string>{"open-failed", "retry"}));
    }
    {
        StageFixture f;
        f.readyOnAttempt = 2;
        assert(f.run());
        assert(f.openings == 2 && f.discards == 1);
        assert((f.phases == std::vector<std::string>{"no-frame", "retry"}));
        assert(f.now.time_since_epoch() < 12s);
    }
    {
        StageFixture f;
        f.readyOnAttempt = 3;
        assert(!f.run());
        assert(f.openings == 2 && f.discards == 2);
        assert(f.now.time_since_epoch() == 12s);
        assert(f.phases.back() == "not-ready");
    }
    {
        StageFixture f;
        f.readyOnAttempt = 2;
        assert(!f.run(false));
        assert(f.openings == 1 && f.discards == 1);
        assert(f.now.time_since_epoch() == 8s);
    }
    {
        StageFixture f;
        f.readyOnAttempt = 2;
        f.invalidate = true;
        assert(!f.run());
        assert(f.openings == 1 && f.phases.back() == "target-invalid");
    }
    {
        StageFixture f;
        f.failFirstOpen = true;
        f.cancel = true;
        assert(!f.run());
        assert(f.openings == 1 && f.phases.back() == "cancelled");
    }

    assert(parse("window:42", false, false));
    assert(!parse("window:42", false, true));
    assert(!parse("window:42:", false, false));
    assert(!parse("window:42:12:123:", false, true));
    assert(!parse("window:42:4294967296:123", false, true));
    assert(!parse("window:42:12:18446744073709551616", false, true));
    assert(!parse("window:42:0:123", false, true));
    assert(!parse("window:42:12:0", false, true));
    assert(!parse("window:42:12:123:abcd", false, true));
    assert(!parse("window:42:12:123", true, true));
    assert(!parse("window:42:abcd", true, true));
    const auto target = parse("window:42:12:133742:abcd", true, true);
    assert(target && target->hwnd == 42 && target->pid == 12 && target->started == 133742 && target->root == "abcd");
    assert(parse("window:42:abcd", true, false));
    assert(parse("window:42:12:133742", false, true));
}
