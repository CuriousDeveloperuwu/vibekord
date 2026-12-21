// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <memory>
#include <functional>
#include <string_view>

namespace league_follow { struct Process; }
constexpr auto windowsCaptureSourceId = "vibekord_windows_capture";

void registerWindowsCaptureSource();
// Called by the helper's control thread, not the OBS render thread.
void pumpWindowsGameCapture();
bool windowsCaptureWaitingForLeagueClient();
// Only the validated, currently committed video owner is published.
std::shared_ptr<league_follow::Process> windowsCaptureAudioProcess();

// Open a second WGC capture while the current source is still on air.
// The beforeCommit callback disconnects old audio before publishing the new owner.
bool switchWindowsCapture(std::string_view target, bool game, bool applicationAudio,
    const std::function<bool()>& cancelled, const std::function<void()>& pump,
    const std::function<void()>& beforeCommit);
