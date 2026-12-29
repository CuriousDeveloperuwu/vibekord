<div align="center">
  <h1>Vibekord</h1>
  <p><strong>Your own place to talk, stream and play with friends.</strong></p>
  <p>Self-hosted voice, chat and game streaming. One server file, your data, your rules.</p>
  <p>Packed with features of its own, and still <a href="#works-with-sharkord">compatible with Sharkord</a>.</p>

[![Release](https://img.shields.io/github/v/release/CuriousDeveloperuwu/vibekord?include_prereleases)](https://github.com/CuriousDeveloperuwu/vibekord/releases)
[![License](https://img.shields.io/github/license/CuriousDeveloperuwu/vibekord)](LICENSE)

[Download](https://github.com/CuriousDeveloperuwu/vibekord/releases) •
[Get started](#get-started) •
[Roadmap](ROADMAP.md) •
[Plugin SDK](docs/plugin-sdk.md)

<img src="docs/images/shared-services.webp" alt="A Minecraft server shared through Vibekord, with the players in a garage" width="600">

</div>

> [!NOTE]
> Vibekord is experimental and only has release candidates so far. Back up your data folder
> before every update. What still has to be tested is in the [roadmap](ROADMAP.md).

## What makes it special

### Play on a friend's PC

- **Shared services:** start a Minecraft world or any other game server on your computer,
  and your friends join it through Vibekord. No open router port, no VPN.
- **Private by default:** the traffic is encrypted between the two desktop apps, and the
  server hides your IP address. If you both agree, you can connect directly for a lower ping.
- **One click next time:** Vibekord recognizes common games and remembers what you shared.
  The list of your programs never leaves your computer.
- **Made for Minecraft:** Vibekord announces your friend's world to your game, so it can show up
  in the multiplayer menu.

[More about shared services](docs/shared-services.md)

### Streams made for games

- **Up to 4K, 240 fps and 100 Mbit/s,** as far as your hardware and connection allow. The
  server sets no bitrate limit unless you want one.
- **OBS built in:** on Windows and on Linux with Wayland, the desktop app can capture with the
  engine of OBS and encode H.264 or AV1 on your graphics card. You do not have to install OBS.
- **Your own OBS works too:** stream from OBS Studio straight into your voice channel over WHIP.
- **Quick Stream:** one hotkey finds your game and starts or stops the stream.
- **Switch while live:** change the window or screen, and nobody has to rejoin.
- **Only the sound you want:** share the sound of one game without the voices of your call.
- **League of Legends:** the stream follows you from the client into the match and back.

[More about streaming](docs/streaming.md)

### Watch it your way

- **Several streams at once** in fullscreen, in a stage layout or in their own window.
- **Instant replay:** go back up to five minutes and save up to a minute as a clip.
- **Sharper picture:** upscaling with FSR and NIS, sharpening, and black bars cut away.
- **Volume up to 200%,** separately for a person and their stream.

### Sound like you mean it

- **AI noise suppression** with DeepFilterNet3 or RNNoise, right on your computer.
- **A small studio:** ten-band EQ, compressor, de-esser, limiter, automatic gain and noise gate.
- **Hear yourself first:** test your processed voice and compare it with the original.
- **A profile for every microphone,** to export and take with you.
- **Stereo and up to 320 kbit/s** for music and good microphones.

### Games and tools inside your server

- **Plugins as real apps:** rooms, workers, their own windows and mouse capture. Enough for
  a multiplayer game right next to your chat.
- **Pop them out:** plugin pages can move to a window of their own and keep running.
- **Minigames in the call:** rock paper scissors and coin flips between two people.

[Build your own plugin](docs/plugin-sdk.md)

### Made to feel like yours

- **One app for all your servers:** themes, hotkeys, microphone and stream settings are set
  once and work everywhere, even before you connect.
- **Invisible mode:** be there without anyone seeing you online. Coming with the next release.
- **Eight themes, your own sounds** with a volume for each, and nine languages.
- **A real phone layout** in the browser, for calls, chat and plugins.

### And everything you expect

Text channels, threads, direct messages, reactions, search, video calls, custom emoji, file
uploads, invites, roles and permissions, moderation, push-to-talk and single sign-on.

Some features need the desktop app, a certain system or graphics card. The
[roadmap](ROADMAP.md) names what has not been tested everywhere yet.

## Works with Sharkord

Vibekord grew out of [Sharkord](https://github.com/Sharkord/sharkord) and still speaks its
language. All the features above come on top, so nobody has to switch at the same time:

- **Your friends keep their app:** Sharkord apps can join a Vibekord server.
- **Your app works there too:** Vibekord Desktop connects to Sharkord servers and brings its
  themes, noise suppression and sharper picture along.
- **Plugins carry over:** plugins made for Sharkord's plugin SDK v2 and v3 load in Vibekord.
- **Bring your server:** Vibekord uses the same data formats. Try it with a
  [copy of your data](docs/hosting.md#coming-from-sharkord) first.

Features that need both sides, such as shared services, need a Vibekord server and the
Vibekord app. [How it fits together](docs/bundled-client.md)

## Get started

### 1. Start a server

Download the file for your system from the
[releases](https://github.com/CuriousDeveloperuwu/vibekord/releases):

| System | File |
| --- | --- |
| Linux x64 | `vibekord-linux-x64` |
| Linux arm64 | `vibekord-linux-arm64` |
| Windows x64 | `vibekord-windows-x64.exe` |
| macOS (Apple silicon) | `vibekord-macos-arm64` |

On Linux:

```sh
chmod +x vibekord-linux-x64
./vibekord-linux-x64
```

Then open [http://localhost:4991](http://localhost:4991).

> [!IMPORTANT]
> The first start prints a secret token. It makes you the owner, and the server signs all
> logins with it. Keep it safe and never share it.

To let your friends in, open `40000/udp` and `40000/tcp` and put `4991/tcp` behind a reverse
proxy with HTTPS. All ports and settings are in [Hosting](docs/hosting.md).

### 2. Get the app

It works in the browser. The desktop app adds shared services, OBS capture, global hotkeys
and more. It is in the same [releases](https://github.com/CuriousDeveloperuwu/vibekord/releases):

| System | File |
| --- | --- |
| Windows | `.exe` or `.msi` |
| Arch Linux, CachyOS | `.pkg.tar.zst` |
| Other Linux | `.AppImage` |
| macOS | `.dmg`, `arm64` for Apple silicon and `x64` for Intel |

The installers are not signed yet, so Windows and macOS warn you before the first start.

## Build it yourself

You need [Bun](https://bun.sh/) 1.4.4.

```sh
git clone --branch v0.0.35-rc.6 https://github.com/CuriousDeveloperuwu/vibekord.git
cd vibekord
bun install
bun run --filter 'client' build
bun run --filter '@sharkord/server' build
```

The server files are in `apps/server/build/out/`. The [development guide](DEVELOPMENT.md)
covers the desktop app, tests and releases.

## Credits

Vibekord started as a fork of [Sharkord](https://github.com/Sharkord/sharkord) and is
developed independently, with a lot of help from AI. Thank you to everyone who built the
foundation. If you like it, [support the original project](https://ko-fi.com/B0B71U3476) too.

MIT licensed, see [LICENSE](LICENSE). The built-in capture uses
[OBS Studio](https://github.com/obsproject/obs-studio), which is under the GPL. All parts and
their licenses are in [Third-party parts](docs/third-party.md).

Built with [Bun](https://bun.sh), [mediasoup](https://mediasoup.org), [React](https://react.dev),
[tRPC](https://trpc.io), [Drizzle ORM](https://orm.drizzle.team),
[Radix UI](https://www.radix-ui.com), [shadcn/ui](https://ui.shadcn.com) and
[Tailwind CSS](https://tailwindcss.com).
