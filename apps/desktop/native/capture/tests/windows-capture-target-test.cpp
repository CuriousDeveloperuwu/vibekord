// SPDX-License-Identifier: GPL-2.0-or-later
#include "windows-capture-target.h"
#include <cassert>
using windows_target::parse;
int main() {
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
