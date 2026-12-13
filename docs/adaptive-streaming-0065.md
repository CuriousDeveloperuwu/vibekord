# 0065: Adaptive streaming quality

Status: Prepared; isolated policy tests passed, live streaming acceptance pending.

## Policy and scope

The existing Chromium/Electron WebRTC producer already has a user/server-clamped
maximum bitrate and frame rate. WebRTC congestion control decides the actual
bitrate; mediasoup controls negotiated receiver simulcast layers. Do not infer
available bandwidth from a static screen's encoded rate or run a competing
bandwidth controller. Never renegotiate a codec or alter an explicit receiver
layer selection while streaming.

The new sender-side controller uses a single outbound media RTP report from
`RTCRtpSender.getStats()` every three seconds, only while a screen producer is
live. It does not depend on the stats popover. It ignores retransmission codecs,
ambiguous streams, duplicate timestamps, reset counters, stalled/static frames,
unknown limitation reasons, muted tracks and gaps. Three consecutive independent
CPU-limited intervals are required to lower quality. Eight healthy intervals
and at least 45 seconds since the last change are required to recover a step;
reductions are separated by at least 15 seconds. A renewed CPU limit within 90
seconds of recovery delays the next recovery attempt by 90 seconds.

| Step | Motion (relative to original scale) | Detail (relative to original FPS cap) |
| --- | --- | --- |
| 0 | 1x | 100% |
| 1 | 1.25x | 75% |
| 2 | 1.5x | 50% |

Detail retains its requested resolution and rounds the reduced FPS cap down,
with a floor of 10 FPS or the original cap if lower. Motion retains its requested
FPS cap and does not intentionally scale below 320x180. The actual encoding
resolution and frame rate remain subject to browser adaptation. The saved
settings, capture track, negotiated codec, bitrate ceiling, audio and receiver
layer choices are not changed. No renegotiation, new track or canvas is needed.

Only one active encoding with no reported layered scalability mode (or L1T1)
is eligible. Explicit simulcast/SVC and native/external OBS are unchanged.
Browser support for encoder stats and sender parameters is optional; missing or
rejected parameters stop adaptation and leave the last accepted configuration
in place. A different writer changing the controlled field also stops it.
The producer's close event stops polling; an in-flight stats read cannot apply
changes after producer invalidation. Already submitted browser writes cannot
be cancelled, including when League replaces the track. Track changes reset
measurement evidence, not the existing quality step. The initial motion
preference is completed before polling starts.

## Validation

Run `bun test apps/client/src/components/voice-provider/__tests__/adaptive-screen-share.test.ts`
and the complete client/server test suite. Isolated tests cover thresholds,
recovery/backoff, missing and stale evidence, RTX, cap preservation, SVC,
rejected writes, track replacement, cancellation and another parameter writer.
The isolated test run used Node with equivalent test imports and TypeScript
checking of the helper; it is not a full client build.

Use the 0059 audit matrix and 0060 acceleration checks for an A/B comparison:
measure with the same sender, receiver, negotiated codec and user quality.
For baseline use the pre-0065 build. Record the `screen: adaptive CPU quality`
log (step and cap), capture/encode/render FPS, encoder implementation, actual
resolution, bitrate, drops, latency, CPU/GPU and memory. Repeat each case at
least three times, with the stats panel both closed and open.

- Motion and detail at 1080p60, 1440p120 and a low-resolution/low-FPS profile;
  introduce and remove encoder CPU load, then reintroduce it during recovery.
- Static screens, bandwidth-only restrictions, packet loss and recovery;
  check that bandwidth control is not overridden and no spurious step occurs.
- Hardware and software H.264, VP8, VP9, AV1 where negotiated; verify actual
  codec and supported receiver playback, including Firefox.
- Manual receiver quality, automatic simulcast, layered sources, audio,
  pinned/PiP and hidden streams; verify no change to receiver layer preferences.
- League track replacement, manual stop, reconnect, failed setParameters,
  backgrounded desktop and browser; ensure no old producer remains polled.
- Compare CPU load against the 0059 baseline. Do not claim a performance gain
  until measured, and do not mark the roadmap verified on unit tests alone.

## Remaining scope

No new bitrate controller, automatic codec switching, native OBS adaptation or
SVC policy is implemented here. Those paths need controlled 0059 data and
receiver capability checks before changes. This patch bounds CPU adaptation,
not all possible oscillation in the underlying browser congestion controller.
