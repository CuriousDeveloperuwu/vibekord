// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <cstdint>
#include <string_view>

// Requires a live libobs session, initialized media and linux-pipewire.
// A non-null encoder ID runs the encoded-packet diagnostic instead of raw readback.
// A non-null token selects the local WHIP diagnostic; audio is opt-in.
// Managed mode keeps streaming until stdin closes or a stop signal arrives.
void runCaptureSmoke(const char* encoderId = nullptr, const char* whipToken = nullptr, bool managed = false, uint32_t bitrate = 4000, bool audio = false, const char* endpoint = "http://127.0.0.1:4991/whip/native", std::string_view backend = "auto", std::string_view target = {});

// Local synthetic black frames; no capture source, audio or network output.
void runHardwareProbe(std::string_view codec, uint32_t bitrate, bool previewTest);

// Alternates both NVENC tunings on the same synthetic motion, for real GPUs.
void runNvencComparison(std::string_view codec, uint32_t bitrate);
