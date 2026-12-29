<div align="center">
  <h1>Vibekord</h1>
  <p><strong>A streaming-focused, AI-assisted fork of Sharkord</strong></p>
  <p>Self-hosted voice, video, text chat and screen sharing, built for small groups.</p>

[![License](https://img.shields.io/github/license/CuriousDeveloperuwu/vibekord)](LICENSE)
[![Last Commit](https://img.shields.io/github/last-commit/CuriousDeveloperuwu/vibekord/vibekord-dev)](https://github.com/CuriousDeveloperuwu/vibekord/commits/vibekord-dev)

[Development branch](https://github.com/CuriousDeveloperuwu/vibekord/tree/vibekord-dev) •
[Upstream Sharkord](https://github.com/Sharkord/sharkord)

</div>

> [!WARNING]
> Vibekord is an experimental, independently maintained fork. The active development branch is `vibekord-dev`. Changes are AI-assisted and reviewed and tested incrementally. This is not an official Sharkord release, and production readiness or seamless upgrades from Sharkord are not guaranteed. Back up your server data before testing a migration.

## About

Vibekord keeps Sharkord's lightweight, self-hosted communication platform while focusing on smooth, high-quality screen sharing, gaming, multi-stream viewing and desktop usability. The goal is to improve the streaming experience without sacrificing control over your own infrastructure.

### Feature comparison

This comparison uses Sharkord Desktop 0.1.5 and web/server 0.0.35 as the
baseline. **Shared** means both projects offer the feature. **Extended** means
Vibekord adds to a shared feature. **Vibekord only**, **Replaced**,
**Disabled** and **Changed** describe the remaining differences. Platform limits and open
checks are in the [roadmap](ROADMAP.md).

| Feature | Sharkord | Vibekord | Status |
| --- | --- | --- | --- |
| Self-hosting and persistence | Self-hosted server, SQLite and local file storage | Same foundation and existing data formats | Shared |
| Accounts and sign-in | Local accounts, OIDC, sessions and invites | Same sign-in options | Shared |
| Text channels | Categories, replies, reactions, pins, search, typing and read state | Same core features | Shared |
| Threads and direct messages | Threads, follows, unread state and direct messages | Same core features | Shared |
| Emoji, mentions and link previews | Custom emoji, user and channel references, configurable embeds | Same core features | Shared |
| Administration and moderation | Server and channel permissions, roles, bans, kicks, quotas, rate limits and metrics | Same core features | Shared |
| Attachments and uploads | File attachments, uploads and signed file access | Improved attachment handling and retry for missing or expired temporary uploads | Extended |
| Plugins | Server and client plugins, commands, storage, permissions and UI slots | Same SDK entry points, including the sidebar channel-item slot | Shared |
| Voice and video calls | mediasoup SFU, voice channels, webcams, mute, deafen and voice reactions | Same core call features | Shared |
| Push-to-talk and shortcuts | Configurable hotkeys, mute, deafen and push-to-talk | Baseline hotkeys plus a Quick Stream action | Extended |
| Mobile and PWA | Responsive navigation, touch controls and PWA support | Same baseline with Vibekord branding | Shared |
| Desktop shell | Multiple servers, tray, notifications, native context menu, spellcheck and GPU encoding toggle | Same shell features with Vibekord branding | Shared |
| External app links | Confirmation and per-server Trusted Links settings | Same controls | Shared |
| Chromium capture | Browser and desktop screen sharing, with platform-dependent audio | Same capture path plus capture recovery and unified quality preferences | Extended |
| Screen audio | Desktop system-audio capture where supported | Platform-specific application or system audio selection, with consent and output routing | Extended |
| External OBS Studio | External streaming through plugins | Built-in WHIP publishing into the user's voice-channel screen share | Extended |
| Managed OBS capture | Chromium desktop capture | Optional native libobs helper, with local encoder selection where supported | Vibekord only |
| Screen-share quality | Chromium quality controls | Shared settings across Chromium and managed OBS, plus opt-in adaptive screen quality | Extended |
| Video codecs | WebRTC codec negotiation and desktop GPU encoding | Additional H.264 profile handling, including Constrained High, and native H.264/AV1 options where supported | Extended |
| Game streaming | Manual source selection | Quick Stream hotkey, local game matching and picker fallback | Vibekord only |
| League of Legends capture | Manual source selection | Experimental client-to-game capture follow and recovery on supported platforms | Vibekord only |
| Stream viewing | Voice grid, pause, fullscreen and picture-in-picture | Immersive multi-stream fullscreen, stage layout and controls for hiding paused streams | Extended |
| Playback volume | Standard user and stream playback controls | Independent user and stream volume with amplification up to 200% | Extended |
| WebRTC bandwidth limits | Server receive-side cap, 30 Mbps by default | Independent receive and send caps, with both caps disabled by default on new configurations | Extended |
| GPU and media diagnostics | Desktop GPU toggle and baseline statistics | GPU feature diagnostics, software-rendering warnings and encoder/decoder details where exposed | Extended |
| Stream and resource benchmarks | Baseline diagnostics | Local synthetic WebRTC comparisons, quality estimates and capture/resource audit tools | Vibekord only |
| Noise suppression and echo cancellation | Browser processing, RNNoise and DTLN options | Local 48 kHz processing, DeepFilterNet3, RNNoise and browser processing, with active-engine and fallback diagnostics | Extended |
| Microphone dynamics | Browser processing and noise gate | Voice-activity gate, adjustable gain, adaptive gain, de-esser, compressor, limiter and clipping indication | Extended |
| Microphone EQ and profiles | Baseline microphone controls | Interactive ten-band EQ, vocal presets, per-device profiles and profile import/export | Vibekord only |
| Microphone test | Input testing and levels | Processed local listening test, A/B comparison, gain/gate calibration and DSP diagnostics | Extended |
| Offline desktop media settings | Per-client media settings | Desktop-wide voice, camera and streaming settings, local device choices and versioned backups | Extended |
| Compatibility bridge | Baseline desktop bridge and media protocol | Baseline support plus optional negotiated capture and media-settings extensions | Extended |
| Performance optimizations | Upstream runtime | Deferred server/settings bundles, lower voice-indicator polling, streaming file hashing and cheaper server CPU sampling | Extended |
| Sender-side simulcast | Configurable multi-encoding streams | Vibekord senders use one encoding. Sharkord peers can still send simulcast | Replaced |
| DTLN microphone engine | Selectable engine | Removed from active capture. Legacy settings migrate to a supported mode | Replaced |
| Server and desktop updates | Upstream update feeds on supported deployments | Desktop installs verified Vibekord releases after confirmation where the package allows it. Automatic server updates are disabled | Changed |
| Published installers and images | Official Sharkord installers, server binaries and Docker images | Separate Vibekord identity with local builds and candidate artifacts | Changed |

Feature availability depends on the client, OS, permissions and hardware.
Native desktop capture and full Firefox audio acceptance have open tests.

Hardware acceleration depends on the platform, GPU, drivers, codec and negotiated profile. The server forwards encoded video. Viewers need a compatible decoder. Vibekord's single-encoding sender path coexists with upstream Sharkord simulcast.

## Capture engines

Chromium is available for browser and desktop sharing. Compatible desktop builds can also use the experimental managed OBS helper. Both use the same saved resolution, frame rate, codec and bitrate settings, subject to engine and server limits. Linux x64 AppImages bundle the OBS runtime for Wayland capture. The current native runtime targets Arch/CachyOS and needs compatible host graphics and media libraries. See the [native capture build instructions](apps/desktop/native/capture/README.md).

External OBS Studio can publish to the built-in WHIP endpoint as your own screen share in the current voice channel:

1. Join a voice channel with server-wide and channel-level screen sharing permission.
2. Go to **User Settings → Screen Sharing → External OBS / WHIP** and prepare a share.
3. Put the WHIP URL and one-time bearer token in **Settings → Stream → WHIP** in OBS. Generate a fresh token before reconnecting.
4. Start with one H.264 video stream and optional Opus audio. Stop in OBS or from the Vibekord controls. Leaving voice ends the share.

Use HTTPS remotely and keep bearer tokens private. To compare Chromium and OBS, see [Testing](docs/testing.md#streaming-quality).

## Build and run from source

Requirements: [Bun](https://bun.sh/) and a supported build environment. Commands below work in fish and other common shells.

```sh
git clone --branch vibekord-dev https://github.com/CuriousDeveloperuwu/vibekord.git
cd vibekord
bun install
bun run --filter 'client' build
bun run --filter '@sharkord/server' build
```

Server binaries are written to `apps/server/build/out/`:

| Platform | Binary |
| --- | --- |
| Linux x64 | `vibekord-linux-x64` |
| Linux arm64 | `vibekord-linux-arm64` |
| Windows x64 | `vibekord-windows-x64.exe` |
| macOS arm64 | `vibekord-macos-arm64` |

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
    ./apps/server/build/out/vibekord-linux-x64
```

Open [http://localhost:4991](http://localhost:4991) in your browser or add that address to the desktop client. This example creates a fresh data directory; reuse the printed path for a persistent test instance. The chosen ports must be free.

> [!IMPORTANT]
> On first launch, the server prints an owner secret token. It grants owner access and is also used to sign sessions and file URLs. Keep it private and store it securely. Never commit your server data, database, test data or credentials.

For a remote deployment, the default HTTP/API port is `4991/tcp`, and the default WebRTC port is `40000/tcp` and `40000/udp`. Direct connections of [shared services](docs/shared-services.md) also use `40001/udp`. Configure the announced address and trusted reverse proxy correctly for your network. Do not point an experimental build at live production data without a verified backup and rollback plan.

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

The desktop app ships its own copy of the web client. Turn off **Use the Vibekord interface everywhere** in the settings to load the one a server delivers instead.

Packaged desktop clients look for newer Vibekord releases on GitHub and offer release candidates if you allow them. Writable AppImages, NSIS installs and the Arch package can download and install a verified update after you confirm it. The Arch package uses `pacman`, so the system asks for your password. Other packages open the release page.

Use the source build for this development branch. Official Sharkord release binaries, Docker images and installers are upstream products, not Vibekord builds. The [upstream documentation](https://sharkord.com/docs) is useful for general configuration, but its release instructions and automatic updater workflow must not be assumed to publish or install Vibekord.

## Development and testing

```sh
bun run magic
bun run test
```

Use the root `bun run test` command rather than a single root `bun test`. For server-only tests, use `bun run --filter '@sharkord/server' test`. Make sure the configured test WebRTC port range is not occupied by another application.

The [development guide](DEVELOPMENT.md) covers setup, test data and release builds.

## Voice, audio and game streaming

- **Microphone processing.** Local 48 kHz processing includes noise suppression, gain, ten-band vocal EQ, a de-esser, compression, a limiter and a noise gate. The processed microphone test and diagnostics show the active engine, sample rate and fallback when available.
- **Desktop media settings.** Open the gear on the desktop server rail to configure voice, camera and streaming before connecting to a server. Settings save locally. Saved EQ profiles can be assigned to a microphone and exported in a media backup. Compatible clients receive active settings through the desktop bridge after media permission.
- **Quick Stream.** A configurable hotkey starts or stops a game stream in the active voice session. It uses your saved streaming settings. Local game detection and League of Legends capture follow depend on platform support and capture consent. Game detection stays on the device.

## Sharkord compatibility

The desktop app uses its own interface on Vibekord and supported Sharkord servers, see [Bundled client](docs/bundled-client.md). To play on a game server that a friend runs at home, see [Shared services](docs/shared-services.md). Core chat and media use the upstream protocol, with optional negotiated extensions for Vibekord features.

## Roadmap

The [roadmap](ROADMAP.md) lists what works, what still has to be checked and the known problems.

## License and credits

Vibekord is based on [Sharkord](https://github.com/Sharkord/sharkord). The original project and its contributors deserve credit for the communication platform, architecture and inherited features. This fork retains the MIT license and original copyright notice in [LICENSE](LICENSE).

[OBS Studio](https://github.com/obsproject/obs-studio) is a separate open-source project under the GPL. External OBS/WHIP does not require bundling `libobs`; the managed native capture helper links `libobs`, and experimental desktop packages may include a staged OBS runtime. Review the exact runtime, modules, third-party notices and corresponding source obligations before distributing such packages.

[Third-party parts](docs/third-party.md) lists what Vibekord ships, where it comes from and which license checks are open.

Built with [Bun](https://bun.sh), [tRPC](https://trpc.io), [mediasoup](https://mediasoup.org), [Drizzle ORM](https://orm.drizzle.team), [React](https://react.dev), [Radix UI](https://www.radix-ui.com), [shadcn/ui](https://ui.shadcn.com) and [Tailwind CSS](https://tailwindcss.com).

Support the original Sharkord project on [Ko-fi](https://ko-fi.com/B0B71U3476).
