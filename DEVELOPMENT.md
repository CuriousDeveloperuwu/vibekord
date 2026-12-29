# Development

## Requirements

- [Bun](https://bun.sh/) 1.4.4 (match CI and the lockfile)
- Python 3.12 and Node.js 22 for the standalone audit/test suites
- For native capture, the tools listed in the [capture README](apps/desktop/native/capture/README.md)
- [Tmux](https://github.com/tmux/tmux) (optional)

## Setup

1. Clone the repository.
2. Run `bun install --frozen-lockfile`.
3. Start the app:
   - With tmux: `./start.sh`
   - Without tmux: run `bun dev` in both `apps/client` and `apps/server`

Development data is stored in `apps/server/data`, including the database and uploaded files.
Use a separate disposable checkout and data directory for tests. Never delete or
seed an existing server data directory or desktop profile. Back up real data
before testing migrations on copies.

## Desktop app

`apps/desktop` is an Electron shell with a server rail. Every server has its own isolated
session. The app uses its own copy of the web client on supported servers, see
[Bundled client](docs/bundled-client.md).

```bash
cd apps/desktop
bun dev
```

Servers added in the app are stored in the Electron user data folder as `servers.json`. If
Electron says it failed to install, run `node install.js` inside its package folder to
download the binary.

### Versions and releases

The desktop app has its own version in `apps/desktop/package.json`. A server release does
not touch it, and a desktop release does not touch the server's.

The **Server Release Candidate** and **Desktop Release Candidate** workflows build and check
all packages and upload them as artifacts. They do not publish, tag or commit anything, so a
release is created by hand from verified artifacts. **Publish Development Image** is
different: it pushes the `vibekord:dev` image.

Before a release, go through the [release acceptance](ROADMAP.md#release-acceptance) and
[Third-party parts](docs/third-party.md). Never point the updater or a workflow at the
upstream repository.

The desktop bridge supports older versions, and clients it does not know get the plain
website. Look at `packages/shared/src/desktop.ts` before changing it, and test old and new
clients together.

## Mock data

Only in a disposable development checkout with no real data, stop the dev
server and run:

```bash
cd apps/server
bun run seed:mock
```

It **wipes `apps/server/data`** and rebuilds it: users, roles, categories, text and voice
channels, a private channel, messages spread over weeks with replies, threads, reactions and
pins, plus a few direct messages. Log in as `admin` with `password123`; every mock user shares
that password, and `useToken("dev")` still claims ownership.

It also creates a `#counting` channel holding 10,000 messages numbered `0` to `9999`, oldest
first, so scrolling, pagination and jump-to-message can be checked against a message that says
exactly where you are. Authors and timestamps alternate between runs of the same person seconds
apart, which the client draws as one group, and switches or longer gaps, which it draws
separately.

`--size small|medium|large` changes the volume (large is 25k messages, for pagination and
search), `--seed <number>` changes the cast, and `--counting <n>` resizes the numbered channel
(`0` skips it). The same seed always produces the same server.

## Testing

From the repository root, run the workspace test suite:

```bash
bun run test
```

Do not use plain `bun test` in the root. End-to-end, media, streaming and package checks are
in [Testing](docs/testing.md).
