# 0059: Electron/Chromium streaming performance baseline

Status: prepared, not verified on target hardware. Source baseline: `0b643900`
(`vibekord-dev`, 0058). No capture, encoder, transport or codec behaviour is
changed by this patch. The goal is to reproduce and locate bottlenecks before
0060–0062, not to promise an improvement.

## Existing instrumentation and limits

- The screen-share settings synthetic benchmark uses a local canvas and two
  WebRTC peers. It reports negotiated codec, encode/decode FPS and encoder
  information, not real screen capture, SFU or game performance.
- In a diagnostic build (`VITE_VIBEKORD_BENCHMARK=1`), open the received
  stream and go to **User Settings → Devices → Screen Sharing → Benchmark**.
  The benchmark uses a 15 s warmup, 60 s measurement, one-second RTP samples
  and video frame callbacks from the preview in settings. Use its
  JSON export; the selected target profile and bitrate are entered by the
  operator, not remotely measured. The `obs` label does not distinguish managed
  libobs from external OBS Studio, so the manifest records that distinction.
- The sender's screen-share stats report actual codec, codec parameters,
  capture FPS if exposed, encoded FPS, bitrate and encoder implementation.
  The desktop performance overlay reports Electron CPU and working-set RAM by
  process group. Its GPU process CPU is **not GPU utilization**, and the native
  helper and external OBS are not guaranteed to be included in Electron totals.
- GPU feature status and `powerEfficientEncoder`/`powerEfficientDecoder` are
  hints, not proof of hardware encode/decode. Verify video-engine activity with
  platform tools. RTP RTT, jitter buffer delay and encode/decode time are not
  glass-to-glass latency. Do not sum them to invent an end-to-end value.

## Reproducible matrix

Use isolated accounts/servers and the same two machines throughout each export.
Record exact sender, receiver and server revisions, Electron/Chromium/browser
and OBS/libobs versions, OS/kernel, X11/Wayland, GPU(s), driver, CPU, display
refresh rate, network path, server bitrate caps, capture permissions, codec
profile, power settings and source. If anything changes, start a separate export.

1. Record a 60-second idle baseline on both hosts and a game-only baseline if
   using a game. Use a repeatable, non-private motion/detail scene or a replay.
2. Test 720p60 and 1080p60; add 1440p60/120 only when both sides support them.
   Begin with mutually supported H.264 and matching profile, then test other
   codecs separately. Use the same target FPS, dimensions, bitrate, source,
   screen audio state and receiver layout. Keep the receiver stream visible.
3. Run Chromium, managed OBS (where available), and external OBS WHIP as
   separate engines. Alternate order and collect at least three valid runs per
   engine/condition; keep the same sender and channel. Record failures as well
   as successful exports. Repeat with a static scene, motion and a game, then
   with additional visible streams as a separate condition. Do not treat
   unsupported modes as performance failures or silently change settings.
4. Start resource sampling with the 60-second measurement, after warmup. Sample
   both hosts every second, recording elapsed seconds and system-wide CPU/GPU
   load (percent), used physical RAM and VRAM (MiB), and video encode/decode
   engine percentages where available. Also record process-level figures for
   Electron, native helper, OBS, game and server separately in local notes.
   On Windows use Task Manager/Performance Monitor (GPU video encode/decode
   engines and dedicated memory); on Linux use `pidstat`, `free`, and GPU-specific
   tools (`nvidia-smi`, `intel_gpu_top`, or `amdgpu_top`) as available. Record tool,
   metric scope and GPU adapter. Do not substitute CPU, shared memory or total
   GPU engine sums for VRAM or video-engine utilization. Use null if unavailable.
5. Measure glass-to-glass delay separately with a visible changing clock or
   frame counter and a high-speed camera showing source and receiver together.
   Collect at least ten paired measurements per run; record camera rate and
   uncertainty. A 60 FPS camera alone has roughly 16.7 ms frame granularity.
   Do not capture private content or publish raw screen recordings.
6. Export the receiver benchmark JSON. Match each manifest entry to its exact
   `startedAt` value. Use sender stats during the same interval for capture and
   encode FPS (record interval averages, not a single peak), encoder/decoder
   implementation and actual sender dimensions/bitrate in notes. Missing data
   remains null. Record any counter reset, source switch, backgrounding or
   interrupted run as a failure and repeat; do not combine partial windows.

Repeat the matrix on Windows and Linux AppImage (X11 and Wayland), plus browser
Chromium and Firefox receiver smoke checks. Keep upstream Sharkord sender and
receiver cases separate from fork-only WHIP. Do not require the handshake for
ordinary Chromium screen sharing.

## Assemble evidence locally

Copy `streaming-audit-0059.manifest.json` into a private results directory and
fill it from the real measurement. The template contains no measurements. Add
one entry per exported run; `sender` and `receiver` arrays contain samples in
ascending elapsed seconds, e.g. `{ "seconds": 0, "cpuPercent": null,
"gpuPercent": null, "ramMiB": null, "vramMiB": null,
"encodeGpuPercent": null, "decodeGpuPercent": null }`. All resource metrics
are optional when unavailable; the report explicitly flags missing core fields.
Use identical `condition`, `source`, `layout` and `latencyMethod` strings for
matched runs, including audio settings, workload and other controls in the
condition label. Keep manifest and benchmark local: exports include channel and
user IDs. Do not add tokens, URLs, IPs, SDP, device IDs or private window titles.

```fish
bun packages/scripts/src/streaming-audit.mjs benchmark.json manifest.json > audit-report.json
node --test packages/scripts/src/streaming-audit.test.mjs
```

The report preserves actual receiver resolutions, FPS and drop counts, groups
only identical requested settings and negotiated codec/FMTP (including profile),
and separates managed and external OBS. Resource medians/min/max and sample
counts are per-run; latency is based only on measured samples. Missing metrics
are null, not zero. `readyForReview` means a group has at least three runs per
included engine (including Chromium), with the required measurements; it does
not mean that a platform passed, that hardware acceleration is active, or that
any particular engine is faster. Exact FMTP matching is intentionally conservative;
if profiles differ, investigate instead of pooling the runs.

## WHIP lifecycle and interoperability checklist

Existing source tests: `apps/server/src/runtimes/__tests__/native-share.test.ts`
(token replay, leave/rejoin, separate transport cleanup),
`apps/server/src/helpers/__tests__/native-share-sdp.test.ts`,
`native-share-av1.test.ts`, and
`apps/desktop/src/main/screen-share/__tests__/whip-relay.test.ts` (token
substitution, redirect/origin isolation, DELETE, bad SDP and cleanup).
Run the workspace test suite; source review is not a new successful test run.

| Scenario | Expected | 0059 evidence |
| --- | --- | --- |
| Ordinary Chromium share, mixed Sharkord/Vibekord | Video/audio received; normal stop and restart | Pending |
| WHIP with global/channel permission denied, no capability or no voice session | Rejected; no native transport | Pending |
| Allowed WHIP with valid token; replay, expiry, revoked or old-session token | One accepted ingest; remaining attempts rejected | Pending |
| OBS stop, application exit, voice leave, server disconnect | Native transport/producers and relay cleaned; voice unaffected where still connected | Pending |
| Reconnect with fresh token | New stream, no duplicate consumers or stale stream state | Pending |
| Portal cancellation/source loss and manual stop | No unrelated source captured; resources cleaned | Pending |
| Managed/external OBS to supported Chromium/Firefox receiver | Actual codec/profile and decoded frames recorded; audio checked separately | Pending |

Use a disposable server, record test revision and pass/fail plus sanitized error
category. Check remaining native producers/transports before/after each run.
Never paste bearer tokens, raw SDP, private server logs or ICE addresses into
reports. For unsupported codec/receiver, record the fallback or explicit error.

## Bottleneck attribution and completion

Compare median results plus per-run variation, not best runs. Low source FPS
with a healthy encoder suggests capture/workload pressure; healthy capture but
low encoded FPS or high encode time suggests encoding pressure; good send FPS
but low receive FPS with loss suggests transport/SFU; healthy receive FPS but
low decode/render FPS suggests receiver decode/render pressure. Confirm each
hypothesis with resource counters and one controlled change; none of these
patterns proves causation by itself. Compare game-only and streaming game FPS
and memory use; record deviations from target settings. Prioritize 0060–0062
only after identifying the bottleneck and preserving the fallback.

Current results: no physical measurements recorded. The standalone audit
processor was tested with synthetic fixtures only. Workspace build, native
WHIP lifecycle, real GPU performance and target-platform matrix are pending.
Record revision, raw measurement evidence (sanitized), tool versions,
reproduction steps and confirmed bottleneck(s) before changing 0059 to Verified.
