// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <cstdint>
#include <optional>
#include <vector>

namespace league_follow {
enum class Role { Client, Game };
struct Key {
    std::uintptr_t window = 0;
    std::uint32_t pid = 0;
    std::uint64_t started = 0;
    Role role = Role::Client;
    bool operator==(const Key& other) const {
        return window == other.window && pid == other.pid && started == other.started && role == other.role;
    }
    bool operator!=(const Key& other) const { return !(*this == other); }
};
struct Snapshot {
    bool complete = false;
    bool gamePresent = false;
    std::vector<Key> windows;
};
class Policy {
    unsigned absent = 0;
    std::optional<Key> applied;
public:
    void committed(const Key& key) {
        if (!applied || applied->role != key.role) absent = 0;
        applied = key;
    }
    std::optional<Key> choose(const Snapshot& snapshot) {
        // A failed/partial snapshot is not evidence that the game exited.
        if (snapshot.gamePresent || !snapshot.complete) absent = 0;
        else if (absent < 2) ++absent;
        const auto candidate = [&](Role role) -> std::optional<Key> {
            std::optional<Key> only;
            unsigned count = 0;
            for (const auto& key : snapshot.windows) {
                if (key.role != role || !key.window) continue;
                if (applied && key == *applied) return key;
                only = key;
                ++count;
            }
            return count == 1 ? only : std::nullopt;
        };
        if (auto game = candidate(Role::Game)) return game;
        // Once the game is on air, don't bounce to the lobby while its process
        // is alive (or its exit is unconfirmed), even if its HWND disappears.
        if (applied && applied->role == Role::Game && absent < 2) return {};
        return candidate(Role::Client);
    }
};
} // namespace league_follow
