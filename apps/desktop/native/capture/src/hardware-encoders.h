// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once

#include <array>
#include <stdexcept>
#include <string_view>

// Only libobs hardware encoders. The module may internally use a host-memory
// upload on hybrid GPUs; a PASS_TEXTURE registration alone is not evidence
// of zero-copy. Never silently substitute software encoding or another codec.
enum class EncoderBackend { Nvenc, Qsv, Vaapi, Amf };
struct HardwareEncoder {
    const char* id;
    EncoderBackend backend;
};

inline constexpr std::array<HardwareEncoder, 5> hardwareEncoders(std::string_view codec)
{
    if (codec == "h264") return {{{"obs_nvenc_h264_tex", EncoderBackend::Nvenc},
                                 {"obs_qsv11_v2", EncoderBackend::Qsv},
                                 {"ffmpeg_vaapi_tex", EncoderBackend::Vaapi},
                                 {"obs_qsv11", EncoderBackend::Qsv},
                                 {"h264_texture_amf", EncoderBackend::Amf}}};
    if (codec == "av1") return {{{"obs_nvenc_av1_tex", EncoderBackend::Nvenc},
                                {"obs_qsv11_av1", EncoderBackend::Qsv},
                                {"av1_ffmpeg_vaapi_tex", EncoderBackend::Vaapi},
                                {nullptr, EncoderBackend::Qsv},
                                {"av1_texture_amf", EncoderBackend::Amf}}};
    throw std::runtime_error("Unsupported capture codec");
}

inline constexpr const char* backendName(EncoderBackend backend)
{
    switch (backend) {
    case EncoderBackend::Nvenc: return "nvenc";
    case EncoderBackend::Qsv: return "qsv";
    case EncoderBackend::Vaapi: return "vaapi";
    case EncoderBackend::Amf: return "amf";
    }
    return "unknown";
}

// libobs defaults to the "hq" tuning with a quarter-resolution first pass.
// "low-latency" trades some rate-control precision for less encoder work.
// It stays opt-in until --compare-nvenc results from real GPUs justify it.
enum class NvencTuning { Quality, LowLatency };
struct NvencTuningSettings {
    const char* name;
    const char* tune;
    const char* multipass;
};

inline constexpr NvencTuningSettings nvencTuningSettings(NvencTuning tuning)
{
    if (tuning == NvencTuning::LowLatency) return {"low-latency", "ll", "disabled"};
    return {"quality", "hq", "qres"};
}

inline constexpr NvencTuning parseNvencTuning(std::string_view value)
{
    return value == "low-latency" ? NvencTuning::LowLatency : NvencTuning::Quality;
}

inline constexpr std::array<EncoderBackend, 4> hardwareBackends{
    EncoderBackend::Nvenc, EncoderBackend::Qsv, EncoderBackend::Vaapi, EncoderBackend::Amf
};

inline constexpr bool validBackendSelection(std::string_view selection)
{
    if (selection == "auto") return true;
    for (const auto backend : hardwareBackends) {
        if (selection == backendName(backend)) return true;
    }
    return false;
}

inline constexpr bool matchesBackend(EncoderBackend backend, std::string_view selection)
{
    return selection == "auto" || selection == backendName(backend);
}
