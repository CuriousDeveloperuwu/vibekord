# Vibekord Roadmap

Living development plan for the Sharkord-based Vibekord fork. The objective is
reliable, high-quality local voice processing, efficient game streaming, and a
maintainable self-hosted communication platform. Windows and Linux AppImage
(X11 and Wayland) are the primary desktop validation targets; browser clients,
including Firefox, must retain their supported functionality. Bidirectional
Sharkord interoperability is a project-wide release requirement, not an optional
feature to revisit only during the final cleanup.

## Status and workflow

- **Prepared**: patch exists; application or runtime validation is not confirmed.
- **Reported**: a local result was reported; record the exact revision and test
  evidence before treating it as a release guarantee.
- **Planned**: no completed implementation is claimed.
- **Verified**: acceptance tests recorded against the relevant revision.

The active fork development branch is `vibekord-dev`. Audio patches 0045–0047b
were supplied separately for the local working tree; verify their presence and
test status before treating them as implemented. The inherited `development`
branch is not the authoritative fork baseline.
Apply and validate in order; patch identifiers are roadmap identifiers, not
SQLite migration numbers or release versions. Keep this file and the README
updated when scope or verification changes. Preserve the upstream-compatible
protocol baseline at every patch; new features must not require both peers to
run Vibekord unless they are explicitly negotiated extensions.

## Cross-cutting requirement — Sharkord interoperability

| Client / server pairing | Required behavior |
| --- | --- |
| Sharkord client + Sharkord server | Unmodified upstream reference behavior |
| Sharkord client + Vibekord server | Upstream-compatible core functionality without any Vibekord handshake |
| Vibekord web client + Sharkord server | Upstream-compatible core; local DSP, EQ and other client-only features may remain available; no unsupported server calls |
| Vibekord web client + Vibekord server | Core plus mutually supported, negotiated extensions |

These are acceptance targets, not claims that current builds already pass. Pin
an upstream reference release/commit and document the tested version range;
retest against new supported Sharkord releases. Do not promise compatibility
with arbitrary future protocol changes. Test the web client and desktop shell
separately: the Electron shell loads the web client supplied by the connected
server, so a Vibekord desktop app connected to Sharkord normally runs Sharkord's
web UI. Installing the desktop app alone does not add Vibekord web DSP or EQ to
that upstream UI. Preserve upstream desktop-bridge compatibility; feature-detect
optional bridge methods rather than unnecessarily bumping its version.

### 0049c — interoperability policy (documentation)

Record this requirement in the README, roadmap and agent instructions. Do not
renumber existing audio, streaming, QA or cleanup milestones.

### 0049d — optional protocol/capability negotiation (prepared)

Patch 0049d extends the existing handshake response and successful join with an
optional protocol-v1 offer/acknowledgement (`native-whip-v1`, `single-encoding-v1`).
The blue badge beside the server name and at its desktop rail icon indicates
confirmed negotiation, not identity, safety or authorization. The rail state is
not persisted and clears on disconnect/navigation. Unnegotiated peers retain
baseline requests and may send up to three video encodings; negotiated
single-encoding peers remain single. Native WHIP creation requires explicit
negotiation; existing older fork clients need an update for this extension.
The existing upstream version check and all auth/permission checks remain.
Real upstream builds, version skew, native WHIP and simulcast interoperability
still require validation. The following acceptance requirements remain open.

Validate before 0050 so subsequent features can use the same compatibility
contract. First audit the upstream tRPC/API, WebSocket events, mediasoup/RTP
contracts, login/session flow, desktop bridge, and the fork's existing protocol
changes. Preserve upstream request/response shapes, authentication, permissions,
error semantics, and defaults for upstream clients. In particular, audit the
existing single-encoding restriction and support upstream clients that send
multiple simulcast encodings; do not make a legacy client depend on a new flag.

Use the additive, versioned fields in the existing handshake and join messages.
The implemented flow and ongoing requirements are:

1. Start in Sharkord-compatible baseline mode. Read the optional server offer
   in the existing `others.handshake` response. Send the intersection only as
   an optional `others.joinServer` field when that offer is recognized. Confirm
   the returned intersection only after the normal successful join; no separate
   discovery request, new mandatory field, header or login bypass.
2. Exchange supported protocol versions and independently versioned capabilities.
   Negotiate only the intersection of mutually supported versions and features;
   capability names are examples, not a finalized wire schema: `native-whip`,
   `extended-stream-control`, `stream-telemetry`. The server validates and stores
   agreed features per authenticated connection/session; no global mode switch.
3. Enable an extension only where the server, requesting client, relevant
   receiver and local platform support it. Use ordinary upstream-compatible
   media/metadata for mixed rooms; if an extension cannot be represented safely,
   disable it for that peer or fall back to the baseline transport. Local DSP,
   capture processing and HDR conversion need no server handshake when their
   resulting media uses the baseline contract. Native WHIP requires explicit
   server support. Desktop preferences remain governed by desktop IPC consent,
   not by the network handshake.
4. On absent offer/acknowledgement, malformed reply, unsupported protocol
   version or old peer, stay on the baseline and hide/disable only dependent
   features. Unknown feature names are ignored. Treat transient/authentication
   errors according to the existing
   connection flow; never bypass login or permissions. Do not retry endlessly.
   Invalidate cached negotiation on disconnect, server change and reconnect;
   renegotiate before dependent operations and safely stop incompatible ones.
5. Keep extension handlers additive and validate all inputs; negotiated support
   is not authorization, proof of identity, or a trust grant. A malicious or
   falsely identifying server/client must not gain microphone, capture, desktop
   IPC, token, or admin access. Never share credentials, hardware IDs, EQ
   profiles or other local settings as part of negotiation. Bound message size,
   feature count, timeouts and retry behavior. No external discovery service.

Expose the effective mode and supported/negotiated features in diagnostics,
without secrets. Distinguish an upstream/legacy peer from an unverified peer or
a negotiation error; a missing handshake is not proof of product identity.
Keep one core implementation with small extension adapters, not two divergent
copies of the entire application.

Acceptance: automated contract tests for all four pairings, unknown/missing/
malformed capability replies, timeouts, version skew, reconnects and mixed
rooms. Exercise authentication, chat, permissions, uploads, plugin SDK where
supported, voice, video, screen sharing (including audio and upstream simulcast),
codec negotiation and teardown. Test real pinned upstream and fork builds with
both desktop shells and browsers; mocks alone do not close this milestone.
Record any exceptions as release blockers or explicitly reviewed deferrals.

### 0049e — UI copy cleanup and product-writing rules (prepared)

Keep product copy concise and natural. Use short tooltips and labels; remove
unnecessary defensive explanations and implementation commentary. Move technical
caveats to documentation or diagnostics. Keep meaningful consent, permissions,
actual errors, accessibility and destructive-action warnings. Apply this rule to
all future features and the full 0085 Codex audit, including inherited UI and
all supported translations. The badge tooltip is simply “Vibekord Server”.

### 0049f — flat settings and unified stream quality (prepared)

Use visible, separate Voice & Audio, Camera and Streaming sections. Keep EQ,
compressor and limiter controls accessible without expanding nested panels.
Use the same resolution, integer FPS, codec and bitrate preferences for
Chromium and managed OBS. Retire the separate OBS quality preset UI; choose
capture engine and session-specific audio source in the share dialog. FPS
uses a slider and integer text entry; bitrate uses a slider and 0.1 Mbps
steps, accepts comma or period, and stores integer kbit/s. Apply server and
engine limits at share time without rewriting desktop defaults. Preserve
legacy capture bridge calls and the external OBS/WHIP workflow. Rebuild the
native helper and verify arbitrary supported resolutions/FPS, hardware fallback,
locale input, desktop sync and upstream interoperability before sign-off.

### 0049g — desktop-first settings and interactive microphone EQ (prepared)

- Desktop settings are reachable from the server rail before adding or joining
  a server. Keep account settings in the client and legacy shell compatibility.
- Enumerate local audio/camera devices in the trusted desktop shell, use one
  selection across compatible clients, and resolve only permitted labels in
  each origin. Missing/ambiguous devices use the OS default. Preserve old data
  and backup import; never expose raw IDs or the saved profile library.
- Autosave settings; coalesce edits and serialize writes across section changes.
- Compact parametric EQ: actual frequency-response curve, draggable band
  handles, one selected band editor, concise numeric precision, existing
  import/export and headroom. Restore the integrated input-level/gate slider.
- Desktop input meter/test is local capture (not the full client DSP chain).
  Keep the processed client A/B test. Verify device permission, hotplug,
  meter/drag behavior, autosave, active calls and both desktop platforms.

## Phase 1 — Audio foundation

| Patch | Scope | Status |
| --- | --- | --- |
| 0045 | DeepFilterNet3 WASM/worklet integration, RNNoise fallback and capture/test wiring | Reported: applied; Vite build succeeded; user reported no crash. Audio effectiveness unverified. |
| 0045a | Add DeepFilterNet3 to statistics label mapping to resolve TS2741 | Prepared hotfix; successful recheck not recorded |
| 0046 | 48 kHz microphone contexts, automatic resampling, DeepFilterNet3 default for new settings, DTLN migration, actual engine/rate status and failover | Prepared |
| 0047 | Live DSP switching, gain, ten-band parametric EQ, compressor, sample-peak limiter, noise gate and local A/B test | Prepared |
| 0047b | Local vocal EQ presets, custom profiles, file import/export, curve preview and headroom | Prepared |
| 0047c | Consolidated roadmap, README and agent handover rules | Documentation only |

**Before adding 0048:** apply the outstanding patches in order, resolve type,
lint and build failures, and exercise the real audio path (not just mocked
AudioWorklets). Check the actual active engine, listen to processed versus
unprocessed input, and verify failover, mute, PTT and disconnect behavior.

Known limitations to verify or address: old DTLN assets may still remain;
existing RNNoise selections should be preserved; A/B bypasses app DSP but not
necessarily capture/driver DSP; the current limiter is sample-peak, not true-peak;
engine switches may cause brief silence; new UI strings may still be English.
EQ import must enforce supported filter types, units, finite parameter bounds
and at most ten active filters. EasyEffects conversion may not exactly reproduce
other implementations. Presets are subjective starting points, not measured
microphone corrections.

### Target microphone architecture

```text
Microphone (device-supported sample rate)
  -> browser capture processing / echo cancellation
  -> resample to 48 kHz mono internal pipeline
  -> DeepFilterNet3 -> RNNoise -> WebRTC NS (fallback, not stacked)
  -> optional dereverberation
  -> VAD / noise gate
  -> vocal EQ and de-esser
  -> gain / coordinated AGC / compressor
  -> limiter
  -> stable output track -> Opus / mediasoup
                         -> local processed microphone test
```

The exact filter order and AGC/AEC placement must be validated for artifacts and
latency. Do not bypass browser capture AEC blindly. The A/B reference is local
only and must never leak unprocessed audio to the call. A 48 kHz processing
context does not imply the microphone hardware or native browser DSP operates
at 48 kHz. Verify actual context rates and failover status, not requested flags.
If all suppression engines fail while suppression is enabled, mute the output
and clearly report the failure. No cloud DSP or GPU requirement for voice.

## Phase 2 — Advanced voice processing

| Patch | Scope | Acceptance |
| --- | --- | --- |
| 0048–0049 | Experimental stronger DeepFilterNet3 cleanup and verified browser AEC configuration (combined patch); independent dereverberation remains open | Compare room-hall reduction against balanced mode without unacceptable artifacts/latency; test speaker playback, double-talk, headphones, browser AEC and device changes; configuration reporting is not proof of AEC effectiveness |
| 0049b | Global desktop media preferences, shared Voice & Audio / Camera & Streaming UI, local browser fallback and explicit migration | Initial per-server opt-in replaced by desktop-wide defaults in 0049g; verify origin isolation, media permission, backup migration, device matching, DSP sync and restart persistence |
| 0050 | Adaptive de-esser | Reduce sibilance without dulling speech; adjustable and bypassable |
| 0051 | Adaptive AGC and clipping detection | Coordinate browser and app gain; indicate input clipping and avoid gain pumping |
| 0052 | Microphone calibration | Local noise-floor and speech-level measurement, reversible suggested settings |
| 0053 | Voice activity detection and noise gate | Preserve quiet speech and PTT, avoid chopping words, test noisy and quiet rooms |

0048–0049 and 0049b: prepared, not fully runtime-verified; remaining rows planned. The user reported that the EQ settings became visible after rebuilding the server. If stronger
DeepFilterNet3 attenuation does not meet the hall-reduction acceptance criteria,
evaluate a dedicated low-latency dereverberation model before closing this goal.
Include a high-pass/rumble filter through the existing EQ,
not an unrelated second EQ implementation.

## Phase 3 — Audio intelligence and usability

| Patch | Scope | Acceptance |
| --- | --- | --- |
| 0054 | Adaptive DSP performance | Detect actual missed processing deadlines/overload; stable fallback and recovery without oscillation |
| 0055 | Device-specific microphone profiles | Extend 0049b with automatic per-device profile selection, unambiguous hardware matching and safe fallback |
| 0056 | Unified voice-processing settings | Build on 0049b: consistent labels, responsive UI, accessibility, live microphone diagnostics/test in the desktop shell and clear active engine vs requested engine |
| 0057 | Audio diagnostics | Actual sample rate, engine, fallback reason, clipping and processing metrics; no microphone recording by default |
| 0058 | Settings versioning and migration | Extend the version-1 desktop settings backup and explicit migration in 0049b; preserve preferences across updates and handle invalid values safely |

All rows planned. Scope is outgoing microphone EQ only. No headphone/playback
EQ, AutoEq catalogue, community profile library, or remote profile requests.
Retain local Natural, Broadcast, Studio, Deep Voice, Gaming, Podcast, Anti-Muddy,
Anti-Harsh and Flat presets and compatible Equalizer APO, EasyEffects and native
Vibekord file exchange. Imported EQ must not alter suppression or capture settings.

## Phase 4 — Streaming and capture

Record baseline measurements before changing the capture/encode path; use them
to choose the smallest effective optimizations. All rows planned as new work or
validation of existing implementations.

### Existing fork features and outstanding pre-0045 work

Preserve the existing fork-specific features described in the README: single-
encoding user streams, independent incoming/outgoing bitrate caps, H.264
profile negotiation, GPU diagnostics, the synthetic WebRTC benchmark,
immersive multi-stream viewing, independent audio volume, upload/retry
improvements and desktop branding. Do not reintroduce sender simulcast or
change codec negotiation without a measured and reviewed reason. The
Sharkord compatibility requirement takes precedence over a fork-only
single-encoding restriction: accept valid upstream simulcast traffic while
retaining the optimized Vibekord sender path where compatible.

The README documents experimental OBS/WHIP ingestion (0023), experimental
League capture recovery/switching on Windows and macOS, and outstanding native
capture work. Verify the actual checkout and do not label them newly invented
features. Include the following in phase 4 and its regression tests:

- 0059/0067: validate OBS/WHIP ingest, permissions, one-time tokens, reconnect,
  transport lifecycle and cleanup; retain the Chromium path.
- 0060/0061: evaluate a native capture/encoding helper that can run without a
  separately opened OBS application; review libobs licensing and distribution
  before embedding anything. Keep the existing backend as a fallback.
- 0061/0063: Windows region capture and League source selection/recovery;
  validate existing Windows/macOS functionality and respect Wayland portals.
- 0062/0067: interval-based capture/encode/decode/render telemetry and controlled
  OBS/Chromium A/B tests; profile multi-stream rendering and memory.
- 0069/0083: measure server worker scaling and resource use; do not trade away
  existing user functionality for a synthetic score.

Keep the upstream goals of core stability, quality-of-life improvements,
plugin SDK compatibility, documentation and developer experience throughout
all phases.

| Patch | Scope | Acceptance |
| --- | --- | --- |
| 0059 | Electron/Chromium streaming performance audit | Reproduce bottlenecks; record versions, GPU/driver, resolution, FPS, codec, CPU/GPU/RAM/VRAM, dropped frames and latency |
| 0060 | Hardware encode/decode optimization | Verify actual acceleration; negotiate supported codecs (H.264, VP8, VP9, AV1 where available); safe software fallback |
| 0061 | GPU-efficient capture | Reduce copies and conversions, investigate zero-copy where platform APIs permit; preserve source permissions |
| 0062 | Frame pacing and rendering | Reduce dropped/late frames and hidden-stream rendering overhead; maintain responsive UI |
| 0063 | League of Legends automatic capture switch | Opt-in switch from client/lobby to game and back without ending stream session; handle reconnect, missing window, manual override and permissions |
| 0063a | Local game detection engine | Identify supported running games and their captureable windows; native, Steam, Proton/Wine; manual game registration and ambiguous-source handling |
| 0063b | Global Quick Stream hotkey | Configurable start/stop shortcut in the active voice session, using the focused recognized game and saved capture settings; no accidental desktop sharing |
| 0063c | Per-game streaming profiles | Local resolution, FPS, codec, bitrate and supported audio/capture preferences with a global default and League lifecycle integration |
| 0064 | HDR-to-SDR tone mapping | Correct transfer functions and gamut conversion; avoid clipping, washed-out colors and double tone mapping; GPU path where available |
| 0065 | Adaptive streaming quality | Improve bitrate, resolution/FPS, codec and simulcast/SVC behavior without oscillation; respect user preferences and receiver support |
| 0066 | Firefox WebRTC/Opus compatibility | Reproduce suspected mono/stereo issue before changing negotiation; inspect SDP/FMTP, mediasoup capabilities and decoded channels |
| 0067 | Streaming diagnostics | Expose capture, encode, transport and decode bottlenecks; distinguish hardware acceleration actually in use from requested mode |

### League of Legends capture switching

Use a consented, explicit game-streaming mode. Detect the selected League client
and game using platform-appropriate window/process lifecycle signals, not game
memory or anti-cheat bypasses. Preserve logical stream identity while replacing
the capture track when supported. Handle lobby, champion select, loading, game,
end-of-game, crash and reconnect. If the source disappears or cannot be captured,
stop or pause safely rather than sharing an unrelated window or desktop.
Windows and Linux/Wayland/X11 have different capture and permission semantics;
Wayland portal selection may require user interaction. Do not promise silent
source switching when the OS disallows it. Preserve stream audio routing and
release stale capture resources.

### Game detection and Quick Stream (planned: 0063a–0063c)

Build local-only game detection on the existing desktop window/process matching
and League capture-follow implementation. Reuse global-hotkey registration,
voice-session routing, capture permission checks and the existing stream
start/stop lifecycle rather than creating a parallel streamer. Recognize native
Windows/Linux games, Steam and Proton/Wine where the platform exposes reliable
process/window identity. Support user-registered games and local per-game
profiles. Treat process detection as a hint, not authorization to capture; a
window title alone is insufficient to identify the capture target.

- No game activity presence, profile display, server reporting, process-list
  upload or third-party game lookup service. Keep detected games, mappings and
  profiles local; do not extend the network handshake with this data.
- Register an opt-in, configurable global Start/Stop Game Stream hotkey. Use
  the focused recognized game, or an unambiguous user-selected game when focus
  cannot be determined. If there is no reliable match, open the existing source
  picker or report that no game was found. Never fall back to the entire desktop
  or an unrelated window without explicit selection.
- Start only in the intended active voice session with screen-share permission.
  Apply the game profile or global streaming defaults; respect server limits,
  codec support and negotiated capabilities. Local capture does not require the
  Vibekord handshake when using the baseline media protocol. Gate native WHIP
  on confirmed support. Upstream web clients keep their existing behavior.
- Stop only the intended game stream on a second shortcut press. Debounce key
  repeats, prevent overlapping starts, handle game exit, source loss, reconnect,
  voice-channel changes, multiple servers/games and manual stop. Never silently
  switch to another application. Integrate the League client/game lifecycle so
  an approved game stream can follow that same installation and return to lobby.
- Preserve OS capture consent. Use supported Windows/X11 capture APIs and
  Wayland/PipeWire/portal selection and global-shortcut approval. On Wayland a
  chooser may still be required; no capture or anti-cheat bypasses, injection,
  game-memory reading or forced permission grants.

Acceptance: test configured hotkeys while the game is focused, permission
refusal, ambiguous/no game, key repeat, multiple voice sessions, profile fallback,
League transitions, capture failure and resource cleanup on Windows and Linux
AppImage (X11 and Wayland). Measure detection overhead and avoid aggressive
polling. Do not claim a one-key silent capture on unsupported platforms.

### HDR and streaming performance

Establish whether the capture backend already returns SDR. Apply HDR-to-SDR
only when HDR input is established, with a documented transform, SDR output
color space and correct metadata. Test SDR passthrough, HDR highlights, dark
scenes, saturated colors and different display configurations. Compare visual
quality, GPU load and latency with tone mapping disabled.

Avoid indiscriminate Chromium flags and driver workarounds. Test with actual
hardware encoders/decoders, multiple streams, screen/game capture, and software
fallback. 'Vast improvement' is a goal, not a measured result: report baseline
and after measurements on representative hardware. Define quantitative targets
from the baseline and record exceptions instead of inventing guarantees.

### Firefox audio compatibility

The exact Firefox defect has not been reproduced. Keep microphone audio mono
at the application output; preserve stereo for stereo game, system and music
sources. Opus SDP commonly advertises `opus/48000/2` even when actual encoded
audio is mono; do not rewrite that blindly. Verify channel count, stereo FMTP,
codec options, router and producer/consumer negotiation, and receiver playback
with a mono tone and distinct left/right test signals. Cover Chromium -> Firefox,
Firefox -> Chromium and same-browser pairs. Avoid unnecessary transcoding or
changes to working microphone DSP. If no defect is reproducible, retain a
regression test and document the findings instead of introducing a speculative fix.

## Phase 5 — Quality assurance

| Patch | Scope |
| --- | --- |
| 0068 | DSP latency and objective speech-quality comparisons; clean/noisy fixtures, listening tests and failure injection |
| 0069 | CPU/GPU/RAM/VRAM benchmarks and resource leak measurements |
| 0070 | End-to-end audio (actual receiver output, mono/stereo, mute/PTT and device changes) |
| 0071 | Streaming quality, bitrate, frame pacing, dropped frames and capture-to-display latency |
| 0072 | Windows packaging and capture/audio compatibility |
| 0073 | Linux AppImage, X11/Wayland, PipeWire and portal compatibility |
| 0074 | Firefox/Chromium interoperability, including Opus and capture permissions; all Sharkord/Vibekord client-server pairings, mixed rooms and desktop bridge/version compatibility |
| 0075 | Long-running calls/streams, reconnection, race conditions, absent/malformed/version-skewed handshakes and complete regression suite |

All rows planned. Validation is continuous, not postponed until this phase.
Record OS/browser versions, hardware, driver, exact revision, test commands,
results and any untested cases. Separate simulation from real-device evidence.
Use licensed or self-recorded test material; do not upload private audio.

## Phase 6 — Codex full-project audit and cleanup

After feature integration and quality gates, hand the entire repository to Codex
for a structured, evidence-based cleanup, not just an audio-directory refactor.
Include existing upstream and fork features as well as every item in this roadmap.

| Patch | Scope |
| --- | --- |
| 0076 | Full repository/architecture audit; read project rules and establish a baseline |
| 0077 | Feature inventory, call paths, public APIs, dependencies and bidirectional Sharkord/Vibekord compatibility matrix |
| 0078 | Remove proven dead code and obsolete implementations, including unused DTLN assets after migration checks |
| 0079 | Consolidate duplicated logic and unify microphone/capture lifecycle management |
| 0080 | Modularize responsibilities without unnecessary rewrites or abstractions |
| 0081 | Improve TypeScript types, error paths and runtime validation |
| 0082 | Audit dependencies, bundled models/WASM, assets, licenses and build size |
| 0083 | Project-wide performance and resource management, backed by measurements |
| 0084 | Security/privacy audit: permissions, authentication, Electron IPC, capture and storage |
| 0085 | Full project UI copy cleanup (0049e rules), consistency, localization, accessibility and status accuracy |
| 0086 | Test coverage and CI/CD, packaging/release identity, platform checks |
| 0087 | Documentation, architecture notes, remaining technical debt and project handover |
| 0088 | Full regression test, upstream interoperability and mixed-room feature-parity sign-off |
| 0089 | Release candidate after acceptance and review |

### Mandatory Codex execution rules

1. Read `AGENTS.md`, `CONTRIBUTING.md`, `DEVELOPMENT.md`, this roadmap and current
   code; inspect local changes and the actual branch. Never reset or discard
   user changes. Establish the baseline build and tests first.
2. Inventory **all** features, including chat, DMs, roles/permissions, file
   handling, plugins, voice, video, streaming, hotkeys, desktop integrations,
   database, release/update behavior and every new feature from phases 1–5.
   Map each feature to implementation, settings, dependencies and tests.
3. Review `apps/client`, `apps/server`, `apps/desktop`, all shared/UI/SDK/test/script
   packages, migrations, CI, packaging, security and documentation. Verify
   desktop bridge/version compatibility, upstream protocol contracts, optional
   negotiation and mixed-room media interoperability; preserve upstream attribution.
4. Do not remove features because code appears unused. Check dynamic imports,
   plugins, IPC, configuration, migration compatibility and all supported
   platforms. Add tests before risky refactors. Never silently change defaults,
   public contracts, protocol behavior or data formats. Never remove the
   upstream-compatible path or make the Vibekord handshake mandatory during
   cleanup. Keep permission checks independent of negotiated capabilities.
5. Prefer small, reviewable, individually testable commits; no speculative
   complete rewrite. Separate bug fixes, refactors and behavior changes.
   Preserve user data; migrations must follow existing migration rules.
6. Run targeted tests per change and full gates before sign-off. Update feature
   inventory and roadmap with evidence. List unresolved issues and blocked or
   untested platforms rather than marking them complete.
7. Deliver a final report with changes, removed code and why it was safe,
   preserved features, test evidence, before/after performance, dependency and
   security findings, remaining debt and release readiness. No release without
   explicit review of failed/missing critical tests.

## Release acceptance / definition of done

- Each planned feature is either verified or explicitly deferred with reason;
  all original supported features retain parity and data compatibility.
- No unnoticed unfiltered microphone transmission when suppression is requested;
  truthful actual DSP status, stable output track, deterministic failover/mute.
- 48 kHz internal microphone pipeline, validated local EQ, compatible import/export
  and local-only processing. No active DTLN path or untracked resource leaks.
- League capture switching and local game detection/Quick Stream hotkeys respect
  consent and supported platform constraints; no game activity is published.
  Per-game profiles, start/stop and fallback behavior are tested; HDR conversion
  is correct; streaming improvements are demonstrated with data.
- UI copy is concise and consistent across supported locales; technical
  documentation, actionable errors and meaningful consent notices remain intact.
- Firefox mono/stereo behavior verified; Windows and Linux AppImage builds and
  runtime checks recorded; browser and existing supported platforms checked.
- Bidirectional Sharkord/Vibekord compatibility, mixed rooms, supported upstream
  desktop bridges, and handshake-free fallback pass against pinned upstream
  versions. No fork-only feature may break baseline behavior for legacy peers.
- Full type, lint, test, build and relevant end-to-end checks pass; no known
  critical regressions. Codex cleanup and feature-parity report reviewed.
- README, roadmap, development docs, license notices and release notes match
  the actual product; no planned feature presented as shipped.

Ongoing upstream goals remain in scope: core stability and QoL, plugin SDK,
documentation and developer experience, and desktop app support. Do not let the
media roadmap displace existing project functionality.
