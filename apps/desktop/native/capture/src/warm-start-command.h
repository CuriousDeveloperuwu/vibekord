// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include "capture-profile.h"
#include "hardware-encoders.h"
#include <array>
#include <string>
#include <string_view>

namespace warm_start {
inline constexpr size_t maxCommandBytes = 8192;

struct Start {
    bool local;
    std::string codec, audio, backend, target, token;
    uint32_t bitrate;
    unsigned port;
};

inline unsigned relayPort(std::string_view text) {
    unsigned port = 0;
    const auto result = std::from_chars(text.data(), text.data() + text.size(), port);
    if (result.ec != std::errc{} || result.ptr != text.data() + text.size() || port == 0 || port > 65535)
        throw std::runtime_error("Invalid local relay port");
    return port;
}

inline bool validToken(std::string_view token) {
    if (token.size() != 64) return false;
    for (char c : token) {
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) return false;
    }
    return true;
}

// One command from the trusted supervisor, no arbitrary argv, URLs or paths.
// Source identity and platform-specific audio are validated by the existing
// capture code; the warm process never reads an additional start command.
inline Start parse(std::string_view line) {
    if (line.size() > maxCommandBytes || line.find_first_of("\r\n") != std::string_view::npos ||
        line.find('\0') != std::string_view::npos)
        throw std::runtime_error("Invalid warm start command");
    std::array<std::string_view, 9> fields{};
    for (size_t i = 0; i < fields.size(); ++i) {
        const auto sep = line.find('\t');
        if ((i + 1 == fields.size()) != (sep == std::string_view::npos))
            throw std::runtime_error("Invalid warm start fields");
        fields[i] = line.substr(0, sep);
        if (sep != std::string_view::npos) line.remove_prefix(sep + 1);
    }
    if (fields[0] != "start" || (fields[1] != "local" && fields[1] != "whip") ||
        !validBackendSelection(fields[6]))
        throw std::runtime_error("Invalid warm capture mode");
    (void)hardwareEncoders(fields[2]);
    const bool local = fields[1] == "local";
    if (local ? (fields[4] != "off" || fields[5] != "0" || !fields[8].empty()) : !validToken(fields[8]))
        throw std::runtime_error("Invalid warm capture credentials");
    return {local, std::string(fields[2]), std::string(fields[4]), std::string(fields[6]),
        std::string(fields[7]), std::string(fields[8]), parseCaptureBitrate(fields[3]),
        local ? 0u : relayPort(fields[5])};
}
}
