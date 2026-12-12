// SPDX-License-Identifier: GPL-2.0-or-later
#pragma once
#include <functional>
#include <string>

// A fresh local user choice, never a renderer-supplied source ID.
// Empty result means cancel, timeout or lost supervisor.
std::string pickWindowsMonitor(const std::function<bool()>& cancelled);
