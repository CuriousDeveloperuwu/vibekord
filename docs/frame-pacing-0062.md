# 0062: Frame pacing and rendering

Status: Prepared. Based on `vibekord-dev` commit `0b643900` with 0059–0061
applied. No actual desktop, GPU or media session was available during patch
preparation. Reduced dropped frames and lower CPU/GPU usage must be measured,
not inferred from these changes.

## Changes

- The existing visibility reference-count mechanism now receives updates on
  intersection, document visibility, fullscreen and picture-in-picture changes.
  Hidden video has the existing 500 ms pause grace period; repeat hidden events
  do not extend it, and visibility resumes immediately. Cleanup is idempotent.
- Standard picture-in-picture remains visible even in a hidden tab or outside
  the fullscreen layout. When that API is absent (including browsers with
  opaque browser-managed PiP), document hiding alone is not used to suspend video.
  Without IntersectionObserver, keep the video eligible for playback rather than
  losing it permanently.
- Visibility updates use the existing server consumer-pause path; no new
  protocol, IPC, codec, permission or capture behavior. The caller still
  controls which video streams are eligible. Visibility does not pause screen
  audio or microphone audio, and does not override the manual pause preference.
- The hover FPS readout samples cumulative playback counters once per second,
  subtracts interval drops and uses actual elapsed time. If unavailable, it
  requests at most one outstanding video frame callback and uses cumulative
  presentation counts instead of counting every callback as a frame. This is
  an approximate playback FPS readout, not a physical display or latency probe.
  Reset on source changes, media emptied or document visibility changes; reject
  invalid counters. No artificial zero FPS for unavailable counters.
- The 0059 real-stream benchmark retains its per-frame callbacks deliberately:
  low-FPS tails and presentation gaps require detailed samples. Do not compare
  that metric directly to the lightweight hover FPS estimate.

## Local validation

From the root after applying 0059–0062:

```fish
bun run magic
bun run test
bun run --filter client build
```

The new visibility and counter tests cover repeated hide events, canceled hide,
PiP enter/leave, fullscreen, cleanup, unsupported APIs, invalid counters and
zero FPS during stalls. During preparation, seven tests passed using Node's test
runner after transpiling the Bun test imports to `node:test`. Standalone helper
TypeScript checks passed. The full Bun workspace and graphical integration
remain untested.

## Runtime acceptance matrix

Use the [0059 audit procedure](streaming-audit-0059.md) on the same hardware,
source, codec, resolution, bitrate and receiver layout before and after 0062.
Repeat each case at least three times after warmup. Record exact commits and
browser/Electron versions. Use the existing benchmark for visible runs and
receiver RTP counters / desktop performance overlay / GPU engine counters for
hidden runs. Do not run the benchmark on hidden video; it rejects such runs.

| Scenario | Expected behavior |
| --- | --- |
| One visible screen stream | No new pauses; stable decode/render FPS and audio |
| Multiple streams, scroll some out | Hidden video suspends after grace, visible video remains active |
| Scroll back before grace expires | No pause/resume round trip |
| Switch away, then return to document | Background video suspends where supported; resumes without a new share |
| Fullscreen one stream and exit | Non-fullscreen video pauses, visible video remains active |
| PiP while scrolling, switching tabs or fullscreen | PiP video remains active; leaving PiP restores ordinary visibility |
| Browser-managed PiP without standard API | No new document-hide suspension; verify Firefox explicitly |
| Manual pause, then hide/show | Manual pause remains in force |
| Screen audio with video hidden | Audio stays audible unless explicitly paused or muted |
| Floating/pinned cards and multiple views | A still-visible viewer keeps the shared consumer active |
| Stop/restart stream or disconnect during hide timer | No stale resume, no lost replacement consumer, no stuck video |
| Unavailable playback quality/callback API | No crash or fabricated FPS |

Capture CPU/GPU/RAM, decode and presented FPS, frame drops, p99 presentation
interval, freeze duration and UI responsiveness. For hidden runs additionally
check whether receiver video RTP bytes and decode counters stop progressing,
while audio continues. Verify Chromium web and Electron on Windows and Linux
AppImage (X11 and Wayland), Firefox, and bidirectional Sharkord peers.

The existing consumer visibility RPC is unchanged; in-flight requests can
still race against stream replacement or manual pause. Validate those lifecycle
cases under load; any demonstrated race needs a targeted follow-up. No
acceleration, zero-copy, compositor scheduling or FPS improvement is claimed
until measured against the baseline. Do not add frame interpolation or force
hardware flags as part of this patch.
