// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <algorithm>
#include <mutex>
#include <set>
#include <string>
#include <string_view>
#include <utility>

// Correlate only the newly staged ScreenCast session and its request paths.
// Other portal activity (including a previous capture) cannot cancel this one.
class PortalSelectionState {
public:
    enum class Result { Waiting, Cancelled, Failed };
    explicit PortalSelectionState(std::string sender) {
        if (!sender.empty() && sender.front() == ':') sender.erase(0, 1);
        std::replace(sender.begin(), sender.end(), '.', '_');
        prefix_ = std::move(sender);
    }

    void request(std::string_view method, std::string_view token,
                 std::string_view session, std::string_view sessionToken) {
        std::lock_guard<std::mutex> lock(mutex_);
        if (result_ != Result::Waiting || token.empty() || prefix_.empty()) return;
        if (method == "CreateSession") {
            if (!session_.empty() || sessionToken.empty()) return;
            session_ = "/org/freedesktop/portal/desktop/session/" + prefix_ + "/" + std::string(sessionToken);
        } else if ((method != "SelectSources" && method != "Start") ||
                   session_.empty() || session != session_) {
            return;
        }
        requests_.insert("/org/freedesktop/portal/desktop/request/" + prefix_ + "/" + std::string(token));
    }

    void response(const std::string& path, unsigned code) {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!requests_.erase(path) || result_ != Result::Waiting) return;
        // xdg-desktop-portal Request.Response: 0 success, 1 user cancelled,
        // 2 other failure (unknown nonzero codes remain failures).
        if (code != 0) result_ = code == 1 ? Result::Cancelled : Result::Failed;
    }

    Result result() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return result_;
    }
private:
    mutable std::mutex mutex_;
    std::string prefix_, session_;
    std::set<std::string> requests_;
    Result result_ = Result::Waiting;
};
