# 0076 — Architecture audit and baseline

Status: Prepared; preliminary repository inspection and executable baseline
capture, not a completed full-code audit or release sign-off. Reference inspected:
`1afae36aec70b865fc252e3f9a0bc0e77ac5ae79` (`vibekord-dev`). Recompute the
baseline after integrating and committing 0070 and 0072–0075 plus this patch.
The inspected remote contained 0071/0071a, but not the 0070 implementation or
0072–0075. Verify the actual checkout; do not assume locally prepared patches
were committed. Do not reapply a patch already integrated by Codex.

## Observed repository structure

The GitHub recursive tree was not truncated and listed 1,759 blobs. This is a
revision-specific count, not the current workspace's test count or lines of code.

| Area | Tracked blobs | Responsibility / initial review entry points |
| --- | ---: | --- |
| `apps/client` | 731 | React/Vite, Redux state, tRPC connection, UI, browser media; `src/main.tsx`, `src/lib/trpc.ts`, `src/features/server/`, `src/components/voice-provider/`, `src/helpers/audio-worklet/` |
| `apps/server` | 580 | Bun/tRPC, HTTP, SQLite/Drizzle, SFU, permissions, plugins; `src/index.ts`, `src/routers/`, `src/http/`, `src/db/`, `src/runtimes/`, `src/plugins/` |
| `apps/desktop` | 193 | Electron shell, isolated server views, preload/IPC, settings, hotkeys, audio and native OBS helper; `src/main/index.ts`, `src/main/views/server-views.ts`, `src/preload/`, `src/main/screen-share/`, `native/capture/` |
| `packages/shared` | 76 | Shared protocol, domain types, validation and settings; `src/desktop.ts`, `src/vibekord-protocol.ts` |
| `packages/ui` | 64 | Shared UI components |
| `packages/plugin-sdk` | 9 | Plugin API, both server and client exports |
| `packages/e2e` | 33 | Playwright, test fixtures and isolated seeded database |
| `packages/scripts` | 20 | Developer scripts and diagnostic tools |
| Remaining repository | 53 | CI, release, packaging/build files, docs, lockfile, project rules and other root files |

The 45 committed SQL migrations (0000–0044) are a compatibility contract, not
cleanup candidates. The `@sharkord/*` workspace and SDK names must not be blindly
renamed as part of branding cleanup. The inspected package manifests specify
mediasoup 3.32.2, mediasoup-client ^3.26.0 and Electron ^44.10.2. These are
manifest declarations, not proof of installed runtime versions or hardware support.

### Architectural boundaries to preserve

- Browser → tRPC/HTTP → server routes → domain helpers → DB queries/mutations
  and publishers; realtime subscriptions deliver authoritative server state.
  Voice runtime state and mediasoup transports are not persistent database state.
- Browser media capture → microphone DSP / screen capture → producer → mediasoup
  router → remote consumer → playback. Native OBS → local helper/WHIP relay →
  existing SFU; no new HEVC path or replacement SFU. 0066/0070 validate decoded
  audio rather than merely SDP channels; 0071 measures actual performance.
- Optional `vibekordOffer` on the existing handshake/join, socket-local negotiated
  capabilities, baseline Sharkord behavior when absent or invalid; never treat
  capability as authentication or permission. Mixed rooms and version-skewed
  sessions remain supported and must be tested.
- Desktop loads the server's own client in an isolated partition. Main, preload,
  trusted shell and untrusted remote views are distinct trust boundaries. Preserve
  legacy bridge v1 and current v2 paths, local device identifiers, explicit source
  consent, capture owner leases and ordinary Chromium fallback.
- Persistence includes SQLite migration history, user uploads, plugin data,
  desktop `servers.json`, browser preferences and global media version migration.
  Verify existing profiles and rollback/forward migration on **copies** only.
- Build/release includes server binary and bundled interface, desktop installers,
  native OBS staging, model/WASM assets, Docker, Flake, CI and updater identity.
  Do not publish during the audit. Preserve GPL and upstream attribution.

## Initial findings and review queue

These are source observations or hypotheses for the indicated phases. They are
not proof of a runtime defect, a completed vulnerability audit, or permission to
remove anything. Reproduce in the actual integrated checkout before changes.

| ID | Source / observed evidence | Follow-up |
| --- | --- | --- |
| A76-01 | Remote tree did not contain `docs/audio-e2e-0070.md` or the expected E2E audio test. The 0070 roadmap row was unmarked. | Resolve integration state before baseline, execute 0070 and document results; check 0072–0075 too. |
| A76-02 | `.github/workflows/ci.yml` push filter is `[main, development]`, not `vibekord-dev`. | 0086: verify actual workflow coverage for the fork branch and PRs. |
| A76-03 | `.github/workflows/desktop-release.yml` publish job still sets `REPO: Sharkord/sharkord-desktop`, while `apps/desktop/electron-builder.yml` points at `CuriousDeveloperuwu/vibekord`; `DEVELOPMENT.md` describes the upstream release target. | 0086/0087: reconcile build, updater, tag, artifact and repository identity without changing upstream-compatible protocol or existing user data. No publish until fixed/reviewed. |
| A76-04 | `apps/client/public/dtln/dtln-processor.js` is still tracked (3,938,061 bytes); the legacy enum/migration remains in device settings. | 0078/0082: prove all direct/dynamic/worker/model paths inactive, preserve migration, compare asset sizes and license/source obligations before deletion. |
| A76-05 | `apps/server/src/http/interface.ts` sends `Content-Security-Policy-Report-Only`. The source explicitly describes it as non-enforcing. | 0084: audit actual attack surface, plugin/worker/media requirements and deployment CSP; do not blindly enforce a policy that breaks supported plugins. |
| A76-06 | `apps/client/src/features/server/actions.ts:joinServer` awaits a join, updates subscriptions and initial state, then confirms the guarded handshake, and later awaits plugin component loading. The capability module rejects stale attempts, but that alone does not establish that surrounding asynchronous state updates are guarded. | 0079/0081: reproduce disconnect/reconnect/overlapping joins, including stale plugin completions; add tests before a fix. |
| A76-07 | `apps/client/src/components/voice-provider/index.tsx` (64,210 bytes), `apps/desktop/src/main/views/server-views.ts` (39,756), `apps/desktop/native/capture/src/capture-smoke.cpp` (36,012), `apps/server/src/runtimes/voice.ts` (34,119) are large production orchestration files. | 0079/0080: map ownership, entry/exit paths and cleanup; split only where it reduces coupled responsibility. Size alone is not a refactor mandate. |
| A76-08 | `knip.json` configures client/server/desktop/shared/UI; it is not evidence that native files, plugin SDK exports, runtime-loaded plugins, migrations, public assets or all script/E2E entrypoints are unreachable. | 0077/0078: use Knip as advisory output only; verify dynamic and cross-platform reachability independently. |
| A76-09 | `packages/scripts/package.json` has no `test` script; standalone Python, Node and C++ diagnostics are not automatically proven by a successful root workspace test. | 0086: inventory all separate gates, verify coverage and wire appropriate CI checks. |

## Capture the actual local baseline

1. Read `AGENTS.md`, `CONTRIBUTING.md`, `DEVELOPMENT.md`, `ROADMAP.md`, and the
   code for every workspace. Inspect `git status` and local diffs; preserve
   user changes. Record the pinned Sharkord reference from 0074, plus all
   actually integrated commits. Confirm the Phase 5 evidence and remaining
   hardware blockers. Do not run `seed:mock` or wipe any existing data.
2. Use a fresh disposable checkout at the reviewed commit, not the live server
   directory, the user's desktop profile or a dirty worktree. No symlinked
   server/test data, copied `.env` files, production credentials or services.
   Install the repository's pinned Bun (CI uses 1.4.4), dependencies with
   `bun install --frozen-lockfile`, and required mediasoup/browser/native
   prerequisites per CI and platform docs. Do not update dependencies during
   baseline. Do not run tests with production configuration or publish tokens.
3. Run this read-only inventory from the repository root (Python 3.9+):

   ```fish
   set evidence (mktemp -d)
   python packages/scripts/src/audit-baseline.py > $evidence/inventory.json
   python packages/scripts/src/audit-baseline-test.py
   ```

   It reads Git's committed tree (path, mode, object ID and blob bytes), counts
   per workspace, lists test-file candidates and manifest dependency names/script
   names. A dirty flag is explicit: local changes are not silently included in
   HEAD evidence. It does not collect file contents except committed package
   manifests, untracked names, environment values or test data. Counts are not
   coverage, installed dependency versions, actual output sizes or audit results.

4. In the clean disposable checkout, with test services stopped and ports free,
   run the fixed baseline gate commands and retain actual exit codes, durations
   and separate logs. The output directory must be new and outside the checkout:

   ```fish
   python packages/scripts/src/audit-baseline.py --run-gates-in-disposable-checkout $evidence/gates --include-e2e
   ```

   The runner does not install dependencies, auto-fix, seed production data,
   run release jobs or modify tracked files intentionally. It refuses dirty
   checkouts, existing known server/test directories or redirected workspaces,
   and stops launching further commands if Git changes during the run. These
   checks are safeguards, not a sandbox: execute only trusted code in a
   disposable environment with no production credentials. E2E is explicit
   because the existing seeder and teardown delete `packages/e2e/e2e-data`.
   Without `--include-e2e`, the E2E gate is **not-run**, not passed. A missing Bun
   marks gates blocked. A failed gate does not hide the other gate results.
   Inspect `baseline.json` and each log; the exit code is nonzero if any gate
   is failed, blocked, skipped, or the tree changed. Interruptions leave the
   latest report and partial log; no background completion is assumed. The
   runner does not impose a time limit on the local build/test commands.

### Baseline gate checklist

| Gate | Exact command and cwd | Expected evidence |
| --- | --- | --- |
| Format | root: `bun run format:check` | No automatic formatting in the baseline |
| Lint | root: `bun run lint` | Exit and actual warnings/errors |
| Types | root: `bun run check-types` | All workspaces |
| Tests | root: `bun run test` | Pass/fail/skip totals per workspace; never plain root `bun test` |
| Migrations | `apps/server`: `bun run db:check` | Journal/schema check |
| Server/client build | `apps/server`: `bun run build` | Bundled UI and server binaries; no version bump or release |
| Desktop build | `apps/desktop`: `bun run build` | Electron build, not a platform installer proof |
| E2E | root: `bun run test:e2e` | Actual browser application tests, seeded disposable DB |

Additional required evidence, **not automatically included in the eight gates**:

- 0059–0075 diagnostic tests and real measurements: Node Opus/streaming/DSP,
  Python resource and packaging audits, native CMake/CTest and real GPU helper,
  E2E audio, mixed-browser/client/server matrix, permissions and soak/reconnect.
  Use each patch's documented commands; check which are actually present.
- Windows and Linux test package workflows and installed runtime checks;
  macOS/legacy desktop behavior, relevant GPU/driver combinations and real
  capture/audio device tests. An Electron build alone is not packaging proof.
- `bun run knip` and `bun run knip:production` advisory output, dependency graph,
  installed tool versions, platform/driver/browser versions, build sizes and
  before/after 0069/0071 measurements. Keep findings separate from pass/fail.
- Phase 5 outstanding cases and the upstream reference/mixed-room parity
  evidence. Record actual passed, failed, skipped, blocked and not-run cases.

For every result record the reviewed commit, OS/browser/driver/hardware,
command, fixture/seed, logs and reason for missing coverage. Keep raw logs
local: they may contain host paths, connection information or test data.
Publish only sanitized summaries. A green `baseline_passed` means only those
eight automated gates at that commit, **not** release acceptance.

## Codex execution contract for 0077–0089

0076 is a baseline and architecture review; 0077 is the detailed feature and
call-path inventory. Use the complete tracked inventory to assign every
workspace, test, migration, asset, CI/package/updater and documentation area to
an audit owner/status; do not limit scope to audio. Record each reviewed area,
entrypoints, data/trust boundaries, dependencies, tests, findings and any
unreviewed paths. Do not mark the full source review complete from directory
counts or spot checks. For each feature in 0077 map upstream/fork behavior,
settings, API/IPC/protocol, permissions and persistence, implementation and
existing/new tests, including mixed rooms and handshake-free compatibility.

Then use 0078–0087 for small evidence-backed fixes or refactors, keeping
feature behavior, settings, migrations, SDK APIs and Sharkord compatibility.
Check dynamic imports, plugin use, worker loads, platform-specific paths,
public exports, packaging and migrations before deleting code. Baseline
failures need a reproducible issue and explicit disposition; never hide a
failure by weakening tests. Use targeted tests after each change, full gates
and Phase 5 acceptance at 0088, and explicit release review at 0089.

## Evidence available for this patch

Remote Git tree, selected architecture and build sources and project rules were
inspected at the pinned revision. The baseline tool's tests use synthetic Git
repositories and fake gate processes; they exercise actual Git inventory,
refusal paths and recording of blocked/failed/passed commands. They do not
execute the real application build. The full local repository review, Bun
baseline, all platform checks and current integrated-commit inventory remain
pending until run in the actual checkout. No production code, protocol,
dependencies, feature defaults or release configuration changed in 0076.
