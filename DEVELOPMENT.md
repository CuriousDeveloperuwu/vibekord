# Development

## Requirements

- [Bun](https://bun.sh/) 1.4.4 (match CI and the lockfile)
- Python 3.12 and Node.js 22 for the standalone audit/test suites
- Platform build prerequisites from the CI workflows and numbered capture docs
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

`apps/desktop` is an Electron shell with a server rail. Each server is loaded from its own
host in an isolated session, so it always runs the client version that server ships.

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

After integrating 0086, **Desktop Release** and **Manual Release** are candidate-only
workflows in [CuriousDeveloperuwu/vibekord](https://github.com/CuriousDeveloperuwu/vibekord).
They build and validate artifacts without publishing GitHub Releases, pushing tags,
committing version bumps or publishing stable Docker images. CI artifacts are not
approved releases. Keep server and desktop version/channel identities distinct;
a temporary candidate version bump must be reconciled with the exact source
commit before publication. The development-image workflow can publish the fork's
`vibekord:dev` image and is not a no-publication test gate.

Both automatic updater paths remain disabled until the fork's distinct release
feeds, integrity/authenticity, installation and rollback have been verified.
Never point the fork updater or release workflows at the upstream repository.
Keep the saved update preference and existing RPC response contract.

The desktop bridge supports legacy v1 and current v2 paths as documented in the
interop audit; incompatible clients must fall back to a plain website. Review
`packages/shared/src/desktop.ts` and actual client negotiation before changing
the bridge. Test old and new clients with their respective servers and shells.

For integration, remaining blockers, the complete regression matrix and the
release decision, start with the [0087 handover](docs/handover-0087.md) and
[0086 CI and packaging audit](docs/ci-release-0086.md). Do not publish a staged
OBS runtime before reviewing the [distribution audit](docs/distribution-audit-0082.md).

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

Do not substitute root `bun test` for the workspace command. Run format, lint,
type checks, migrations, client/server/desktop builds, standalone audit tests
and seeded E2E separately. See the [0087 handover](docs/handover-0087.md) for
the gate commands, fixture restrictions and evidence requirements.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on how to contribute to this project.
