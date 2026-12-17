// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <optional>
#include <string_view>

namespace managed_switch {
struct Command {
    std::string_view id, target, audio;
    bool game;
};
inline std::optional<Command> parse(std::string_view line) {
    if (line.size() > 256 || line.substr(0, 7) != "switch\t") return {};
    line.remove_prefix(7);
    auto field = [&]() {
        auto end = line.find('\t');
        if (end == std::string_view::npos) return std::string_view{};
        auto part = line.substr(0, end);
        line.remove_prefix(end + 1);
        return part;
    };
    auto id = field(), target = field(), audio = field();
    if (id.empty() || id.size() > 10 || id.find_first_not_of("0123456789") != std::string_view::npos ||
        (line != "0" && line != "1") || (audio != "off" && audio != "application" && audio != "system"))
        return {};
    const bool game = line == "1";
    if (target == "portal") {
        if (game || audio != "off") return {};
    } else if (target.substr(0, 7) == "screen:") {
        if (game || audio == "application") return {};
    } else if (target.substr(0, 7) == "window:") {
        if (audio == "system") return {};
    } else return {};
    return Command{id, target, audio, game};
}
}
