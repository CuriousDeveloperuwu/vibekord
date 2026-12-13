# 0088 regression evidence and 0089 candidate review

Run on 2026-12-13 on CachyOS Linux x64, kernel 7.3.8, Bun 1.4.5,
using disposable data and headless Chromium 158. No application window was
opened. The source base was `0689de00678f36070afcc903ed3654c2659d7b90`.
The first private snapshot `aeb618bd256cc53bd8b103af3299f3099a3f1237`
includes the integrated 0080–0087 worktree and was used for the full browser
matrix. Snapshot `a46e2b03c47082b078b3e8e4d2ad8fa789256dce` includes the
reconnect correction and emits the final local candidate manifests. A reviewed
branch commit and release tag have yet to be established.

## 0088 automated and runtime evidence

| Scope | Command or fixture | Result |
| --- | --- | --- |
| Identity, authorization, files, plugins, voice and shared contracts | `bun run test` | Pass. 264 shared, 349 client, 251 desktop, and 2,056 server tests. |
| Seeded Chromium E2E | In `packages/e2e`, `bun run seed:e2e` and `CI=1 VIBEKORD_AUDIO_E2E=1 bunx --no-install playwright test --retries=0 --workers=1 --reporter=line`. Loopback server and WebRTC address, port 40200, updates disabled. | 58 passed, including decoded mono/stereo, mute/deafen, and receiver-side PTT. Two configured skips (mock exploration and animated banner). |
| Dependency lockfile | `bun install --frozen-lockfile --ignore-scripts` in a fresh disposable checkout | Pass. 933 packages installed. |
| Format, lint, types and migrations | `bun run format:check`, `bun run lint`, `bun run check-types`, and `bun run db:check` in the server workspace | Pass. Formatting initially failed in ten files; Prettier corrected the reported files. |
| Project inventory and upstream procedures | 0076 baseline and 0077 feature audit on the private clean snapshot | Pass for structural scope. All 151 Sharkord procedure names and the two expected Vibekord additions. Procedure signatures, all SDK paths and desktop bridge behavior still require acceptance. |
| Audit scripts and native helpers | CI Python and Node audit suites; Linux CMake Release build and CTest | Pass. 95 Python cases, ten Node test files, seven native CTests. |
| UI copy and translations | 0085 copy contract and `bun run synci18n` | The targeted nine-locale contract passed. The wider report still flags missing Turkish strings; full accessibility and native-speaker review remain open. |
| Distribution inventory | `audit-distribution.py --require-client-build` against the fresh snapshot | Client structural scan passed. Provenance, notices and redistribution sign-off remain open. |
| Synthetic metrics aggregation | Same fixture on the base and candidate with `bun apps/server/scripts/benchmark-metrics-samples.ts` | Median 2.138 ms before and 0.683 ms after, 17,280 samples downsampled to 300 points. Both runs produced checksum 114750. |
| Real platform and performance acceptance | Physical devices, portal/desktop bridge, installation, 60-minute call, and hardware comparison | Open. Synthetic tests and the local aggregation benchmark cover only their listed scenarios. |

The browser-matrix and soak harnesses now click the channel even when the
sortable wrapper advertises disabled dragging for a non-admin peer, then
require an actual connected voice state. They use the actual browser share
path and start the receiver stream when the watch button is present. The
first corrected mixed Chromium case passed all eight stages, including
synthetic display denial, independent decoded stereo channels, 29 displayed
video frames and voice after teardown. The separate mixed-room Chromium smoke
also passed on both server products and in both directions. The existing
`Consumer not found` warning was reproduced when a stream stopped; teardown
completed in each smoke case. A separate Firefox-to-Chromium probe on
the Sharkord-only baseline logged in and joined voice but decoded silence
(0 of 10 samples passed). This reproduces the Firefox failure without a
Vibekord peer; the source of the failure still needs isolation.

### Full Chromium/Firefox matrix

All 32 cases ran against separate loopback origins with the cached Sharkord
reference `fb4ad67b01ea4f5830f5803a6d9f0579cdd62f57` and the Vibekord
verification snapshot. Chromium was 158.0.8127.18 and Firefox was 159.0.

| Outcome | Cases |
| --- | ---: |
| Chromium to Chromium, all stages passed | 7 |
| Firefox sender, login failed in the full matrix | 16 |
| Chromium sender to Firefox receiver, mono stage failed | 8 |
| Vibekord Chromium to Vibekord Chromium on Vibekord, stereo stage failed | 1 |

The full matrix is a failed acceptance gate. On the final build, the
Chromium-only stereo case passed after the test driver began waiting for an
unmuted, playing receiver track before measuring. The earlier attempts had
sampled silence, and the cached pre-0080 run passed this case. Both
Chromium/Firefox directions on the final build still failed at the mono stage
after login and join. The raw first full matrix summary is
`/tmp/tmp.8Zm6Vl0rjl/full.json`. Changes to the receiver wait and final
cleanup selectors are confined to the audit harness.

### Reconnect and continuity

The short stability run completed its initial media samples but failed the
first reconnect with an absent extension. Signaling established a new socket,
voice returned, and the old receiver stream stopped. The sender still offered
“Stop screen share” although its producer had already been torn down. Voice
initialization now clears the retired webcam and share flags after cleanup,
while retaining the microphone and speaker mute settings. The soak harness
explicitly selects the voice view on reconnect.

The superseded snapshot's 60-minute run was stopped after 13 successful
interval samples. The last sample was at 788 seconds with zero continuity
failures. The final build completed ten reconnect cycles across all four
offer modes and recovered voice and sharing each time after a 68-second
continuous phase. Its teardown driver matched an ambiguous Disconnect label.
After selecting the voice control explicitly, a separate short run passed
all four offer modes and verified receiver teardown and cleanup. The corrected
build still requires a full 60-minute run for stability acceptance.

## 0089 local candidate artifacts

- The official server build succeeded for Linux x64, Linux arm64, Windows
  x64 and macOS arm64 at version 0.0.33. The verifier matched all four sizes,
  hashes and target identities against `release.json`. The built Linux x64
  executable returned HTTP 200 on `/healthz` with disposable storage.
- The Chromium-only desktop AppImage 0.1.0 built on Linux x64 with the cached
  Electron 44.10.2 distribution. Both unpacked and extracted layout checks
  passed, including the architecture-matching venmic addon and absence of an
  OBS runtime. The manifest verifier initially rejected the actual
  `linux-x86_64.AppImage` suffix. Its expected name and test now match the
  artifact produced by electron-builder. The extracted artifact includes
  Electron and Chromium license files. AppImage SHA-256
  `ea218bf65e8585eec612445e4a15a5e8174d0d63545c321c2336df5701fedf25`.
- The local artifact and manifest directories are
  `/tmp/vk-0088-fixed.33KN4U/apps/server/build/out` and
  `/tmp/vk-0089-final-linux.tctCG9`. These paths are temporary. Hash checks cover
  artifact integrity. Signing, notarization, installation and updater
  authenticity are separate gates.

**Decision: distribution blocked.** The 0087 queue still includes unresolved
outbound address binding for the media proxy, license and notice review,
complete mixed-browser/desktop interoperability, physical capture tests,
platform installation and release-channel verification. Hosted candidate jobs
and Windows/macOS desktop packages have no acceptance evidence from this run.
The candidate artifacts are local and the update gates remain disabled.

## Retest after the performance and branding changes

Headless Linux x64 retest on local snapshot
`5f326efea2461050c1b279a718be1f9da95c3ea4`. No application windows were opened.

| Check | Result |
| --- | --- |
| Workspace gates | 2,920 Bun tests passed. Format, types, lint, migration consistency, 95 Python audit tests, ten Node audit suites and seven native CTests passed. The native build warns that libobs deprecated `obs_add_data_path`. |
| Chromium Playwright | 58 passed, including decoded audio and PTT. Two configured skips. |
| Chromium mixed rooms | One mixed case passed on each server product, including decoded mono/stereo, synthetic display denial, video and teardown. |
| Chromium/Firefox mixed rooms | Both tested directions failed at the mono stage after login and voice join. In the diagnostic repeats, the Chromium peer connections were connected, but all Firefox ICE connections were already closed at the timeout. The reason for the closure remains unresolved. |
| Reconnect and capture cleanup | One-minute synthetic run and four reconnect modes passed with voice/share recovery and teardown. The 60-minute and hardware runs remain open. |
| Speaking indicator | In a real local call with a simulated visibility change, the visualization's AudioContext closed, reads stayed at 31 while hidden, then resumed at 33 after showing the page. |
| Artifacts | All four server binaries and the Chromium-only Linux x64 AppImage built and passed manifest checks. The AppImage also passed unpacked and extracted layout checks. Windows/macOS desktop installation remains untested. |
| Localizations | The nine-locale copy contract passed. The full translation scan reported 47 missing Turkish settings strings. |

The structural inventory found all 151 upstream procedure names and both
expected extensions. The test run did not resolve the media-proxy address
binding or distribution-signoff items. Logs are available locally under
`/tmp/vk-retest-*.log`.
