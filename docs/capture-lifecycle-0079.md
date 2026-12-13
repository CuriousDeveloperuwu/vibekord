# 0079 — Consolidate local capture lifecycle management

Status: Prepared. Based on `1afae36aec70b865fc252e3f9a0bc0e77ac5ae79`
plus the prepared 0072–0078 metadata changes. No change to signaling,
permissions, codec negotiation, data formats, device defaults, DSP engine
selection, DSP filter order, or managed OBS process ownership.

## Findings and changes

The live microphone path in `voice-provider/index.tsx` and processed microphone
preview in `use-microphone-test.ts` independently constructed the same mono
capture constraints. Both had their own raw/processed-track, AudioContext and
worklet cleanup. The call tracked the same DSP contexts separately from its
chain, and its intermediate gate output was not uniformly released on setup
failure. The preview only adopted most resources at the end of startup, so a
stop during worklet initialization could leave the raw capture alive until the
pending operation completed. Its stale continuation could attach old playback
after `AudioContext.resume()` before checking its request ID again.

- Use `getMicrophoneCaptureConstraints()` for the call, processed preview and
  preview permission probe. Preserve exact selected device, unconstrained OS
  default, requested browser AGC/AEC, browser NS only in Standard mode, mono
  and ideal 48 kHz. The raw desktop calibration/test remains intentionally
  separate: it does not claim to run the client DSP chain.
- `releaseCaptureResources()` stops caller-owned raw and processed tracks
  synchronously, deduplicates object references, detaches only the exact owned
  preview stream, clears worklet message handlers and disconnects nodes, and
  closes non-closed contexts with rejection handling. One failed release does
  not prevent unrelated releases. It neither requests access nor performs
  network operations. Callers retire their local refs before cleanup.
- The call releases its DSP output even when a separate noise-gate output was
  adopted; failed and stale gate starts release unadopted local resources in
  `finally`. A stale gate initialization failure cannot mark the shared gate
  unavailable. Existing optional gate bypass on current initialization failure
  remains unchanged; do not confuse the gate with the NS engine fail-closed
  policy in `deepfilternet-worklet.ts`.
- The preview owns pending resources before its first await. Stop/restart or
  unmount releases already acquired resources; a later completion releases
  only its own remaining objects. Recheck generation after worklet/resume
  awaits, before attaching playback, and before publishing the gate. Late
  meter callbacks are ignored, and latest gate controls are applied at adoption.
- Browser screen-capture cancellation and stale picker results reuse the same
  resource cleanup. Retire the captured stream and recovery references before
  cancelling recovery. Preserve League opt-in, source verification, native
  audio leases, and the separate server producer teardown paths.

No new runtime dependency or lifecycle framework. Do not combine independent
voice/test/calibration owners into a single global graph or reset another
session's resources. The helper is deliberately object-scoped; it is not a
transport generation, cancellation token, or replacement for OS consent.

## Evidence available during preparation

Eight isolated tests exercise the actual shared functions: every suppression
mode, OS default and explicit capture constraints, raw/DSP/gate track cleanup,
object deduplication, ended/closed resources, exact preview playback ownership,
independent late resource cleanup, and continued release after synchronous
exceptions and asynchronous close rejection. Tests ran with Node's test runner
in an isolated TypeScript compilation (the `bun:test` import was replaced only
in the temporary test copy; the relevant enum/settings declarations were
copied from the pinned client). Strict TypeScript with DOM types and
`noUncheckedIndexedAccess` passed for these helpers and tests.

Original microphone-context blob verified against `3f6526ef9eee153c1d4d17d1b528cfcbeffb012e`.
The two larger component changes were generated from exact source anchors at the
pinned commit and checked against reconstructed contexts. This is not a full
checkout build or a mounted React/Electron test. The complete hook/voice
provider build, Bun suite, physical capture and resource measurements are open.

## Codex integration and acceptance

Apply after 0078. Read AGENTS.md and the 0076/0077 audit artifacts. If Codex has
modified either component in a concurrent audit, review each hunk against the
latest implementation rather than reverting the audit to make this patch fit.
Use a disposable checkout and test data only.

```fish
bun run --filter client test
bun run magic
bun run test
bun run --filter client build
```

Run the 0070 audio E2E and 0074/0075 interoperability/stability suites with
fresh disposable data. Verify their actual presence before execution, since
some prepared patches were not visible at the pinned remote commit. Use the
0069 resource audit to compare baseline and new revision on identical hardware.

Acceptance scenarios:

1. Start/stop processed preview repeatedly; stop while permission dialog,
   suppression initialization, meter or gate load, resume, output routing or
   playback is pending. Restart with another permitted input and playback sink
   while an older operation is resolving. Check the original track ended, the
   new preview still plays and only its meter updates; no dangling context.
2. Unmount settings during pending and active preview; simulate denied/missing
   input, worklet initialization error and rejected AudioContext close. Check
   every independently owned resource is retired and no late stale error
   overwrites the active preview state. Verify A/B monitor never transmits.
3. Call with preview opened independently. Change mic, DSP mode, AEC/AGC, gate
   settings and PTT/mute; leave during pending capture. Verify no unfiltered
   output when NS is requested, correct effective status and no old live mic.
   Rejoin the same channel, disconnect/reconnect, and check track/producer
   identity and remote mute semantics. Compare actual 48 kHz and processed
   receiver signal against 0070. Physical-device changes remain required.
4. Start/stop screen capture; cancel the picker, change voice session while
   capture constraints resolve, revoke OS sharing, and test League follow
   cancellation. Verify retired tracks end and an active replacement remains
   unaffected. Check audio leases and native OBS stop separately, with actual
   PipeWire/portal or Windows consent as appropriate. Do not infer native
   process teardown from the browser track helper.
5. Record hardware, driver, browser, OS, revision and commands/results. Compare
   idle/active/cooldown CPU/RSS/PSS, live AudioContexts, native helper processes
   and media tracks across repeated cycles and the 0075 long-duration run.

## Remaining lifecycle work

This is a focused consolidation, not a claim that every lifecycle race is
solved. Review session initialization/reconnect cancellation, old producer
close notifications keyed by kind, device-change producer replacement, native
helper/WHIP and desktop audio lease ownership under 0080/0081/0084 and verify
with 0075/0088. Do not merge signaling lifecycles or alter the protocol without
preserving upstream behavior and proving the need. Keep the 0077 inventory and
roadmap evidence current and record all blocked gates.
