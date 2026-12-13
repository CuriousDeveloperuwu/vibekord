// SPDX-License-Identifier: GPL-2.0-or-later
#include "luma-range-sample.h"

#include <iostream>

int main()
{
    LumaRangeSample range;
    if (range.samples || range.belowBlack || range.atBlack || range.atWhite || range.aboveWhite)
        return 1;
    for (unsigned i = 0; i < 256; ++i) range.observe(static_cast<uint8_t>(i));
    if (range.samples != 256 || range.belowBlack != 16 || range.atBlack != 1 ||
        range.atWhite != 1 || range.aboveWhite != 20) return 2;
    LumaRangeSample interior;
    interior.observe(17);
    interior.observe(128);
    interior.observe(234);
    if (interior.samples != 3 || interior.belowBlack || interior.atBlack ||
        interior.atWhite || interior.aboveWhite) return 3;
    range.observe(16);
    range.observe(235);
    if (range.samples != 258 || range.atBlack != 2 || range.atWhite != 2) return 4;
    std::cout << "luma-range-sample ok (4 cases)\n";
}
