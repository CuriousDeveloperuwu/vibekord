# In-session stream source switching and automatic audio

Base: Vibekord dev RC5, commit `75cd0a61e7a97dc8abdd256ad5bc77fe8daeff1d`.

## Behavior

- Both active stream buttons display Switch source and Stop stream. A manual
  Chromium replacement uses the existing video producer, capture stream
  identity, negotiated quality and adaptive sender. The old track is stopped
  only after replacement; cancellation retains the old video and audio.
- Windows managed OBS stages WGC against the locally approved HWND, PID and
  process creation time (or a real monitor). The scene, encoder, WHIP relay,
  resource and preview output remain in the same helper. The old WGC/game
  source remains until the replacement has dimensions; approved game capture
  can then become active. A manual override revokes League follow.
- Linux managed OBS can stage a fresh portal selection in a separate scene
  without attaching that scene to the output until it is ready. This path is
  video-only, experimental, and cannot use a previously saved portal token.
- The version 5 desktop bridge advertises the feature to the matching client.
  Version 1-4 callers do not receive the new methods. The main process requires
  a current, active voice session and exact capture ownership. The helper
  advertises source-switch readiness before main may send a bounded command.

## Audio scope

| Path | Monitor | Window/game |
| --- | --- | --- |
| Windows Chromium | System excluding Vibekord on supported Windows | Verified process tree on supported Windows |
| Windows managed OBS | Existing default-output WASAPI system mix | Verified process tree on supported Windows |
| Linux Chromium (X11) | Confirmed monitor, PipeWire with own audio excluded | Video only; the X11 window PID is client-controlled |
| Linux Wayland Chromium and OBS | Video only when the portal does not expose a trusted source scope | Video only |
| Browser without desktop bridge | Monitor audio if browser grants it | Browser tab audio if granted; native windows video only |

Share audio off never selects an audio route. Missing or unsupported application
audio must never fall back to system audio. The standalone web client requests
monitor audio where available and suppresses unverified native-window audio.
A missing audio track is a supported video-only outcome, not a notification;
capture errors remain in diagnostics. Native Windows maintains one Opus
encoder when the switch is on, including a silent route for unavailable audio.
The screen-to-window transition disconnects the old system route before
committing the image. Chromium reuses its screen-audio producer when present.

Known limitations: native Windows monitor capture still uses the default
WASAPI output and can include Vibekord playback. Wayland's existing capture
interfaces cannot safely associate audio with the portal's chosen source.
Chromium League-follow video changes silence the old application audio rather
than guessing the new process. Native Windows League-follow retains its existing
verified process-audio retargeting. Older explicitly routed Linux OBS streams
cannot switch without restarting. Windows and Wayland runtime behavior needs
physical-system verification. The native helper observes the matching portal
request response: explicit cancellation ends selection without a toast and
keeps the previous source during a switch. Denial, other failures and lack of
a conclusive portal response still take the normal error/timeout path. This
uses the shared GIO session-bus connection of the packaged OBS 33.0.3 module
and does not bypass portal consent.

The Windows OBS picker enumerates screen/window identifiers about every 1.5
seconds, refreshing thumbnails and the supplementary League scan no more
often than every six seconds after completion. A newly discovered item may
temporarily have no thumbnail. A native-only League entry is verified against
its actual executable when selected; cached discovery never grants consent.

## Local verification checklist

1. Apply to the exact base, run workspace formatting, static types/lint, Bun tests,
   all native CTest targets and package builds. The native helper must be rebuilt
   together with the desktop and server client.
2. On Windows, test OBS and Chromium with monitor -> window -> game -> monitor.
   Observe a second client: no new stream entry or manual rejoin, unchanged
   server quality, no old capture left running.
3. Repeat with Share audio enabled and disabled. Play audio from the selected
   app, an unrelated app, and Vibekord. With a window selected only the selected
   process tree should be audible. With a monitor selected, check the documented
   system mix. Try a silent or disappearing application.
4. Cancel the picker and select a window that closes during staging. Verify the
   old source survives. Switch repeatedly; stop or leave voice while a picker
   is open. Verify the helper is not orphaned.
5. Start League follow, manually choose another source, then launch/close a game.
   Verify the manual source remains. Repeat without manual selection to check
   the existing follow path and OBS application-audio retargeting.
6. On X11 and Wayland verify the documented audio behavior, portal cancellation,
   and source isolation. Try a legacy client/server and the upstream compatibility
   path. Inspect obs.log for protocol and native helper errors.

## RC5 build verification

Build revision `d7f0d2fa2da22cce12b033e72d429fda98ca20d4` passed formatting,
types, lint, 2,970 workspace tests and all ten native Linux CTest cases. The
Chromium Playwright audio suite passed both cases using synthetic input and the
real SFU. The source-switch regression checks that old capture tracks end and
stereo audio still reaches the existing receiver after the source changes.

The X11 window property used in the original patch can be set by an
application. This build enables automatic X11 audio only for confirmed
monitors. X11 windows share video only.
