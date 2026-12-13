# 0067: Streaming pipeline diagnostics

Status: Prepared; no hardware or end-to-end performance claim. Apply after
0059–0066 (the receiver view uses decoder evidence added by 0060).

## Sender (Chromium / Electron)

Open the existing statistics popover during a local Chromium screen share.
The diagnostic uses two successive reports from the same producer and track,
without adding a poller or changing media negotiation, capture or quality.
The first report, report resets, intervals longer than five seconds and
multi-encoding reports do not produce interval diagnostics. RTX/FEC are
excluded when identified by the report. Missing fields are shown as —.

- Capture FPS uses the linked video media-source frame counter and its own
  timestamps; no unrelated media-source report is substituted.
- Encoded and sent FPS use outbound RTP counter deltas. Encode time per frame
  uses delta totalEncodeTime / delta framesEncoded, not the lifetime mean.
- Bitrate is the primary RTP bytesSent delta in kbit/s. The selected candidate
  pair bandwidth estimate and RTT are connection-wide, not per-stream.
- CPU/bandwidth flags are browser reports; capture-to-encode and encode-to-send
  gaps are hints and may reflect intentional adaptation or counter timing.
  A static source or low bitrate alone is not evidence of overload.
- Acceleration is classified from the actual reported encoder implementation
  and power-efficiency hint; generic wrappers and contradictions are unknown.
  This is not proof of GPU utilization or zero-copy.

## Receiver (Chromium or OBS sender)

Run the existing 75-second real-stream benchmark, in a visible foreground
layout with a known moving workload. The latest matching run per engine shows
received, decoded and presented FPS, decode time, RTP loss percentage, actual
reported decoder implementations (including changes) and diagnostic hints.
The downloaded version-1 JSON preserves every existing field and adds a
`diagnostics` object to each run. The 0059 report can still read the old fields.

Hints use conservative, explicit thresholds: stage FPS less than 80% of the
previous stage (at least 5 FPS), receiver RTP loss at least 1% with at least
100 reported packets, or reported dropped frames/missed callbacks. The manually
entered target FPS is not the measured capture FPS. At least 45 samples and
50 seconds in both windows, with no more than 3 seconds difference, are
required for receiver stage hints. A low received FPS cannot identify the
sender or network cause on its own. Decoder and presentation drops can overlap;
do not add them. No warning does not mean all stages are healthy.

## Verification matrix (still to run on hardware)

1. Run the existing 0059 baseline on the same host, source, resolution, FPS,
   codec, bitrate, audio and layout. Alternate OBS and Chromium; repeat three
   times per condition. Capture sender stats and receiver JSON at matching times.
2. Compare static desktop with moving test pattern; do not treat low static FPS
   as a bottleneck. Use 1080p60 and 1440p120 where supported.
3. Test CPU saturation, intentional network impairment in a lab, and a
   constrained receiver separately. Check that the corresponding evidence
   changes and that unrelated stages are not presented as a proven cause.
4. Check actual video engine counters using platform-specific GPU tools; compare
   with the reported implementation. Include an intentionally software path.
5. Close/reopen stats, change capture source, switch stream, stop/restart,
   reconnect, hide/show, use PiP and test an upstream peer. Check no extra polling
   when the stats subscriber is gone, no stale metrics, and no media regressions.
6. Managed/external OBS sender-side GPU usage and capture counters still require
   existing native helper debug logs or OBS statistics and external tools. No
   cross-process correlation, capture-to-display latency or GPU proof is claimed.

## Isolated tests

`bun test apps/client/src/helpers/__tests__/stream-diagnostics.test.ts`

The nine fixture tests were run using Node 22's test runner with only test-runner
and import-extension substitutions. The helper passed strict TypeScript checking
with DOM libraries. Full client/desktop/server build and live browser/SFU
validation remain outstanding. Patch context was checked on reconstructed source
excerpts, not a complete checkout.
