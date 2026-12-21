// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <algorithm>
#include <cstdint>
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
    enum class Source { Unknown, Monitor, Window };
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
        auto path = "/org/freedesktop/portal/desktop/request/" + prefix_ + "/" + std::string(token);
        requests_.insert(path);
        if (method == "Start") startRequest_ = std::move(path);
    }

    void response(const std::string& path, unsigned code, unsigned sourceType = 0, std::string appId = {}, uint32_t nodeId = 0) {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!requests_.erase(path) || result_ != Result::Waiting) return;
        // xdg-desktop-portal Request.Response: 0 success, 1 user cancelled,
        // 2 other failure (unknown nonzero codes remain failures).
        if (code != 0) result_ = code == 1 ? Result::Cancelled : Result::Failed;
        else if (path == startRequest_) {
            source_ = sourceType == 1 ? Source::Monitor : sourceType == 2 ? Source::Window : Source::Unknown;
            if (source_ == Source::Window) {
                appId_ = std::move(appId);
                nodeId_ = nodeId;
            }
        }
    }

    void sessionClosed(std::string_view path) {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!session_.empty() && path == session_) closed_ = true;
    }
    bool closed() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return closed_;
    }
    Source source() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return source_;
    }
    std::string appId() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return appId_;
    }
    uint32_t nodeId() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return nodeId_;
    }
    Result result() const {
        std::lock_guard<std::mutex> lock(mutex_);
        return result_;
    }
private:
    mutable std::mutex mutex_;
    std::string prefix_, session_, startRequest_, appId_;
    Source source_ = Source::Unknown;
    bool closed_ = false;
    uint32_t nodeId_ = 0;
    std::set<std::string> requests_;
    Result result_ = Result::Waiting;
};
