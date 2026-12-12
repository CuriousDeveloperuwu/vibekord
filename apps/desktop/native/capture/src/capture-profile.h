// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#include <charconv>
#include <cstdint>
#include <stdexcept>
#include <string_view>

struct CaptureProfile {
    std::string_view id;
    uint32_t width;
    uint32_t height;
    uint32_t fps;
    uint32_t bitrate;
};

inline constexpr CaptureProfile captureProfiles[] = {
    {"720p60", 1280, 720, 60, 4000},
    {"1080p60", 1920, 1080, 60, 8000},
    {"1080p120", 1920, 1080, 120, 16000},
    {"1440p60", 2560, 1440, 60, 16000},
    {"1440p120", 2560, 1440, 120, 25000},
    {"2160p60", 3840, 2160, 60, 35000},
};

inline const CaptureProfile& getCaptureProfile(std::string_view id)
{
    for (const auto& profile : captureProfiles) {
        if (profile.id == id) return profile;
    }
    throw std::runtime_error("Unsupported capture profile");
}

// Match the validated desktop bitrate range (kbit/s).
inline uint32_t parseCaptureBitrate(std::string_view value)
{
    uint32_t bitrate = 0;
    if (value.empty()) throw std::runtime_error("Invalid capture bitrate");
    const auto result = std::from_chars(value.data(), value.data() + value.size(), bitrate);
    if (result.ec != std::errc{} || result.ptr != value.data() + value.size() ||
        bitrate < 500 || bitrate > 100000) {
        throw std::runtime_error("Invalid capture bitrate (500-100000 kbit/s)");
    }
    return bitrate;
}

inline const char* nvencEncoder(std::string_view codec)
{
    if (codec == "h264") return "obs_nvenc_h264_tex";
    if (codec == "av1") return "obs_nvenc_av1_tex";
    throw std::runtime_error("Unsupported capture codec");
}
