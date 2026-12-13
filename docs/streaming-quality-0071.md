# 0071: Paired streaming quality and latency validation

Status: Prepared. Based on `31ec924f25b794bae3a51f820909bc2ba84606df`.
The diagnostic is additive; no production capture, codec, bitrate, playback,
permissions or protocol behavior changes. Actual engine measurements and
release acceptance are still pending. This patch adds only new files so it
can be integrated after the concurrent 0059–0070 Codex audit without editing
its working files. On integration, link this document from the 0071 roadmap
row, preserving any evidence already added by Codex.

## Why a paired test?

A perceived Chromium disadvantage is a useful hypothesis, not a measured
result. Test Chromium against managed OBS or external OBS separately, under
matching conditions. Reuse the receiver benchmark, the sender diagnostics
and the resource audit from [0059](streaming-audit-0059.md),
[0067](streaming-diagnostics-0067.md) and [0069](resource-audit-0069.md).
The new local fixture and report avoid modifying the live media pipeline.

Do not compare the settings page's synthetic loopback score to an actual
OBS stream. The former does not include desktop capture or the server.
A lower bitrate, fewer frames, lower resolution or different codec can make
one engine cheaper by delivering less work. Do not equate any single metric
or a GPU acceleration flag with image quality, hardware utilization or latency.

## Controlled motion and latency fixture

From the repository root:

```fish
node --test packages/scripts/streaming-quality/compare.test.mjs
and node --test packages/scripts/src/streaming-audit.test.mjs
```

Serve the local fixture on the sender machine (no network service beyond
localhost, no dependencies or private content):

```fish
python -m http.server 8771 --bind 127.0.0.1 --directory packages/scripts/streaming-quality
```

Open `http://127.0.0.1:8771` in a separate browser window. Use the fullscreen
button on the capture display. The canvas draws a repeatable moving pattern
with elapsed milliseconds, frame number, source animation callback FPS and
physical canvas dimensions. The timer is rendered into the actual captured
pixels; it does not depend on receiver time or synchronized machine clocks.
The source FPS is the animation callback rate, not a capture/encode metric.
Keep the source visible; do not resize, background or move it across displays
mid-run. Record any visibility changes, source FPS and refresh rate. Use a
source display capable of the target refresh rate. Measure actual game/replay
and static workloads separately; the fixture is not a GPU/game benchmark or
an image-quality reference. The moving timer makes it inappropriate for a
true static-content test.

### First comparison on the current system

Use the same sender, receiver, server, network path, display/refresh rate,
source, layout, power settings, capture region, audio setting and actual
codec/profile throughout a report. Prefer a separate receiver host. Record
revision, OS/kernel, GPU/driver, Electron and OBS/libobs versions, browser,
server bitrate caps, capture path (Wayland/X11/Windows), and actual encoder.
Use a controlled test room and no personal content.

1. Start with 1080p60, a supported common codec/profile and identical target
   bitrate, with audio disabled. Collect idle/resource baselines. If the source
   supports it, test 1440p60 and 1440p120 as separate conditions afterwards.
2. Before starting, plan three pairs: Chromium then OBS, OBS then Chromium,
   Chromium then OBS. Prefer four pairs for balanced order if time permits.
   Stop the previous capture, allow consistent cooldown, and use the existing
   receiver benchmark's 15 s warmup / 60 s measurement for each run. Keep each
   pair consecutive. Do not choose the best runs afterwards; record failures.
3. While measuring, sample sender/receiver resources and sender capture/encode
   stats as described in 0059. On Linux use the 0069 process sampler for
   additional process-level evidence: include the game, Electron, managed
   helper/external OBS and server as appropriate. Its process CPU (100% per
   core) is not the system-wide CPU percent expected by the 0059 manifest;
   keep those measurements separate. Device-wide GPU and VRAM are not per
   process. Do not substitute CPU, GPU memory or utilization metrics.
4. Check the visible receiver for quality defects such as motion smearing,
   washed-out colors and instability. Record the actual received resolutions,
   negotiated codec/FMTP, stalls, drops and actual rendered FPS. If codecs or
   profiles cannot be matched, document that limitation separately rather
   than pooling incomparable runs. Repeat with audio enabled and a repeatable
   game/replay under normal GPU load as separate conditions. Record game FPS
   and frame pacing against the game-only baseline in local notes.

### Actual visible display-to-display delay

Film the source and receiver displays together using a high-speed camera
(prefer 120/240 fps or faster if available). Both must show the exact same
fixture from the same run. Align the displays/timers at similar vertical
camera positions where possible to reduce rolling-shutter error. Do not use
an app screenshot or an OBS recording of the source as a substitute for
physical display evidence. Read both elapsed-time labels from the same
camera frame; subtract receiver timestamp from source timestamp, in ms.
Collect at least ten, preferably twenty, distinct sample instants spread
across each 60-second run; do not count repeated camera frames as independent
observations. The visible timer values reflect animation updates, so this
measures relative visible source-to-receiver lag, not input-to-photon latency.
Negative readings, unreadable/smeared digits, timer resets or mismatched
fixtures are invalid; investigate them and record the reason, never clamp
them to zero or remove inconvenient valid high-latency readings.

Record the method and an estimated conservative per-reading uncertainty in
ms. Include camera frame period, source/receiver display refresh granularity,
source timer update period and any known scanout/rolling-shutter error; e.g.
240 fps camera and 60 Hz displays already have roughly 4.2 + 16.7 + 16.7 ms
of frame-period granularity, before additional source/scanout uncertainty.
This is an estimate, not a calibrated guarantee. Keep the same method for
both engines and document the estimate. If the method or uncertainty cannot
be established, mark latency unavailable, not zero. Do not substitute RTT,
jitter-buffer time, codec processing time or their sum for visible latency.

## Assemble and compare

Export all receiver runs for the single condition from the voice channel
Benchmark. Assemble a private 0059 manifest with one entry per actual exported
run, using exact `startedAt` values and the actual engine (`chromium`,
`managed-obs` or `external-obs`). See the 0059 documentation and template.
Add `latencyUncertaintyMs` to each measured manifest run alongside its existing
`latencyMs` array and `latencyMethod` label, e.g. `50` if justified by your
measurement setup. Leave all unavailable metrics null or absent. Use the same
local source/condition/layout labels and do not enter credentials, addresses,
private window titles or personal content into the reports.

Copy `packages/scripts/streaming-quality/pairs.example.json` into the results
directory. Choose the exact OBS engine and replace the empty `startedAt`
values with the actual run IDs. Each exported run must appear exactly once.
For a failed attempt with no benchmark export, replace that side with e.g.
`{"failure": "portal cancelled"}`. Record failed attempts in the planned pair
rather than silently replacing them. Invalid measured windows remain in the
report but are excluded from paired deltas. If no run exported at all, record
all failures manually; the analyzer requires at least one benchmark run.
Use a separate report for every workload, target profile, codec/FMTP and OBS
engine. Export only the runs for that report from the local data.

```fish
node packages/scripts/streaming-quality/compare.mjs benchmark.json manifest.json pairs.json > comparison.json
```

`obsMinusChromium` gives the median of within-pair differences and their
min/max. `obsChangePercent` is relative to each Chromium run (undefined for
zero baselines). For FPS a positive difference indicates higher OBS FPS;
for CPU/latency/drops a negative difference indicates lower OBS usage/delay/
drops. Bitrate is neither inherently better when higher nor lower. Drop rates
are normalized per minute, with RTP and playback drops kept separate because
they can overlap. P99 callback gap and 1% low are withheld if callbacks were
missed. Latency median and p95 use measured samples only; the comparison also
labels differences within combined estimated uncertainty as unresolved.
Resource metrics use only adequately covered per-run windows. Every metric
reports its paired sample count, incomplete evidence and per-pair results.

`fullReviewEvidence` means the matching, balanced, at-least-three-pair trial
set has the expected measurement coverage and only target receiver
resolutions. It is not a performance pass, a claim of equal visual quality,
or proof of a statistically significant engine difference. Unsupported GPU
counters may prevent full evidence while still leaving useful FPS findings.
Inspect per-pair results and variation; keep failed attempts and note actual
quality differences. Record a conclusion only after reviewing the raw data.

## Acceptance and investigation

- Stable actual capture/encode/receive/render FPS near the supported target,
  consistent pacing, no unexplained stalls/drops, and visual inspection for
  artifacts; record the actual results rather than imposing a universal FPS
  or bitrate threshold on all hardware.
- If Chromium capture FPS drops while source FPS remains stable, investigate
  capture/compositor/portal overhead. If capture is healthy but encoding FPS
  is low, inspect encoder and CPU/video-engine metrics. Healthy sending with
  poor reception suggests transport/SFU investigation; good reception with
  poor rendering suggests receiver decode/composition. These are hypotheses,
  not automatic root-cause assignments. Confirm with one controlled change.
- Review source, received quality, game-only vs streaming game performance,
  resource use, and latency together. Preserve working Chromium fallback and
  Sharkord compatibility even if managed OBS is faster on one setup.
- Repeat on the platform and interoperability matrix (0072–0074); retain
  sanitized evidence and explicitly record missing hardware and untested paths.

Validation here: synthetic paired-report tests and local fixture smoke test
only. No actual Vibekord streaming session, physical display measurement,
full workspace build or GPU benchmark was performed in the patch environment.
