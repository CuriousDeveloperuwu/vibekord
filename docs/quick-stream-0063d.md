# 0063d — Quick Stream: Wayland, audio, managed OBS

Status: Prepared; extends 0063a–c. Apply 0063abc first, then 0063d, then run
formatting and tests. No new network protocol, permission grant or dependency.

## Use

Bind Start/stop Quick Stream in the desktop client's existing Hotkeys settings.
The selected, most recently joined voice server must be connected and the user
must have screen-share permission. On Wayland, the native confirmation opens the
existing screen-share options dialog; confirm Chromium or, where available,
managed OBS. Select the game in the portal and confirm the offered source in
Chromium's trusted local picker. No compositor focus or source identity is
inferred from a PipeWire ID. Select audio afresh: off by default, Chromium's
existing Linux application/system audio chooser or Windows application loopback,
or managed OBS's existing explicit PipeWire application/system audio selector.
An intentionally chosen monitor is possible; no automatic desktop fallback.

On Windows/X11, first select/confirm the recognized window and its profile as
in 0063a–c. Direct capture is still video only. Choose the capture-options path
for audio or engine selection, then explicitly reselect the source. It applies
the chosen quality settings without replacing global defaults or the remembered
engine. Wayland starts with global defaults: reliable executable-keyed profile
matching and automatic switching on Wayland remain unavailable.

Managed OBS is restricted to the existing negotiated native-whip-v1 capability,
server bitrate/codec support, compatible Linux Wayland helper and endpoint.
Use its existing source portal and audio cleanup. The shortcut stops the exact
local helper instance by opaque capture ID, not an arbitrary current OBS stream.
WHIP DELETE and server transport cleanup remain authoritative for native state.
No silent fallback to another capture engine on failure. If a native stream has
already ended independently, a press can clear the stale local owner before the
next start. The normal manual screen-share path remains available.

## Acceptance

- Quick Stream requires a real local hotkey arm, trusted confirmation, active
  same-origin main frame and eligible connected voice session. Picker grants
  expire after 120 seconds, can be claimed once, and are revoked on teardown.
  The Chromium display request must arrive within 15 seconds of the claim.
  Changing voice server while selecting a source invalidates the grant.
- On Wayland (including CachyOS/KDE), confirm portal selection, denial, cancel,
  single/multiple offered sources and actual window vs monitor behavior. Check
  that Chromium and OBS both work and that no desktop is selected without consent.
  Chromium now asks for an explicit source even when only one source is offered;
  Wayland may therefore show two consent steps. Do not equate an environment
  variable or a PipeWire ID with an authorized window.
- Audio must be off at the start of each picker session. Test app-only and
  explicit system audio, missing audio app, refusal, mute and leave/reconnect.
  Check actual remote audio and no capture of unrelated application audio.
- Test managed OBS on Wayland with supported/unsupported codec and hardware,
  denied portal, helper timeout, server rejection, channel changes, manual stop,
  helper crash and replacement. Quick stop must never stop a different helper.
  Verify exact WHIP DELETE and producer cleanup; use native audit procedures.
- Test direct video-only Windows/X11 and old desktop/client pairs as regression
  cases. The new picker target is returned only to an opt-in client; direct
  window target and ordinary bridge methods remain compatible.

## Validation and limitations

Run `bun run magic` and `bun run test`; build client and desktop, then test on
real Wayland/PipeWire and OBS runtime. The prepared patch was checked against
source excerpts and isolated TypeScript/model tests, not a full checkout or
actual game, portal, audio, WHIP session or GPU. The picker route reuses the
normal dialog/user-gesture behavior; real desktop hotkey activation and portal
cancellation still need testing. Audio authorization and engine selection are
session-local, not stored per game. OBS integration does not add unsupported
Windows/X11 native helpers, nor seamless automatic Wayland source replacement.
Complete native-dialog localization remains in 0085.
