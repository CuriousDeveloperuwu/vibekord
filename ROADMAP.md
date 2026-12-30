# Vibekord roadmap

What works, what still has to be checked, and what comes next. Changes per version are
in the [releases](https://github.com/CuriousDeveloperuwu/vibekord/releases), the history
of a decision is in Git. How to run the checks is in [Testing](docs/testing.md).

Keep this file short: update a line when its status changes, do not add a report per change.

## Status

| | |
| --- | --- |
| Current release | [v0.0.35-rc.7](https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.35-rc.7), an experimental candidate |
| Upstream baseline | Sharkord Desktop 0.1.5 and web/server 0.0.35 |
| Automated checks | Unit tests, Chromium E2E, package and audit checks run in CI |
| Before a stable release | Real hardware, Windows and macOS packages, Firefox audio, security and license review, see [Release acceptance](#release-acceptance) |

## Compatibility

Every combination of Sharkord and Vibekord clients and servers has to keep working.

- The upstream protocol works without a Vibekord handshake. Fork features are optional,
  versioned and negotiated, and never replace a permission check.
- The desktop bridge accepts older versions and falls back to the plain website.
- Vibekord sends one video encoding. Simulcast from Sharkord peers has to stay usable.
- Keep `@sharkord/*` packages, `SHARKORD_*` variables, data paths, migrations and the
  deep-link scheme. Do not add fork migrations to the Drizzle journal.
- Preserve the features, routes and SDK names in
  [`feature-inventory.json`](packages/scripts/src/feature-inventory.json).

## Features and open checks

### Voice and microphone

Local 48 kHz processing with DeepFilterNet3, RNNoise or the browser, EQ, dynamics, gate,
profiles and a processed test. Stereo input, selectable bitrates, and voice that recovers
after an interruption.

- [ ] Real microphones, hotplug, output routing and speech quality under load
- [ ] Voice recovery in Firefox and across real network changes
- [ ] Dereverberation with real recordings

### Sending streams

Chromium sharing, the managed OBS helper and external OBS through WHIP share one set of
quality settings. Quick Stream, League follow and switching the source while live, see
[Streaming](docs/streaming.md). The OBS bitrate backs off on sustained loss or
delay and remembers for one to five minutes where the uplink was full.

- [ ] Windows system audio without Vibekord's own sound: written, not compiled or run yet
- [ ] The new OBS bitrate control on a real limited uplink, so far only simulated
- [ ] NVENC, QSV, AMF and VA-API at a steady 60 fps, `--compare-nvenc` under game load
- [ ] Capture, audio isolation and source switches on real Windows and Wayland systems
- [ ] HDR to SDR, mixed-DPI displays, window restart and portal closure
- [ ] Quick Stream and League with real games

### Watching streams

Focus, fullscreen, picture-in-picture, replay clips, and
[cropping and enhancement](docs/streaming.md#cropping-and-enhancement). The whole call can move into its
own window, with the same controls as in the channel and its own fullscreen. Chrome does not
allow fullscreen there, so the grid fills the window instead. Streams keep running there and in picture-in-picture while you use another
channel or a plugin. NVIDIA decoding on Linux is an opt-in desktop setting.

- [ ] Whether drawing enhanced streams on the main thread costs smoothness, then move it to a worker
- [ ] NVIDIA decoding in the packaged app, checked so far with Electron 43
- [ ] The voice window on Windows and macOS. Wayland does not let an app stay on top
- [ ] Replay with several buffers. Recording encoded frames would avoid the second encode

### Desktop app

One interface for every server, see [Bundled client](docs/bundled-client.md), shared
settings that work offline, verified updates and local
[diagnostic reports](docs/diagnostic-reports.md).

- [ ] Installing, updating and rolling back on Windows, macOS, AppImage and Arch
- [ ] Privacy filter and matching client and server logs in an exported report
- [ ] A shared profile and custom colors

### Presence

People can make themselves invisible in their own profile. The server then tells everyone,
also Sharkord clients and plugins, that they are offline, and hides that they are typing.
They still show up in voice channels, plugin pages and shared services they use, and in the
sessions and logs for admins. Covered by `invisible.test.ts` and `invisible.pw.ts`.

### Phones

A phone layout for the web client, see [Phone browser](docs/mobile-web.md).

- [ ] Real iPhones and Android devices, and voice in the background

### Plugins

Rooms, workers, dependencies, background pages and mouse capture, see the
[plugin SDK](docs/plugin-sdk.md). Hidden pages are muted by default and fullscreen can
always be left, except while an `iframe`, `video` or `canvas` is itself in fullscreen.

Plugins can offer WebSocket services next to the server at `ws://localhost` through the
desktop app, see [Tunnels](docs/plugin-sdk.md#tunnels). The server, the ports and mixed
versions are covered by tests.

A plugin page can move into a window of its own, several at once and next to the voice
window, see [Windows](docs/plugin-sdk.md#windows). A page with `moveLive` keeps running
while it moves there and back, covered by `plugin-windows.pw.ts`.

- [ ] A real co-op game under load, plugin workers on Windows and macOS
- [ ] Plugin windows on Windows and macOS, checked so far in Chromium and the app on Linux
- [ ] Tunnels in the packaged app on Windows and Linux, and behind a TLS reverse proxy

### Shared services

People share a local program, such as a game server, with others through the server,
encrypted between their desktop apps, see [Shared services](docs/shared-services.md).
Off by default. The whole way was run with two real apps on Linux. Saved services,
recognized games, icons and notifications are covered by tests, the view by
`shared-services.pw.ts`.

- [ ] Icons with a real SteamGridDB key, checked so far against a copy of its answers
- [ ] Minecraft and a UDP game over the internet, ping and load on the server
- [ ] The packaged app on Windows and macOS, and behind a TLS reverse proxy
- [ ] Direct connections between two networks with UDP port 40001 open, checked so far with two apps
      on one computer, also changing over and losing the connection during a transfer
- [ ] A connected world in the multiplayer menu of Minecraft, checked so far with its Java on
      Linux but without the game. Worlds opened to LAN are recognized by their command
- [ ] The person sharing changes everyone over between server and direct, covered by tests
- [ ] A code that both people compare, so that a manipulated server is noticed

## Known problems

- One report of a whole screen shared with OBS on Linux without sound. Capture from
  PipeWire works in tests with EasyEffects, so the cause is open. `obs.log` now shows
  the peak of the captured sound every five seconds.
- Firefox receives no usable mono audio in the test setup, also between two Sharkord peers.
  It is open whether the browser, the test or the app causes it.
- With more than about 2% random packet loss the OBS bitrate still falls to its minimum.
- A viewer with a slow download gets every stream at full rate, and their voice suffers
  with it. Vibekord streams have no lower quality to switch to.

## Performance

Measure before and after on the same machine. Open questions:

- Microphone processing can cross two audio contexts.
- Hidden server views keep their memory. Compare one, three and five servers.
- Long chats are not virtualized.
- Voice routers exist for unused channels, statistics are collected for all rooms.
- Ping of the person sharing with OBS. One report of 15 ms more at about 10 Mbit/s. OBS sent
  every frame as one burst, the helper now spreads them. At 10 Mbit/s on a simulated 20 Mbit/s
  uplink the worst ping fell from 62 to 9 ms. Still to confirm on the reported connection.
- Frame copies, latency and GPU use of Chromium compared with OBS.

## Security

- The content security policy only reports. Enforcing it needs tests with worklets, WASM,
  media and plugins.
- Sessions and file links share one signing key. Separate keys need a migration.
- Plugins are trusted code of the administrator. Origin and resource limits are partial.
- Test revoked tokens, lost permissions, kicks and bans against running streams, files and
  the Electron bridge.
- Work through the open npm and image advisories before a stable release.
- Automatic server updates stay off until there is a signed feed with a tested rollback.

## Release acceptance

- [ ] Format, lint, types, unit tests, migrations, builds and E2E pass on the exact revision
- [ ] Mixed Sharkord and Vibekord rooms in both directions, also with an older desktop app
- [ ] A 60-minute call with ten reconnects, without growing memory or leftover tracks
- [ ] Every package installed, updated and rolled back with copied data
- [ ] [Third-party notices](docs/third-party.md) complete for what is shipped
- [ ] All nine languages, keyboard, screen reader and 200% zoom
- [ ] Failed or missing checks are named in the release notes
