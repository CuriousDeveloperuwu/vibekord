# Bundled client in the desktop app

Vibekord Desktop ships its own copy of the web client and uses it on every
supported server. Features that only need the client, such as stream cropping,
image enhancement, paused streams and grid fullscreen, therefore also work on
original Sharkord servers.

## How it works

- The page is still loaded from the server. Origin, logins, storage, uploads,
  single sign-on, WebSocket and plugins stay as they are, one partition per server.
- The main process blocks the server's `/assets/*`. The preload mounts the bundled
  client from `vibekord-client://` in the same page.
- `bun run build` in `apps/desktop` builds the client into `out/client`. Without
  that folder every server keeps its own interface.
- The setting "Use the Vibekord interface everywhere" turns it off.

The bundled client gets no additional desktop rights. Plugins still run in the
same page, so nothing may be exposed to it that a server must not reach.

## Server versions

`apps/client/src/lib/server-compatibility.ts` lists the supported protocols and
holds the differences between them. After the handshake, an unknown version or a
newer Vibekord server switches back to the interface of the server.

Before adding a version, compare the tRPC procedures and shared types with the
previous one and test the client against the original server. An unknown
subscription ends the session, so guard new ones with `isServerAtLeast`.

## Checked

Electron 44 on Linux against original Sharkord 0.0.34 and 0.0.35 servers: login,
reload, messages, pinning, upload, voice in both directions, DeepFilterNet and a
stream from the original client. Also an unknown version, the disabled setting and
an enforced content security policy.

## Open

- Windows, macOS and packaged builds, single sign-on, admin settings on 0.0.34.
- The version is only known after signing in. An unsupported server asks to sign in
  again after switching.
- Native OBS sharing over WHIP, minigames and fast ICE recovery need server support.
