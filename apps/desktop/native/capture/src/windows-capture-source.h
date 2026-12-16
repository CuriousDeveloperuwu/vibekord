// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <memory>

namespace league_follow { struct Process; }
constexpr auto windowsCaptureSourceId = "vibekord_windows_capture";

void registerWindowsCaptureSource();
// Called by the helper's control thread, not the OBS render thread.
void pumpWindowsGameCapture();
// Only the validated, currently committed video owner is published.
std::shared_ptr<league_follow::Process> windowsCaptureAudioProcess();
