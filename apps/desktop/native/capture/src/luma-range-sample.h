// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#include <cstdint>

// Diagnostic counts for sampled 8-bit limited-range luma. Endpoint counts
// include legitimate black/white content and cannot prove HDR or clipping.
struct LumaRangeSample {
    uint64_t samples = 0;
    uint64_t belowBlack = 0;
    uint64_t atBlack = 0;
    uint64_t atWhite = 0;
    uint64_t aboveWhite = 0;

    constexpr void observe(uint8_t luma) noexcept
    {
        ++samples;
        if (luma < 16) ++belowBlack;
        else if (luma == 16) ++atBlack;
        else if (luma == 235) ++atWhite;
        else if (luma > 235) ++aboveWhite;
    }
};
