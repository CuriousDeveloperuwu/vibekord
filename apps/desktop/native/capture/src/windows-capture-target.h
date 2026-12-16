// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <charconv>
#include <cstdint>
#include <optional>
#include <string_view>

namespace windows_target {
template<typename T>
bool number(std::string_view text, T& out) {
    if (text.empty()) return false;
    const auto parsed = std::from_chars(text.data(), text.data() + text.size(), out);
    return parsed.ec == std::errc{} && parsed.ptr == text.data() + text.size();
}
struct Window {
    std::uintptr_t hwnd = 0;
    std::uint32_t pid = 0;
    std::uint64_t started = 0;
    std::string_view root;
};
// Legacy HWND-only WGC remains available. Hook and application audio require an
// identity from the approved picker. The install root, when present, is UTF-8 hex.
inline std::optional<Window> parse(std::string_view target, bool follow, bool identityRequired) {
    if (target.substr(0, 7) != "window:" || target.back() == ':') return {};
    target.remove_prefix(7);
    Window out;
    auto field = [&]() {
        const auto end = target.find(':');
        const auto part = target.substr(0, end);
        target = end == std::string_view::npos ? std::string_view{} : target.substr(end + 1);
        return part;
    };
    if (!number(field(), out.hwnd) || !out.hwnd) return {};
    if (!target.empty()) {
        // Old follow protocol contained just the root after HWND.
        if (follow && !identityRequired && target.find(':') == std::string_view::npos) {
            out.root = target;
            return out;
        }
        if (!number(field(), out.pid) || !out.pid || !number(field(), out.started) || !out.started)
            return {};
        out.root = target;
    }
    if (identityRequired && !out.pid) return {};
    if (follow != !out.root.empty()) return {};
    return out;
}
} // namespace windows_target
