// SPDX-License-Identifier: GPL-2.0-or-later
#include "capture-profile.h"
#include <iostream>

int main()
{
    const auto p = getCaptureProfile("custom:1440p:82");
    if (p.width != 2560 || p.height != 1440 || p.fps != 82 ||
        parseCaptureBitrate("51100") != 51100 ||
        getCaptureProfile("1080p60").bitrate != 8000 ||
        getCaptureProfile("custom:144p:1").width != 256 ||
        getCaptureProfile("custom:2160p:240").fps != 240) return 1;
    // obs-webrtc multiplies the setting by ten
    if (whipPacingSetting(10000) != 2000 || whipPacingSetting(65535) != 13107 ||
        whipPacingSetting(2500) != 500 || whipPacingSetting(500) != 500) return 3;
    for (auto v : {"custom:1080p:060", "custom:1080p:241", "custom:1080p:60:--help",
                   "custom:800p:60", "custom:1080p:0", "custom:1080p:1e2"}) {
        try {
            (void)getCaptureProfile(v);
            return 2;
        } catch (const std::runtime_error&) {}
    }
    std::cout << "capture-profile ok\n";
}
