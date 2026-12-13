<div align="center">
  <h1>Vibekord</h1>
  <p><strong>A streaming-focused, AI-assisted fork of Sharkord</strong></p>
  <p>Self-hosted voice, video, text chat and screen sharing, built for small groups.</p>

[![License](https://img.shields.io/github/license/CuriousDeveloperuwu/vibekord)](LICENSE)
[![Last Commit](https://img.shields.io/github/last-commit/CuriousDeveloperuwu/vibekord/vibekord-dev)](https://github.com/CuriousDeveloperuwu/vibekord/commits/vibekord-dev)

[Development branch](https://github.com/CuriousDeveloperuwu/vibekord/tree/vibekord-dev) •
[Issues](https://github.com/CuriousDeveloperuwu/vibekord/issues) •
[Upstream Sharkord](https://github.com/Sharkord/sharkord)

</div>

> [!WARNING]
> Vibekord is an experimental, independently maintained fork. The active development branch is `vibekord-dev`. Changes are AI-assisted and reviewed and tested incrementally. This is not an official Sharkord release, and production readiness or seamless upgrades from Sharkord are not guaranteed. Back up your server data before testing a migration.

## About

Vibekord keeps Sharkord's lightweight, self-hosted communication platform while focusing on smooth, high-quality screen sharing, gaming, multi-stream viewing and desktop usability. The goal is to improve the streaming experience without sacrificing control over your own infrastructure.

### Core features inherited from Sharkord

- Voice channels, webcams and screen sharing through a built-in mediasoup SFU.
- Text channels, categories, threads, replies, reactions, pins and search.
- Direct messages, custom emoji, mentions and channel references.
- Roles, per-channel permissions, invites and file uploads.
- Extensible server and client plugins through the [plugin SDK](packages/plugin-sdk).

### What Vibekord changes

| Area | Changes |
| --- | --- |
| Streaming | Single-encoding user streams instead of sender-side simulcast; WebRTC congestion control remains enabled. |
| Bandwidth | Independently configurable incoming and outgoing WebRTC bitrate caps, disabled by default on new configurations. |
| Codecs | Improved H.264 profile selection and Constrained High negotiation; existing codec fallbacks retained. |
| GPU diagnostics | Desktop GPU feature diagnostics, browser software-rendering warnings, and live encoder/decoder information where exposed by WebRTC. |
| Benchmarks | Local synthetic WebRTC benchmark with codec comparison and estimated quality scoring. |
| Voice layout | Multi-stream fullscreen, immersive controls, and options to hide paused streams. |
| Audio | Independent user and stream volume controls up to 200%, with Web Audio amplification above 100%. |
| League of Legends | Experimental automatic capture recovery and Client/Game window switching on Windows and macOS. |
| Efficiency | Reduced audio-level polling frequency and streaming file hashing to reduce peak memory use. |
| Uploads | Improved attachment handling and retry of missing or expired temporary uploads. |
| Desktop | Vibekord branding and version 0.1.0; desktop auto-updates are currently disabled. |

Hardware acceleration depends on the platform, GPU, drivers, codec and negotiated profile. The diagnostics do not force hardware encoding or decoding. The server forwards encoded video; it does not transcode unsupported codecs for viewers. Legacy clients attempting to send multiple encodings may be rejected.

## Experimental OBS / WHIP backend (patch 0023)

The next streaming backend uses OBS Studio's native capture and encoding pipeline instead of Chromium's encoder. Patch 0023 introduces a built-in WHIP ingest endpoint that assigns the stream to your own screen share in the current voice channel, without a Streamer plugin, extra bot or separate participant.

Both engines are intended to remain available. Chromium is the existing browser-compatible engine. OBS is the experimental native capture/encoding path, with a separate media transport from the microphone and webcam. The server forwards the encoded media without re-encoding it.

**Status:** patch 0023 requires local build and real OBS streaming validation. OBS Studio must still run separately. An embedded `libobs` helper, automatic source selection and an integrated A/B benchmark are planned, not implemented.

### Testing the OBS backend

Once patch 0023 is applied and the Vibekord server and web client have been rebuilt:

1. Join a voice channel with server-wide and channel-level screen sharing permission.
2. Open **OBS** in the voice control bar and prepare an OBS screen share.
3. Copy the WHIP URL and the one-time bearer token into OBS under **Settings → Stream → WHIP**. The token must be used within five minutes. Generate a fresh token before reconnecting.
4. Configure a single H.264 video stream (start with Baseline, no B-frames), with optional Opus audio. Start streaming from OBS.
5. Stop the stream in OBS or use Vibekord's stop control. Leaving the voice channel ends the session.

The endpoint is `/whip/native`. Use HTTPS for remote connections; plain HTTP is restricted to local loopback testing. Keep bearer tokens private and never include them in logs or screenshots. The initial implementation is deliberately limited to one H.264 video track and at most one Opus audio track, without simulcast.

### Early performance observations

An informal comparison on an official Sharkord server using OBS through the upstream Streamer plugin observed minimum frame rates of 12 FPS for regular Sharkord capture and 57 FPS for OBS/WHIP. This motivates the native backend; it is **not** a controlled benchmark of Vibekord or a measured performance guarantee for patch 0023.

For reproducible testing, use the same moving source, codec/profile, resolution, target FPS, bitrate, server and receiver. Run engines sequentially, alternate their order, and record capture, encoded and received FPS, frame drops, latency, CPU/GPU usage and the effect on game FPS.

## Build and run from source

Requirements: [Bun](https://bun.sh/) and a supported build environment. Commands below work in fish and other common shells.

```sh
git clone --branch vibekord-dev https://github.com/CuriousDeveloperuwu/vibekord.git
cd vibekord
bun install
bun run --filter 'client' build
bun run --filter '@sharkord/server' build
```

Server binaries are written to `apps/server/build/out/` and currently retain their upstream filenames:

| Platform | Binary |
| --- | --- |
| Linux x64 | `sharkord-linux-x64` |
| Linux arm64 | `sharkord-linux-arm64` |
| Windows x64 | `sharkord-windows-x64.exe` |
| macOS arm64 | `sharkord-macos-arm64` |

For an isolated local test on Linux x64 (fish):

```fish
set -l test_data (mktemp -d)
echo "Test data: $test_data"
env SHARKORD_DATA_PATH=$test_data \
    SHARKORD_HOST=127.0.0.1 \
    SHARKORD_PORT=4991 \
    SHARKORD_WEBRTC_PORT=40200 \
    SHARKORD_WEBRTC_ANNOUNCED_ADDRESS=127.0.0.1 \
    SHARKORD_AUTOUPDATE=false \
    ./apps/server/build/out/sharkord-linux-x64
```

Open [http://localhost:4991](http://localhost:4991) in your browser or add that address to the desktop client. This example creates a fresh data directory; reuse the printed path for a persistent test instance. The chosen ports must be free.

> [!IMPORTANT]
> On first launch, the server prints an owner secret token. It grants owner access and is also used to sign sessions and file URLs. Keep it private and store it securely. Never commit your server data, database, test data or credentials.

For a remote deployment, the default HTTP/API port is `4991/tcp`, and the default WebRTC port is `40000/tcp` and `40000/udp`. Configure the announced address and trusted reverse proxy correctly for your network. Do not point an experimental build at live production data without a verified backup and rollback plan.

### WebRTC bitrate limits

The server retains the upstream `SHARKORD_` configuration prefix. Both values are in bit/s. Set them explicitly when migrating an existing configuration if you want to remove previously configured caps:

| Environment variable | Value for no configured cap |
| --- | --- |
| `SHARKORD_WEBRTC_MAX_BITRATE` | `0` |
| `SHARKORD_WEBRTC_MAX_OUTGOING_BITRATE` | `0` |

This removes configured server-side limits, not the physical network constraints or WebRTC congestion control. The sender's chosen bitrate still applies.

### Desktop client

```sh
bun run --filter '@sharkord/desktop' build
bun run --filter '@sharkord/desktop' package:dev-linux
```

Windows and macOS packaging use `package:dev-win` and `package:dev-mac` respectively, on suitable build hosts with the required platform tools. These development scripts do not publish releases.

The Electron desktop app loads the web client served by each connected server. To test Vibekord's frontend changes, connect to a server built from Vibekord; connecting the desktop app to an official Sharkord server still loads Sharkord's frontend.

Use the source build for this development branch. Official Sharkord release binaries, Docker images and installers are upstream products, not Vibekord builds. The [upstream documentation](https://sharkord.com/docs) is useful for general configuration, but its release instructions and automatic updater workflow must not be assumed to publish or install Vibekord.

## Development and testing

```sh
bun run magic
bun run test
```

Use the root `bun run test` command rather than a single root `bun test`. For server-only tests, use `bun run --filter '@sharkord/server' test`. Make sure the configured test WebRTC port range is not occupied by another application.

See the inherited [development guide](DEVELOPMENT.md) and [contributing guide](CONTRIBUTING.md) for workspace conventions. Some instructions there still refer to upstream Sharkord releases and require adaptation before publishing fork-specific builds.

## Voice and audio development

The 0045–0049 patch series extends the outgoing microphone pipeline and is
present on `vibekord-dev`.

| Patch | Scope |
| --- | --- |
| 0045 / 0045a | DeepFilterNet3 WASM, RNNoise fallback and TypeScript statistics fix |
| 0046 | Internal 48 kHz processing, resampling, DTLN migration, failover and actual DSP status |
| 0047 | Live DSP switching, parametric ten-band EQ, gain, compressor, sample-peak limiter, noise gate and local A/B test |
| 0047b | Local vocal EQ presets, custom profiles, curve preview, headroom and compatible Equalizer APO / EasyEffects / Vibekord file exchange |
| 0048–0049 | Experimental stronger DeepFilterNet3 cleanup, browser AEC configuration checks and diagnostics; dedicated dereverberation remains open |
| 0049b | Global desktop media preferences, Voice & Audio, Camera and Streaming settings, explicit local migration and per-server opt-in |

The client build and workspace type checks passed at `603ba3a9`. See the
[roadmap smoke check](ROADMAP.md#smoke-check-through-0049g) for test results and
open runtime checks, including actual noise suppression effectiveness. EQ
affects only outgoing microphone audio.

### Sharkord compatibility (roadmap)

Vibekord aims to retain bidirectional compatibility with supported upstream
Sharkord versions: Sharkord clients on Vibekord servers and Vibekord clients
on Sharkord servers. Patch 0049d introduces an optional protocol-v1 handshake
for mutually supported fork extensions. A blue check beside the server name
and desktop server icon means negotiation completed, not verified identity.
Without negotiation, the core protocol must remain upstream-compatible. Client-only DSP
can work independently where the Vibekord web client is actually running.
The Electron shell loads the connected server's web client; connecting to
Sharkord does not install Vibekord's web UI or DSP on that server.

This is a release requirement, not a claim of completed compatibility. Existing
fork-specific protocol changes (including the single-encoding restriction)
must be audited and tested against real upstream versions. See the
[interoperability plan](ROADMAP.md#cross-cutting-requirement--sharkord-interoperability).

### Planned game streaming improvements

Local game detection, a configurable global Quick Stream hotkey and per-game
streaming profiles are planned in 0063a–0063c, alongside League client/game
capture switching. Game activity will not be published to other users or sent
to the server. Capture permissions and the normal voice-session rules still
apply. See [the roadmap](ROADMAP.md#game-detection-and-quick-stream-planned-0063a0063c).

### Global desktop media settings (0049b)

Rebuild both the server (which bundles the web client) and the desktop app.
Open the gear at the bottom of the desktop server rail, even before adding a
server. **Voice & Audio**, **Camera** and **Streaming** hold the global defaults
and save automatically. The microphone meter and draggable noise gate are
available locally; the parametric EQ has draggable handles and a single band
editor. Import a previous media backup to migrate local EQ profiles and settings.
Compatible Vibekord web clients receive the same active configuration after
media permission is granted; before that, only generic defaults are exposed.
Missing or ambiguous device names use the OS default. Origin-local IDs are
never copied. Saved EQ profiles stay local. Stock Sharkord web clients and
browser-only installations retain their own settings. The desktop input test
measures the local capture level; the existing client test remains available
for listening to the processed output. The complete Electron and cross-server
runtime test matrix remains open.

Voice settings include a de-esser, adaptive microphone gain, input clipping
indication and a local calibration that suggests gain and noise gate values.
The desktop can assign a saved EQ profile to an explicitly selected
microphone. Media backups use version 2 and can import version-1 backups.
The desktop and client still support the Sharkord version-1 bridge.
See the [roadmap checks through 0058](ROADMAP.md#phase-3--audio-intelligence-and-usability)
for the tested versions and remaining device checks.

### Unified streaming settings (0049f)

Chromium and managed OBS use the same resolution, FPS, codec and bitrate
settings. The share dialog selects the engine and audio source; the OBS
preset list is no longer needed. FPS is an integer; bitrate accepts either
comma or period with 0.1 Mbps increments (stored as integer kbit/s).
The requested quality is bounded by the current server and engine, without
replacing the saved desktop defaults. Managed OBS supports Auto/H.264/AV1;
Auto selects H.264. The default UI range is 1–240 FPS and 0.1–100 Mbps
(OBS minimum 0.5 Mbps). Hardware support is checked at capture time.
External OBS Studio still controls its own output settings through WHIP.
Rebuild and stage the native helper before packaging the desktop app;
see [native capture build instructions](apps/desktop/native/capture/README.md).

### Hardware codec validation (0060)

Plain H.264 prefers a negotiated constrained-baseline profile regardless of
capability ordering. Real stream benchmark JSON records receiver decoder
implementation and power-efficiency reports at each fresh RTP sample.
See [0060 validation](docs/hardware-codecs-0060.md). Hardware execution and
performance improvements remain unverified until measured on target devices.

### GPU-efficient capture (0061)

Chromium checks the selected track before local preview and encoding. If it
exceeds the requested resolution or frame rate, it requests a tighter capture
envelope on that same track. Unsupported constraints keep the existing capture
path, without reopening the picker. Native capture debug logs expose only
numeric source and output dimensions. See [0061 validation](docs/gpu-capture-0061.md)
for the platform matrix and zero-copy limitations.

### Frame pacing and rendering (0062)

Remote video outside the visible layout, or in a hidden document where standard
picture-in-picture is observable, pauses after a short grace period. Audio
and manual pause choices remain independent of visibility. Picture-in-picture
and fullscreen are tracked explicitly. The hover FPS readout uses cumulative
playback counters (excluding dropped frames) or sampled presentation callbacks.
See [0062 validation](docs/frame-pacing-0062.md) for the comparison procedure
and browser limitations. Runtime performance gains are not yet verified.

### League capture follow (0063)

On supported Windows/macOS Electron builds, choosing a verified League window
can offer local opt-in to follow the game and return to the lobby. The lock
button on the own screen-share card disables automatic switching without ending
the share. The current authorized track and its original audio scope are retained;
missing windows use the recovery deadline. See [0063 validation](docs/league-capture-0063.md).
Linux/Proton and real game-session validation remain outstanding.

### Quick Stream and game profiles (0063a–c)

Bind Start/stop Quick Stream in the desktop client's Hotkeys settings. On Windows
and Linux X11, the shortcut identifies a focused recognized game or opens a
window-only picker, asks for local confirmation and reuses the voice share
lifecycle. Save or recall local per-game quality settings in the confirmation
dialog. Direct window capture remains video-only. The 0063d capture-options
path supports Wayland portal selection, explicit audio authorization and managed
OBS where negotiated and available. See [0063a–c validation](docs/quick-stream-0063abc.md)
and [0063d validation](docs/quick-stream-0063d.md) for limitations and outstanding tests.
[0063i lifecycle validation](docs/quick-stream-0063i.md) covers pending native
startup cancellation, voice-session identity, stale responses and stop retries.

### HDR-to-SDR capture (0064)

Managed native capture keeps NV12/BT.709 limited-range SDR output. Windows
native developer builds preserve HDR source precision where available and
let libobs map it to SDR, without a second client-side filter. Chromium and
external OBS retain their own color pipelines. See [0064 validation](docs/hdr-sdr-0064.md)
for test patterns, diagnostics and unverified platform behavior.

### Adaptive streaming quality (0065)

Browser/Electron screen sharing uses a bounded CPU-overload controller for
single-encoding streams. Motion preserves the frame-rate cap and detail
preserves resolution; both recover slowly toward the original settings.
WebRTC retains bandwidth control and negotiated codec/layer selection.
See [0065 validation](docs/adaptive-streaming-0065.md) for limits and tests.

### Firefox / Opus channel audit (0066)

The standalone browser diagnostic measures decoded mono/stereo test tones and
records Opus SDP/FMTP without changing production negotiation. See
[0066 validation](docs/opus-firefox-0066.md) for the mixed-browser and SFU matrix.

### Streaming pipeline diagnostics (0067)

Sender interval diagnostics reuse the existing statistics polling. The real
receiver benchmark adds per-stage hints and exports them alongside measured
counters. Hardware labels are browser reports, not a GPU utilization proof.
See [0067 validation](docs/streaming-diagnostics-0067.md).

### Microphone DSP audit (0068)

Run `node packages/scripts/src/dsp-audit.mjs` for a deterministic offline
comparison of the production de-esser, gain and gate worklets. See
[0068 validation](docs/dsp-audit-0068.md) for clean/noisy speech fixtures,
latency measurement, listening exports and limitations.

### Resource audit (0069)

Use the opt-in Linux process-tree sampler for CPU, RSS/PSS, device-wide GPU/VRAM
and repeated idle/active/cooldown measurements. See
[0069 validation](docs/resource-audit-0069.md) for the procedure and limits.

### End-to-end audio audit (0070)

The opt-in two-client Chromium test exercises actual SFU media with generated
input, microphone mute, receiver deafen and simulated push-to-talk events.
The local PCM analyzer checks separately recorded receiver output, including
mono/stereo and silence. See [0070 validation](docs/audio-e2e-0070.md) for
commands, the device-switch matrix and physical-output acceptance criteria.

## Roadmap

See the [complete project roadmap](ROADMAP.md) for patches 0045–0089, feature
inventory, verification status, acceptance criteria and the final Codex
full-project audit and cleanup. The roadmap includes advanced voice processing,
League Client/Game capture switching, HDR-to-SDR tone mapping, major measured
Electron/Chromium performance improvements, Firefox WebRTC/Opus compatibility,
Windows/Linux packaging and regression tests. Existing features must be retained.

### Existing streaming work to validate and extend

Patch 0059 prepares the [streaming performance audit](docs/streaming-audit-0059.md)
with a reproducible measurement matrix, WHIP lifecycle checklist and local
benchmark report processor. Physical GPU measurements and acceptance remain
pending; no performance improvement is claimed.

- Validate built-in OBS/WHIP ingestion on real clients, including permissions, disconnects and cleanup.
- Integrate a native capture/encoding helper so OBS Studio does not need to be open separately; retain Chromium as a fallback.
- Add automated A/B performance comparisons and interval-based capture/encode/decode/render telemetry.
- Improve hardware codec compatibility across Windows, Linux and macOS.
- Add Windows region capture and validate League of Legends capture switching.
- Profile multi-stream rendering, memory usage and server worker scaling before further optimization.

## License and credits

Vibekord is based on [Sharkord](https://github.com/Sharkord/sharkord). The original project and its contributors deserve credit for the communication platform, architecture and inherited features. This fork retains the MIT license and original copyright notice in [LICENSE](LICENSE).

[OBS Studio](https://github.com/obsproject/obs-studio) is a separate open-source project under the GPL. The experimental WHIP integration uses OBS as an external application; it does not bundle or embed `libobs`. Any future integration of OBS code must comply with its applicable license obligations.

Built with [Bun](https://bun.sh), [tRPC](https://trpc.io), [mediasoup](https://mediasoup.org), [Drizzle ORM](https://orm.drizzle.team), [React](https://react.dev), [Radix UI](https://www.radix-ui.com), [shadcn/ui](https://ui.shadcn.com) and [Tailwind CSS](https://tailwindcss.com).

Support the original Sharkord project on [Ko-fi](https://ko-fi.com/B0B71U3476).
