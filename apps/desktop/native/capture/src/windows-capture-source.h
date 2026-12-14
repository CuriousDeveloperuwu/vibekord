// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <cstdint>

struct obs_source;

constexpr auto windowsCaptureSourceId = "vibekord_windows_capture";

void registerWindowsCaptureSource();
void setWindowsCaptureWindow(obs_source* source, std::uintptr_t handle);
