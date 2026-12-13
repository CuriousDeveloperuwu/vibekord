# 0083 — Performance and resource management

Status: prepared, focused implementation and repeatable measurements, not a
completed project-wide performance or release sign-off. Source inspected at
`0689de00678f36070afcc903ed3654c2659d7b90` (`vibekord-dev`, 0072–0079 integrated).
Apply after locally prepared 0080–0082. The production files changed here are
independent of those patches; the roadmap hunk assumes their documentation.

## Findings and changes

1. `use-transport-stats.ts` already polls only while subscribed, once per
   second by default. But the timer invokes an asynchronous collection without
   waiting for it. A slow sender/receiver `getStats()` can therefore accumulate
   overlapping requests and publish old counters after the session is retired.
   Admit only one collection at a time for the current polling lifetime. Skip
   busy ticks (do not enqueue catch-up work); release the ticket in `finally`.
   Invalidate outstanding tickets when polling stops, a transport session
   starts/stops, the screen producer changes, stats reset or the hook unmounts.
   Check after each asynchronous report and before publication, including error
   paths. A retired promise cannot clear the active ticket or reset a replacement
   transport ref. The browser does not support cancelling an outstanding
   `getStats()`: one already-started request may finish after retirement, and a
   new lifetime can start without waiting for it. The gate does not impose a
   timeout on a hung request within an unchanged lifetime. Keep poll intervals,
   subscriber behavior, current error handling and statistics definitions.
   Adaptive capture, receiver FPS sampling and the explicit benchmark paths
   are separate and are not throttled by this gate.
2. Server `metrics-samples.ts` allocated a mapped and filtered array for each
   aggregate field and spread the maximum lag into a function call. Replace
   those intermediates with accumulation loops. Keep sum order, null and zero
   semantics, the last timestamp/total memory, bucket boundaries, point cap,
   sample retention and maximum (not average) event-loop lag. On the full
   17,280-sample in-memory window, 298 buckets at 58 samples per bucket require
   13 aggregate fields: the old code creates 7,748 temporary map/filter arrays
   per downsample call, the new loops create none of those arrays. Bucket slices
   and output objects remain. This is a source-level allocation count, not a
   measurement of actual heap bytes or GC pauses.
3. Add a read-only comparison tool for the existing 0069 resource reports.
   Match ordered phase labels, group labels and settled window lengths. Compute
   signed absolute and relative deltas only when the metric has a complete
   valid window and (for process metrics) both roots are alive. Missing GPU,
   PSS, churn-excluded CPU samples and short windows are not zero. A zero
   baseline has no relative percentage. Device GPU usage remains device-wide.
   Matching labels are not proof that the hardware or workload is identical.

No dependency upgrade, protocol change, default bitrate/codec/DSP change,
permission relaxation, data migration, runtime packaging or unrelated rewrite.
Do not treat any improvement in diagnostic code as a measured FPS gain.

## Evidence available during preparation

The server original source and shared metric constants were reconstructed in
full and matched their pinned Git blob IDs (`b0dec83dbc653949206dcafd446a78606db00e11`,
`fedaa0a07dc5331acee81e5cabdd0c5e5ee6aff1`). All 16 client hook diff contexts
were matched against the pinned source. A complete checkout and Bun were not
available (GitHub DNS failure in the execution environment). The hook itself
was not mounted in a React/browser integration test. The nine new TypeScript
unit tests passed after strict TypeScript 5.8.3 compilation (including
`noUncheckedIndexedAccess`) in an isolated copy using the exact shared constants
and Node's test runner in place of `bun:test`. Seven Python comparison tests
passed. Full original/new aggregates were equal for seven bucket limits on
17,280 deterministic input samples, including the 300-point case.

The included server microbenchmark was compiled/run against both versions in
Node 22.16.0, using the same input, warm-up, nine rounds of 25 calls and the
median of per-round mean durations. Two separate process pairs:

| Run | Baseline median | Candidate median | Reduction |
| --- | ---: | ---: | ---: |
| 1 | 8.466 ms | 3.490 ms | 58.8% |
| 2 | 8.389 ms | 3.670 ms | 56.3% |

Both pairs returned the same benchmark checksum (114750); full equality was
checked separately as above. Timing is local, synthetic, on the V8 runtime,
not a Bun or production-server latency result. The async gate's deterministic
burst test starts one collection for 100 ticks while a mock request remains
pending; this is a request-count result, not a 99% CPU or battery improvement.

## Reproduce locally

Run in clean disposable checkouts of the baseline and the candidate, with
identical dependency versions and environment. Do not copy production data or
credentials. Copy `apps/server/scripts/benchmark-metrics-samples.ts` from the
candidate into the baseline checkout at the same path for the comparison;
that standalone script opens no server, DB or media devices. Record actual
revision, runtime versions and all results; repeat with the order reversed.

```fish
bun apps/server/scripts/benchmark-metrics-samples.ts
python packages/scripts/src/compare-resource-audits-test.py
bun run --filter client test
bun run --filter @sharkord/server test
bun run format:check
bun run check-types
bun run lint
```

Run the full baseline/build/E2E gates documented in 0076 and 0079; the above
commands alone are not integration acceptance. Use the existing 0059/0067
streaming, 0068 DSP, 0069 resources, 0070 audio E2E and 0075 stability procedures
for actual workload evidence. Collect 0069 JSONL samples and summaries in
separate external directories for the same phases on both revisions. Use the
same logical group labels, sampling interval, settled tail, PSS option, GPU
backend, device/driver and phase durations. Stop if a root unexpectedly exits.
The comparison takes the summary JSON (not raw JSONL):

```fish
python packages/scripts/src/resource-audit.py report $baseline_dir/samples.jsonl > $baseline_dir/summary.json
python packages/scripts/src/resource-audit.py report $candidate_dir/samples.jsonl > $candidate_dir/summary.json
python packages/scripts/src/compare-resource-audits.py $baseline_dir/summary.json $candidate_dir/summary.json > $candidate_dir/comparison.json
```

Use a new candidate output directory; do not overwrite existing evidence.
The comparison does not certify matching hardware, equivalent capture quality,
CPU/GPU attribution, or absence of leaks. Keep raw samples and inspect the
0069 per-run cooldown deltas/peaks as well as the cross-revision settled values.

## Project-wide workload matrix still required

| Area | Workload | Evidence |
| --- | --- | --- |
| Client voice/DSP | Idle, mic only, each suppression engine, mute/PTT, device changes, reconnect | CPU/RSS/PSS, live tracks and contexts, 0070 decoded audio, DSP overload/fallback |
| Client streaming | Chromium and managed OBS, 1080p60 plus supported high-resolution profiles, one and several receivers | 0059/0067 FPS, frame stalls, bitrate, GPU engine/vendor telemetry, quality/loss, no leaks |
| Diagnostic UI | Stats popover closed/open, delayed or failing stats requests, repeated open/close, leave/rejoin during requests, producer replacement | No overlapping current-lifetime polls, no stale state or ref updates, unchanged stats units, recovery and no idle polling |
| Server | Same mixed-room sizes, producer/consumer topology, chat and file workload, metrics chart ranges | CPU, RSS/PSS, worker memory, event-loop lag, p50/p95 response time, bytes/packets, aggregation equivalence |
| Desktop/native helper | Background/foreground servers, repeated capture and stop, Wayland/X11 and Windows consent, helper exit | Process counts, retained RSS/PSS, GPU/VRAM, helper leases, native teardown |
| Sustained/cleanup | 30–60 minute calls, repeated active/cooldown cycles, reconnects and capture source switches | 0075 traces, 0069 matched phase comparisons, no unexpected root exits or monotonic retained-resource growth |

Preserve baseline Sharkord interop, capture consent, voice quality and failure
behavior; a lower CPU measurement is unacceptable if streams freeze or audio
quality regresses. Investigate sustained cooldown trends before asserting a leak.
No physical device, real SFU/browser/desktop measurement, full Bun build/test
result, GPU reduction, release readiness or project-wide optimization is
claimed. Record these remaining gates before closing 0083/0088.

## Follow-up after 0088–0089

The connection screen defers the server view and user/server settings until
first use. In three alternating headless Chromium runs per build with the same
synthetic server-info response and a fresh browser context, the login view
requested 3,022,954 bytes of JavaScript before and 2,256,372 after (25.4% less,
uncompressed). Median live JS heap after explicit collection was 8,685,580
bytes before and 7,648,244 after (11.9% less). This measures the login view,
with settings closed, rather than total browser or desktop RSS. A headless
production smoke test verified the default Vibekord logo, login, and lazy
loading of both settings screens against the previously built local server.

Voice speaking indicators use one 20 Hz timer while observed. Hidden documents,
deafened listeners and muted local microphones release their visual-analysis
subscriptions. The last subscription closes the dedicated analysis context.
The capture and playback graphs are independent of this indicator.

The metrics sampler reads aggregate busy/idle deltas from OS CPU clocks, the
process RSS accessor and the online-user map size. On Linux x64 with 16 logical
cores and Bun 1.4.5, the old system load read took 3.45 ms median in a small
benchmark that spaced readings 220 ms apart to avoid library caching. Averaging
100 aggregate clock reads per round gave 0.294 ms per read at the median. This
is sampler wall time, not total server CPU usage. The new busy percentage
uses the portable OS counters and excludes the extra Linux steal/guest
adjustments of the old library.

The new Vibekord artwork keeps the existing public icon paths and consumes
126,155 bytes across the web and desktop defaults, down from 990,680 bytes.
That is an 87% reduction in encoded assets. Deployment identifiers and saved
server identities retain their existing formats. Overall CPU/RSS during calls,
long-running media load and desktop packaging across platforms remain open.
