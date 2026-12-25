// SPDX-License-Identifier: GPL-2.0-or-later
#include "hardware-encoders.h"

#include <iostream>

int main()
{
    const auto h264 = hardwareEncoders("h264");
    const auto av1 = hardwareEncoders("av1");
    if (std::string_view(h264[0].id) != "obs_nvenc_h264_tex" ||
        h264[1].backend != EncoderBackend::Qsv || h264[2].backend != EncoderBackend::Vaapi ||
        std::string_view(av1[0].id) != "obs_nvenc_av1_tex" ||
        std::string_view(av1[1].id) != "obs_qsv11_av1" ||
        std::string_view(av1[2].id) != "av1_ffmpeg_vaapi_tex" || av1[3].id != nullptr ||
        std::string_view(backendName(EncoderBackend::Vaapi)) != "vaapi" ||
        std::string_view(h264[4].id) != "h264_texture_amf" ||
        std::string_view(av1[4].id) != "av1_texture_amf" ||
        std::string_view(backendName(EncoderBackend::Amf)) != "amf") return 1;
    for (const auto backend : hardwareBackends) {
        if (!validBackendSelection(backendName(backend)) || !matchesBackend(backend, "auto")) return 3;
        for (const auto other : hardwareBackends) {
            if (matchesBackend(backend, backendName(other)) != (backend == other)) return 4;
        }
    }
    if (!validBackendSelection("auto") || validBackendSelection("software") ||
        validBackendSelection("NVENC") || validBackendSelection("") ||
        matchesBackend(EncoderBackend::Nvenc, "software")) return 5;
    // The live default must not change without an explicit choice.
    if (parseNvencTuning("") != NvencTuning::Quality ||
        parseNvencTuning("LOW-LATENCY") != NvencTuning::Quality ||
        parseNvencTuning("low-latency") != NvencTuning::LowLatency ||
        std::string_view(nvencTuningSettings(NvencTuning::Quality).multipass) != "qres" ||
        std::string_view(nvencTuningSettings(NvencTuning::Quality).tune) != "hq" ||
        std::string_view(nvencTuningSettings(NvencTuning::LowLatency).multipass) != "disabled" ||
        std::string_view(nvencTuningSettings(NvencTuning::LowLatency).tune) != "ll") return 6;
    try {
        (void)hardwareEncoders("vp9");
        return 2;
    } catch (const std::runtime_error&) {}
    std::cout << "hardware-encoders ok\n";
}
