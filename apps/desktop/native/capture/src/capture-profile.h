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

inline CaptureProfile getCaptureProfile(std::string_view id)
{
    for (const auto& profile : captureProfiles) {
        if (profile.id == id) return profile;
    }
    constexpr std::string_view prefix = "custom:";
    if (id.substr(0, prefix.size()) == prefix) {
        const auto sep = id.find(':', prefix.size());
        if (sep != std::string_view::npos) {
            const auto resolution = id.substr(prefix.size(), sep - prefix.size());
            const auto fpsText = id.substr(sep + 1);
            uint32_t fps = 0;
            const auto parsed = std::from_chars(fpsText.data(), fpsText.data() + fpsText.size(), fps);
            if (!fpsText.empty() && fpsText.front() != '0' && parsed.ec == std::errc{} &&
                parsed.ptr == fpsText.data() + fpsText.size() && fps >= 1 && fps <= 240) {
                // Match Chromium's resolution table, including its legacy 4:3 modes.
                constexpr CaptureProfile sizes[] = {
                    {"144p", 256, 144, 0, 0}, {"240p", 320, 240, 0, 0},
                    {"360p", 640, 360, 0, 0}, {"480p", 640, 480, 0, 0},
                    {"720p", 1280, 720, 0, 0}, {"1080p", 1920, 1080, 0, 0},
                    {"1440p", 2560, 1440, 0, 0}, {"2160p", 3840, 2160, 0, 0}
                };
                for (auto size : sizes) {
                    if (size.id == resolution) {
                        size.id = id;
                        size.fps = fps;
                        size.bitrate = 6000;
                        return size;
                    }
                }
            }
        }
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

// obs-webrtc spreads video at ten times the encoder's "bitrate" setting, which sends every
// frame as one burst and delays everything else on the uplink. Return the value that makes
// it send at twice the highest bitrate of the stream. The floor keeps keyframes of small
// streams from taking too long.
inline uint32_t whipPacingSetting(uint32_t maximumBitrate)
{
    constexpr uint32_t minimumPacing = 5000;
    constexpr uint32_t obsPacingFactor = 10;
    const uint32_t pacing = maximumBitrate * 2;
    return (pacing < minimumPacing ? minimumPacing : pacing) / obsPacingFactor;
}

inline const char* nvencEncoder(std::string_view codec)
{
    if (codec == "h264") return "obs_nvenc_h264_tex";
    if (codec == "av1") return "obs_nvenc_av1_tex";
    throw std::runtime_error("Unsupported capture codec");
}
