# Vibekord RC2 audit

The three audit inputs were prepared on 14 December 2026 against Vibekord
`db620d00c4eb086a4f7c79664d57a46481b4d2be`, using the repository's
`development` branch as the Sharkord reference. They report source inspection.
Physical devices, production traffic, GPU profiles and full security acceptance
are still open.

## Integration candidates

The candidate list covers push-to-mute (#888), master voice volume (#961),
clickable category headings (#1073), collapsed-category activity (#1065),
dynamic tray icons (#988), custom notification sounds (#1048), live device
switching (#530), native Windows audio ducking (#953), extra and macro keys
(#1049), and themes (#972). Candidate integrations are deferred for RC2.
Preserve existing behavior, mixed Sharkord peers, the baseline protocol, and
existing local settings and media consent. Each future integration needs its
own platform acceptance and regression evidence.

The source review also deferred soundboards, shared user status, voice
messages, stickers, view-once media, automatic stream resumption and
channel-scoped member lists because they may require server behavior or
additional permission and consent work. Additional speaker indicators and
other community requests are outside this scope.

## Performance

| ID | Finding and disposition |
| --- | --- |
| PERF-01 | Microphone DSP and gate can cross two AudioContexts and an intermediate track. Profile and validate a shared graph at 48 kHz with live switching, DSP modes, device changes and recovery before reorganizing the audio chain. Open. |
| PERF-02 | Boost graphs previously lasted until stream disposal. The individual graph and its output track now release after 350 ms at or below 100%, with native playback restored first. The last graph also releases the shared context. Verify physical audio transitions and A/B CPU with several streams. |
| PERF-03 | Hidden Electron server views retain renderer state. Profile CPU and PSS/RSS with one, three and five views before changing retention. The current views preserve drafts, notifications, voice and capture. Open. |
| PERF-04 | Volume writes now coalesce for 250 ms, skip duplicate values and flush on page hide or provider unmount. Consumers now subscribe by stream key through an external store. Unit tests cover isolated updates, mute restoration, duplicate writes and default changes. Profiling on a real desktop remains open. |
| PERF-05 | Compare the actual encoder, decoder, GPU engines, frame copies and latency for Chromium and OBS under identical settings. No redundant GPU copy has been demonstrated. Open. |
| PERF-06 | The composer previously traversed all loaded message groups on each render. It now reuses the group elements while their inputs stay stable. Long-chat DOM, scrolling, accessibility and virtualization remain open. |
| PERF-07 | Video overlays now stop their sampling timer in hidden documents and resume when the document becomes visible or the sampled element enters browser PiP. Transport and adaptive sender stats still need profiling before reports can be consolidated. |
| PERF-08 | Server metrics collect stats from all voice runtimes. The scheduler already waits for the previous sample. Worker IPC costs and larger-room performance remain open. |
| PERF-09 | Voice routers are initialized for unused channels. Measure startup and idle memory before considering lazy routers. First-join latency, concurrent joins, channel removal and plugin behavior need acceptance. Open. |
| PERF-10 | Consumer pausing and shared speaker sampling already exist. Investigate observer and analyser overhead in larger rooms before changing either. Open. |
| PERF-11 | The microphone gain worklet skips peak and gain interpolation work while disabled, keeps the level estimate warm for live enable and retains clipping detection. Voice effects skip identical AudioParam targets. The processor comparison matched 128,000 samples and all clipping events across on/off transitions. Hardware CPU and live-EQ acceptance remain open. |

Use the [resource audit harness](resource-audit-0069.md) for alternating
baseline and candidate runs with matching devices and quality settings.
Include voice and DSP modes, chat, PiP, game capture, mixed peers and a
60-minute run with reconnect and capture start/stop cycles. Record medians
and p95, PSS/RSS, CPU/GPU, audio dropouts and frame timing. No resource
savings are claimed from the source changes alone.

Prior headless measurements were 3.023 MB to 2.256 MB of login JavaScript,
8.686 MB to 7.648 MB of live JavaScript heap, and 3.45 ms to 0.294 ms per CPU
sampler read. The earlier aggregation benchmark was 2.138 ms to 0.683 ms
with an identical checksum. These results belong to the earlier
[performance review](performance-0083.md) and
[regression review](regression-release-0088-0089.md).

## Security

| ID | Finding and disposition |
| --- | --- |
| SEC-01 | WHIP POST now has an absolute eight-second offer deadline alongside its existing size limit. Timeout destroys the request and existing disconnect or error cleanup ends the claimed session. Oversized offers close the connection. Real native negotiation and cleanup acceptance remain open. |
| SEC-02 | Main-frame, origin, sender, session and server permissions remain in place. Existing relay and start-ownership tests cover part of the lifecycle. Real Electron navigation, kick/ban, permission loss and native cleanup integration are open. |
| SEC-03 | A Bun advisory scan identified direct and transitive issues. The direct server WebSocket package was upgraded from 8.22.2 to 8.23.0. The repeat scan no longer lists it. Range-compatible updates to cross-spawn 7.1.1 and esbuild 0.28.1 resolved four more advisories. The latest scan lists 52 advisories across 12 package names, including the separately pinned older esbuild. The remaining closure includes packaging/dependency chains, native assets, Bun/Electron/mediasoup and an artifact SBOM. |
| SEC-04 | The local Docker daemon is available. The entrypoint already drops privileges and supports PUID/PGID. A fresh candidate image scan and deployment/rollback validation of capabilities, storage ownership, TLS, health and WebRTC ports remain open. |
| SEC-05 | HTTP uploads reserve their declared bytes before opening a file. In-flight and staged bytes share the configured server budget and the effective role-aware user budget. Success transfers accounting to the staged file until save, deletion or expiry. Cleanup releases reservations after a failed writer closes. Staged quota accounting follows file-size changes made by save hooks and image optimization, including when a later validation rejects the save. Final storage quota and overflow policies still apply at save time. Physical disk headroom and cross-filesystem deployments remain open. |
| SEC-06 | The configured media-proxy deadline now stays active throughout upstream streaming, including client disconnect cancellation. Range, MIME, caching and size validation are retained. The handler stops waiting for DNS on timeout or disconnect. A server-wide admission limit of 64 concurrent upstream operations covers DNS, connection, and body streaming. A full proxy returns 503 with Retry-After. Completion, error and cancellation release the slot. An OS lookup that has already started can still finish in the background. Production capacity validation remains open. |
| SEC-07 | Media permission checks require a main frame. Same-origin stored consent stays associated with the configured server. A redirected origin needs separate consent scoped to the current view, and asynchronous approval revalidates the requesting frame and origin. Real redirected Electron sessions need acceptance. |
| SEC-08 | CSP remains report-only. An enforced policy requires integration tests for Worklets, WASM, media, WebSockets and plugins. Open. |
| SEC-09 | Shared signing material still needs a purpose-specific key migration and rotation plan that preserves existing sessions and links. Open. |
| SEC-10 | Plugin installation remains an administrator code-trust decision. Existing archive checks and marketplace checksums are partial controls. Provenance, archive/resource handling and runtime capability boundaries remain open. |

The initial npm scan reported advisories for `cross-spawn`, `css-what`,
`esbuild`, `form-data`, `glob`, `minimatch`, `picomatch`, `qs`,
`request`, `tar`, `tough-cookie`, `uuid`, `ws` and `xml2js`.
`bun why` located `ws` directly in the server, `tar` under packaging and
mediasoup, and the old `form-data` under a native build dependency reached
through optional `usocket`. This distinguishes dependency paths without
establishing their exploitability or safety. Distribution and licensing are
tracked separately.

## Release packaging

Future server build outputs and candidate manifests use `vibekord-*`
filenames. The Docker build consumes these files while retaining the existing
container entrypoint and storage conventions. The candidate verifier rejects
stale `sharkord-*` executables. [RC2](https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.34-rc.2) is an experimental prerelease. Firefox mono interoperability and unresolved acceptance evidence remain tracked below.

The web and desktop server badges use the Starburst application artwork when
the Vibekord handshake is present. The badge continues to indicate product
compatibility through the existing handshake.

## Validation on 14 December 2026

The root suite passed 2,939 tests, including 2,069 server, 351 web client,
255 desktop and 264 shared tests. The initial test run discovered archived
source copies under `apps/server/build/temp`. The server test script now
scopes discovery to `apps/server/src`. A focused rerun passed all 41 upload
tests after the final cleanup change. The release artifact verifier passed
13 tests. Workspace type checks and lint passed. Both client builds contain
the new server badge. The repeat advisory scan confirmed the WebSocket fix.
GUI and physical hardware acceptance remain open.


Subsequent quota and DSP changes passed 100 focused server tests and all 351
web-client tests. Tests cover concurrent reservations, a rejected upload before
staging, release idempotence and final quota rechecks after policy changes. The
DSP comparison ran synthetic 48 kHz blocks against the baseline. Physical disk
headroom, long-running transfer behavior and real-device DSP profiles remain
open.

### RC2 automated verification rerun

On 14 December 2026, the current worktree passed 2,941 workspace tests
(2,071 server, 351 web client, 255 desktop and 264 shared), 95 Python audit
tests, 10 Node audit tests and seven native Linux capture tests. The native
managed-input test needed Unix socketpair access in the runner. Format, lint,
types, database migration consistency and the targeted nine-locale checks
passed.

Headless Chromium passed 57 default browser tests. The two opt-in audio cases
then passed separately, covering mono/stereo, mute/deafen and receiver-side
push-to-talk. Two configured skips remained.

An isolated copy of the current worktree built the web client, desktop client
and all four server targets. Candidate artifact verification accepted only
`vibekord-*` server binaries and matched their metadata and hashes. The Linux
x64 server passed a disposable loopback smoke test for health, server info,
the bundled web client and its Starburst icon. The Chromium-only Linux
AppImage passed unpacked and extracted layout checks and artifact identity
verification. The working tree includes changes beyond its Git base, so these
local artifacts are verification evidence for the worktree.

The distribution inventory reported no client structural issues. Its license
review is still open. The npm advisory scan reported 13 affected package
names. Windows and macOS installer acceptance, the full mixed-browser
Sharkord/Vibekord matrix, long-running stability and hardware measurements
remain open.

The Linux amd64 Docker smoke passed with the official Bun 1.4.4 binary from
the configured base image. The container returned HTTP 200 on `/healthz`
with networking disabled and disposable storage. The server ran as UID
1000 by default and respected PUID/PGID 12001/12002 on a second run. The build
compiled with the CachyOS system Bun required `libicui18n.so.78` at startup,
which the image does not include. Use the official build toolchain for
container artifacts. An OS package advisory scan, deployment networking and
rollback acceptance remain open.


The next dependency and proxy verification used a frozen install in an
isolated checkout. Both client builds passed. The full npm advisory scan fell
from 56 to 52 after compatible upgrades. The remaining packages need separate
dependency-path and platform review because Bun found no more fixes within the
declared version ranges. Twenty proxy tests passed, including cancellation
before and during DNS resolution.


The archived Sharkord RNNoise build instructions led to the exact upstream
npm input. Adapting `@jitsi/rnnoise-wasm@0.2.1` as documented and appending
the local worklet produced the shipped bundle, with SHA-256
`2304d59324d653ccc5bfbffad957582882f066eafe205783ecff51cb92622db2`.
The corresponding Jitsi and pinned Xiph license texts now ship with the
bundle. The wider distribution review, including transitive WASM and packaged runtime notices, remains open. The
DeepFilterNet model was also matched byte for byte to upstream v0.5.6 and the
WASM to WorkAdventure's pinned source tree. The wrapper and DeepFilterNet MIT
notices are included with the web client.

### RC2 compatibility and container checks

Four mixed Chromium cases passed all eight stages with official Sharkord
0.0.34 (revision `861725e8368a5a88f439d767d118985384dc44ec`) and the CI-built
Vibekord candidate (revision `e2ebbed32dc589b33d2883e295da94a9e93fe6cc`).
Both sender/receiver directions passed on each server. The Sharkord-only
Firefox-to-Chromium reference reached voice but failed decoded mono audio.
The initial Vibekord-to-Sharkord Chromium-to-Firefox result was marked
as login failure by the harness. Both accounts authenticated. Registering
the diagnostic probes before navigation let both peers join voice, after
which decoded mono still failed. The test harness now uses pre-navigation
probes and leaves the application CSP active. These six cases are a focused
subset of the full browser matrix.

Trivy 0.77.0 scanned the locally built Debian image before and after applying
available Debian updates in the Docker build. The update removed 90 reported
OS package findings with fixes, including 12 high-severity findings. The
repeat scan reported 46 high, 59 medium, 67 low and 16 unknown findings
without a fixed package version in that scan. The npm audit remains separate.
Inspection of the original Linux AppImage found obsolete build dependencies
inside app.asar. Desktop packaging now excludes cmake-js, node-gyp, request
and the root form-data copy. A fresh unpacked Linux package confirmed their
absence, retained the required venmic native addon and the newer nested
form-data copy, and loaded dbus-next and electron-updater under Node from
the extracted package. The lockfile advisory inventory remains separate.
The Linux Wayland portal, usocket behavior, and equivalent Windows and
macOS artifacts still need their platform checks.

Trivy also emitted a local CycloneDX 1.7 OS inventory with 81 components for
the updated image. This inventory covers the image OS packages. A candidate
distribution still needs an inventory for all bundled native and WASM
components and their notices.


The headless Chromium stability run completed 60 minutes and ten reconnects
against the Linux CI candidate at `e2ebbed32dc589b33d2883e295da94a9e93fe6cc`.
All 60 samples passed, all four offer modes were covered, and teardown passed.
This covers synthetic media through the SFU. Physical device and portal
acceptance, and a final-revision run, remain open.

The key-specific volume subscriptions passed all 353 client tests, lint,
type checking, and both headless SFU audio cases. The desktop packaging run
for revision `637c0503` succeeded on Linux, Windows and macOS. All nine
downloaded macOS files matched the size and SHA-256 values in their CI
manifest. This verifies build artifacts. Real desktop installation and
runtime acceptance remain open.


RC2 was published at `55937174e2ddc6092a47eed0ac1b70154f176fe2`.
The release binary passed the Linux loopback smoke test, including the bundled
web client and DSP notices, and all four mixed Chromium cases on both server
products. Linux and Windows desktop packages came from the release revision.
The macOS packages use the verified `637c0503` build because the new macOS
runner was queued. Desktop build inputs are identical between the revisions.
All 17 uploaded assets matched their local SHA-256 values.
