# 0063a–c — Local game detection, Quick Stream and per-game profiles

Status: Prepared (initial implementation, platform validation and limitations below).
The optional [0063d follow-up](quick-stream-0063d.md) adds a consented picker route, audio and managed OBS; the limitations below describe 0063a–c alone.

## Usage

Enable the existing desktop hotkeys and bind **Start/stop Quick Stream** in the
client's Hotkeys settings. No default key is registered. Join a voice channel
with global and channel screen-share permission on the selected server.

On Windows or an X11 Linux session, press the shortcut with a game focused.
A focused Steam executable or previously registered executable is matched to
an enumerated window. Otherwise choose a window in the existing trusted local
picker (window sources only). Confirm the exact window in the native dialog.
Use current global screen settings, load a saved profile, save current settings
as a profile (manual registration), or forget that profile. To update a profile,
first adjust the usual screen settings, then use Save current settings and share.
The shortcut stops only a stream that it started, not manual or native shares.

Profiles store resolution, FPS, codec, bitrate and motion/detail preference in
`quick-stream-profiles-v1.json` in the desktop app user-data directory, keyed by
an executable-path hash. They do not store window IDs, process lists, titles,
tokens or audio/device IDs. They are local to the desktop installation. A path
hash is not an anonymity guarantee against someone who can inspect the machine.
The existing bitrate cap and codec negotiation apply without a fork handshake.
An unresolved Wine loader cannot key a profile. No remote game database, polling,
Steam API, process-memory reading or game presence is used.

## Safety and integration

The main process arms a five-second preparation request from an actual local
hotkey, bound to the selected connected voice server. It validates origin/frame,
voice state and permission; existing server producer checks remain authoritative.
The trusted picker and native confirmation are required before capture. The
short-lived ticket verifies the exact source, PID, start time and executable
before and after the existing explicit-window capture path; the second check
consumes it. No arbitrary renderer-supplied target is accepted by the new IPC.
The existing media access permission and OS capture rules still apply. X11
window ownership properties are hints (not a security boundary); the explicit
local confirmation is essential. Normal shares and upstream peers are unchanged.
The existing League follow dialog/lease is reused where supported; the capture
stream object stays stable over League track switches. Navigation, voice leave
and teardown cancel pending authorization. A quiet-interval gate and the existing
screen-share mutex suppress overlapping starts and typical press-only key repeats.

## Current limitations / release gates

- **Windows and Linux X11 only** for direct quick capture. Wayland/Xwayland and
  macOS fail closed; use the ordinary consented picker. Do not silently fall back
  to a desktop source. Wayland portal shortcut binding is still available, but
  exact window identity and source authorization must be validated before enabling
  quick capture. `xprop` must be installed for X11 (`xorg-xprop` on Arch).
- Steam detection is a path heuristic, not a catalog. Proton/Wine detection only
  resolves an existing absolute `.exe` path in argv[0] (including Z: mapping).
  Other Wine layouts, sandboxed Steam, launcher processes and non-EWMH compositors
  are unverified. Unknown games require a manual selection; ambiguous or missing
  owners are refused. Windows HWND and X11 XID mapping require real-device tests.
- Direct Quick Stream is intentionally **video only**. Existing manual capture
  retains its application/system-audio and cursor options. Exact game audio scope,
  native OBS quick start, cursor options and automatic Wayland switching are not
  implemented in this initial patch. No saved audio authorization is replayed.
- The selected view must be the most recently joined voice server; hidden/other
  server starts are refused. Explicit native confirmation is required even for
  known games. Press-only platforms cannot distinguish every possible held-key
  repeat pattern; verify with real keyboard/desktop settings.
- Local native dialog strings use English; the hotkey label uses an i18n fallback.
  Complete localization in 0085. Profiles can be replaced/forgotten from the
  consent dialog; no independent game-library UI is added.
- The repository build and real game/portal tests remain required. Do not mark
  these rows Verified until all acceptance items are tested or explicitly deferred.

## Acceptance matrix

| Test | Expected |
| --- | --- |
| Windows native/Steam game, X11 native game | Exact consented window; negotiated codec and capped bitrate |
| Proton/Wine games sharing loader | Distinct executable-keyed profiles, or no saved identity if unknown |
| Unknown focus, multiple windows, no PID | Explicit window picker or safe refusal, never desktop |
| Cancel chooser/dialog, denied media permission | No capture or producer |
| Window closes/PID reused during confirmation/capture | Refuse or stop new track before publishing |
| Key repeats and overlapping manual start | At most one start; unrelated stream not stopped |
| Voice leave/reconnect/server switch while pending | No stale capture or state update |
| League lobby/game/return | Existing opt-in follow on supported platform, same profile and logical stream |
| Wayland/AppImage, missing xprop | No direct capture; normal screen-share path remains available |
| Sharkord/Vibekord peers | Baseline Chromium screen producer; no new network protocol or game presence |

Run `bun run magic` and `bun run test` in the repository. Targeted pure tests:
`bun test apps/desktop/src/main/screen-share/__tests__/quick-stream-model.test.ts`
from the root. Record actual platform, revision, Electron version and driver,
real start/stop/leave behavior, effective quality and resource usage. No hardware
or platform performance guarantee is made by this patch.
