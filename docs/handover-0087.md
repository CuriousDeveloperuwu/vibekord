# 0087 — Technical handover to Codex

**State on 2026-12-13: implementation patches prepared; integration and release acceptance remain open.**

Vibekord is a fork of Sharkord, with a compatible communication platform and a
separate desktop/streaming/audio enhancement layer. The goal of the remaining
work is a reliable, reproducible release candidate, not another feature cycle or
an architectural rewrite. This document is the entry point for 0088 (regression
and interoperability) and 0089 (release candidate). Read the linked evidence and
current source; this summary does not supersede `AGENTS.md`, `CONTRIBUTING.md`,
`DEVELOPMENT.md` or `ROADMAP.md`.

## 1. Source of truth and integration state

- Repository: `https://github.com/CuriousDeveloperuwu/vibekord`, branch
  `vibekord-dev`. On 2026-12-13 the remote branch was rechecked at
  `0689de00678f36070afcc903ed3654c2659d7b90` (tree
  `071d99a996045b24aadedc0dcfd7b200dc884b54`, commit "Integrate Vibekord patches
  0072 through 0079"). The remote still did not contain 0080–0086 at that check.
  The user's local branch may be ahead; its state is unknown here.
- Upstream compatibility reference from 0074/0077: Sharkord `development`,
  `fb4ad67b01ea4f5830f5803a6d9f0579cdd62f57`. Earlier 0049d/0058 evidence
  referenced `052f836235fe9128fbf896aea85db225ab731ab2`; do not merge those
  results into a new revision's test record. Record any newer upstream reference
  explicitly, and test the pinned reference as well.
- Versions in the reviewed lock/manifests include Bun 1.4.4 (CI), Electron
  44.10.2, mediasoup 3.32.2, and root/server/client version 0.0.33. Inspect
  actual installed versions and the separate desktop version on integration.
- Prepared patches 0080–0086 are separate unified diffs, intended to be applied
  in numerical order, not commits made by this assistant. 0087 is documentation
  only. The older `patch-0080.py` preparation script was superseded by the
  0080 Git patch; do not use it as an additional patch.
- Remote source reads via the GitHub connector succeeded. Attempts to create a
  branch/tree through the integration returned HTTP 403; local Git clone and
  ls-remote failed DNS resolution. Bun was absent in the preparation container.
  Source blobs or affected ranges were fetched and compared, and patch checks
  used reconstructed fixtures. These were not complete checkouts. No full
  integrated workspace test/build, hosted CI run or release was performed for
  0080–0087 in that environment. No claim is made about the user's local runs.

### Integrate without losing work

Inspect `git status --short`, `git log --oneline -20`, `git remote -v`, and
`git rev-parse HEAD`. Read local diffs and confirm each patch's actual content.
Use a separate disposable worktree/clone and preserve all user changes. Apply
only missing patches, one at a time; check before applying, inspect the diff,
resolve overlaps against the current source, test and commit each separately.
A reverse check is only an indicator of a matching postimage, not proof of a
complete integration. Never force-apply a patch or reset a user's worktree.
For example, from a clean checkout known to have 0080–0086 integrated (fish):

```fish
git apply --check ~/Downloads/0087-documentation-handover.patch
and git apply ~/Downloads/0087-documentation-handover.patch
git diff --check
git diff --stat
```

If the branch differs from the reference, review the actual changes rather
than overwriting newer fixes. Update the roadmap only after confirming the
actual revision and evidence. Keep the patch files and test results outside
of production data directories. SHA-256 values for the prepared inputs are in
[patch-inputs-0087.tsv](patch-inputs-0087.tsv); these identify files, not
signed provenance or proof that the patches were applied.

## 2. Architecture and compatibility boundaries

| Area | Responsibility and entry points | Invariants to preserve |
| --- | --- | --- |
| `apps/client` | React/Vite, Redux, `lib/trpc.ts`, `features/server`, voice provider, capture/worklets and UI | Authoritative realtime state; session-scoped asynchronous results; independent preview/call ownership; no unfiltered mic fallback when suppression is requested |
| `apps/server` | Bun, tRPC, HTTP, SQLite/Drizzle, `routers`, `http`, `db`, `runtimes/voice.ts`, `plugins` | Authentication and authorization remain server-side; DB migrations and API compatibility; mediasoup producers/consumers released with their owners |
| `apps/desktop` | Electron shell, partitioned server views, preload, IPC, `main/views`, `main/screen-share`, `native/capture` | Remote pages are not the trusted shell; explicit user consent, current frame/origin, capture leases; bridge v1/v2 and plain-web fallback |
| `packages/shared` | Domain types, settings, `src/desktop.ts`, `src/vibekord-protocol.ts` | Optional extension negotiation, validation, defaults, public types and wire shape |
| `packages/ui` | Common UI primitives | Inherited keyboard/focus/accessibility behavior and concise copy |
| `packages/plugin-sdk` | Server/client plugin exports and hooks | Public SDK/import names, dynamic entry points, authorization and plugin data |
| `packages/e2e`, `packages/scripts` | Seeded tests, benchmarks, audit reports, interop/stability harnesses | Disposable fixtures; diagnostic and synthetic results are not production acceptance |
| CI/build/native packaging | Workflows, Docker, Flake, server worker/interface, Electron artifacts, optional OBS staging | Exact reviewed source/version, separate platform identity, safe publication and notices |

Media: browser mic → capture constraints (browser AGC/AEC/NS as selected) →
worklet DSP/gate → producer → mediasoup router → remote consumer → playback.
Browser screen capture uses the ordinary Chromium path. Managed OBS uses the
local helper and WHIP relay into the existing SFU; external OBS/WHIP is distinct.
Preserve the current H.264/AV1/Opus behavior, stereo stream audio versus mono
mic policy, optional simulcast and single-encoding behavior. Do not equate
negotiated capability, requested codec or SDP channels with actual authorization,
encoder selection or decoded audio. Test the actual receiver signal.

`vibekordOffer` is optional on the existing handshake/join. Its validity and
negotiated capabilities are socket/session-local. Missing, malformed or
incompatible extension offers must preserve legacy Sharkord behavior without
inventing capabilities or weakening permissions. Keep native features gated.
Electron loads the client served by each configured server, not a single
bundled fork client. Test both product families in the real desktop shell.

Persisted data: existing SQL migration history, user uploads, plugin data,
`servers.json`, browser preferences, global media settings, OS device identifiers,
permissions, and token/session semantics. Keep `@sharkord/*` package/SDK names,
`SHARKORD_*` configuration, internal `sharkord-*` server binaries, Docker
entrypoint/data paths and legacy deep-link scheme where compatibility requires
it. Branding alone is not a migration plan. Preserve upstream MIT attribution.

See [architecture audit 0076](architecture-audit-0076.md),
[feature inventory 0077](feature-inventory-0077.md) and its
[machine-readable catalog](feature-inventory-0077.json). The latter covers 27
feature families; its structural checks do not prove all paths are used or
permitted. Review any new anchors introduced by 0080–0087.

## 3. What has been done and what is not yet proven

| Patch | Implemented/prepared scope | Evidence and remaining work |
| --- | --- | --- |
| 0059–0071a | Stream/DSP/GPU diagnostics, capture quality, adaptive streaming, League/Quick Stream, H.264/AV1, native encoder selection, Opus/browser audio | Read the numbered docs and functional audit in the roadmap. Do not infer platform/hardware coverage from synthetic results. |
| 0072–0075 | Windows/Linux package checks, browser/desktop interop, stability and reconnect harnesses | Present in integrated baseline; full hardware and long-duration acceptance still required. |
| 0076–0079 | Baseline/inventory, DTLN retirement with settings migration, capture resource ownership and teardown | Integrated remotely; the roadmap records structural checks and headless tests, not full acceptance. |
| [0080](modularization-0080.md) | Extract microphone capture hook, SFU codec policy, benchmark helpers and session permission registration | 8 isolated tests passed using Node adapter; full type/build and live lifecycle pending. No rewrite of native capture or complete runtime decomposition. |
| [0081](runtime-validation-0081.md) | Guard connection/join/plugin/file refresh completions; reject sparse capabilities; type Quick Stream profiles | 8 isolated tests passed; remaining subscription events, server duplicate joins, plugin side effects and mounted runtime paths open. |
| [0082](distribution-audit-0082.md) | Lockfile, DSP assets/WASM and installed/license/build inventory; correct OBS attribution | 12 Python tests passed; actual artifacts and legal/notice review open. No dependency removal or measured size reduction claimed. |
| [0083](performance-0083.md) | Bound overlapping stats polls, reduce server aggregation allocations, compare resource reports | 9 isolated TS + 7 Python tests passed; synthetic server aggregation benchmark only. Real CPU/RAM/GPU/FPS and leak data open. |
| [0084](security-privacy-0084.md) | Signed token validation, main-frame/shell IPC checks, active server capture picker, private atomic store writes, join log redaction | 10 isolated tests passed; network SSRF/DNS binding, full authorization, CSP and native permission tests open. |
| [0085](ui-copy-0085.md) | Localize OBS/WHIP/encoder and missing common strings in all nine locales, token expiry/status, accessible names, shared locale detection | 5 isolated TS + 5 Python tests passed; native-speaker review, full non-common namespaces, layout, keyboard/screen reader acceptance open. |
| [0086](ci-release-0086.md) | CI on fork branch, audit suites, package inventories, candidate-only release workflows and fork updater gating | 12 Python + 2 Node tests passed; syntax checks only for workflows; real runners, installers, signed feeds and distribution review open. |
| 0087 | This handover, development/release documentation and evidence/input index | Documentation only; patch check against reconstructed previous-patch contexts, no new runtime tests. |

Preparation test counts above are **not additive coverage or a full Bun test
result**. TypeScript tests were run using isolated compilation and, where
necessary, Node test adapters/stubbed boundaries. Python and Node audit suites
used synthetic fixtures unless the specific linked report states otherwise.
All prior patch checks were limited to verified original blobs/ranges and known
postimages; full sequential application on a complete real checkout is still a
gate. Do not report synthetic checks as passed live tests.

### Previously recorded integrated evidence (not post-0087)

The 2026-12-13 Linux x64 roadmap entry, at the pre-0080 integration snapshot,
records 257 shared, 338 client and 237 desktop tests passed. A server login
lockout test exceeded the default 5-second timeout; all 2,048 server tests
passed on rerun with `bun test --timeout 15000` in the server workspace.
The 21 Linux and 11 Windows Python package-verifier tests and all 7 native
CTest checks passed. Headless mixed-room smoke passed both directions on both
server products; the `Consumer not found` warning on stream stop persisted,
although receiver teardown completed. Both Playwright audio tests passed with
`SHARKORD_WEBRTC_PORT=40200` and
`SHARKORD_WEBRTC_ANNOUNCED_ADDRESS=127.0.0.1`; an initial run without overrides
timed out joining voice. Retain the original timeout/warning in the issue
record; investigate instead of merely raising timeouts or suppressing logs.
No GUI/physical-device acceptance is implied by these results.

0083 recorded 8.466 → 3.490 ms and 8.389 → 3.670 ms for downsampling 17,280
synthetic metric samples under Node 22.16.0 (same checksum and separately
checked output equality). This is a local microbenchmark, not a Bun latency,
battery, FPS or end-to-end performance claim. The 0082 lock inspection found
1,262 resolution keys, 1,126 distinct registry identities and 8 workspace
links. These are not installed or shipped package counts. 0078 removed retired
DTLN assets, not the active RNNoise or DeepFilterNet engines.

## 4. Prioritized unresolved work

Treat the following as a release review queue. Until a fix or an explicitly
reviewed, safe disposition is recorded, the corresponding gate is open. Do not
silently mark a blocked platform or optional path as passed.

| ID | Priority / owner area | Required action and acceptance evidence |
| --- | --- | --- |
| H87-01 | Blocking: integration | Apply only missing patches on actual local HEAD; resolve conflicts, rebuild and rerun all gates. Verify source-to-test call paths, catalog anchors and upstream route/schema parity (151 baseline routes + two expected extensions). |
| H87-02 | Blocking: network/security | Bind media-proxy connections to validated public addresses, preserving TLS verification and correct Host/SNI. Test redirects, DNS changes, IPv4/IPv6, private ranges, time/size limits and other outbound helpers. A DNS precheck alone is insufficient. Review forwarded-origin trust. |
| H87-03 | Blocking: authorization | Test token revocation, expired/malformed signed URLs and refresh after channel permission loss; login, OIDC, role/ban/kick, file/plugin routes; negative IPC frame/origin and capture consent cases. Review CSP report-only vs actual plugin/media requirements; avoid blind policy changes. |
| H87-04 | Blocking: distribution | Establish exact provenance/licenses/notices of RNNoise JS/inline WASM, DeepFilterNet wrapper/models, Electron/Chromium, mediasoup worker, venmic and bundled assets. For native OBS/libobs review corresponding source and redistribution obligations separately. Do not ship unreviewed staged runtimes. |
| H87-05 | Blocking: package/update integrity | Run real Linux, Windows, macOS candidate workflows and install/uninstall tests. Verify macOS architectures, signing/notarization, manifest hashes and exact versioned source. Separate server/desktop release channels; prove metadata routing, rollback and update authenticity before enabling updates. |
| H87-06 | Blocking: media interoperability | Run 0070/0074/0075 + 0079 with real SFU, Chrome/Firefox and both product families, actual legacy/current desktop bridge, permission-denied and reconnect cases. Run the full 32 directed browser matrix plus mixed rooms and native platform cases. |
| H87-07 | Blocking: physical capture/audio | Test CachyOS/Arch Wayland and X11 where supported, PipeWire/portal/venmic, device selection/routing, actual receiver mono/stereo/mute/silence, native and Chromium streams, OBS external path, Windows video/audio and macOS supported paths. Preserve the existing Windows managed OBS probe-only limitation until explicitly accepted. |
| H87-08 | Performance/stability | Reproduce 0069/0071 workload baseline/candidate on identical hardware; ten repeated active/cooldown cycles and 60-minute call/reconnect run; inspect CPU/RSS/PSS, GPU data, tracks, contexts, producer/consumer and helper counts. Resolve teardown warning and hung stats polling/remaining lifecycle races. |
| H87-09 | Privacy/local persistence | Verify POSIX modes and Windows ACL/rename behavior, existing profiles/migrations, token retention, logs/exports, cache and plugins. Browser auto-login and session storage remain; review threat model and data migration before redesign. Public IP discovery can contact third parties when announced address is unset. |
| H87-10 | UI/accessibility | Full 0049e copy audit beyond new common keys; nine locales incl. plurals/placeholder consistency, screen reader, keyboard focus, contrast and 200% zoom. Verify actual token/encoder statuses and consent warnings. No claim of native-speaker validation. |
| H87-11 | Technical debt | Review remaining screen-share orchestration, native helper, runtime state ownership, async subscriptions/plugin reload and old producer-close events. Check Knip findings against dynamic/SDK/IPC/platform usage. Prefer bounded fixes and tests; no size-driven rewrite. |

The [0084 review](security-privacy-0084.md) and [0082 audit](distribution-audit-0082.md)
contain the detailed security and licensing findings. These take precedence
over cosmetic improvements. A license string or a SHA-256 inventory is not
legal clearance or an authenticated signature. Preserve all meaningful consent,
permissions, errors and destructive-action warnings when editing UI copy.

## 5. Reproducible 0088 execution plan

### A. Establish the baseline and run automated gates

Use a trusted disposable checkout, no production accounts, tokens, recordings,
server paths or desktop profile. The seeded E2E and mock-data commands are
**destructive to their fixture data directories**. Do not invoke mock seeding
against existing data. Install pinned toolchain/dependencies and platform
prerequisites according to CI, `DEVELOPMENT.md` and the numbered docs. Store
sanitized evidence outside the checkout. Use separate checkouts for pinned
upstream and the candidate. Start from a reviewed, committed, clean revision.

```fish
set evidence (mktemp -d)
git rev-parse HEAD
bun --version
bun install --frozen-lockfile
python packages/scripts/src/audit-baseline.py > $evidence/inventory.json
python packages/scripts/src/audit-features.py $evidence/inventory.json > $evidence/features.json
python packages/scripts/src/audit-baseline.py --run-gates-in-disposable-checkout $evidence/gates --include-e2e
```

The baseline runner is not a sandbox and refuses dirty or known pre-existing
test/data directories. See 0076 for preconditions. For E2E voice use the
previously validated local announced address/port in the isolated environment
if needed; document the overrides. The eight gates cover format, lint, types,
workspace tests, migration check, server/client build, desktop build and E2E.
Inspect actual exit codes/logs. If a gate is not run, record `not-run` or
`blocked`. To reproduce individually, from root:

```fish
bun run format:check
bun run lint
bun run check-types
bun run test
bun run --filter client build
bun run --filter '@sharkord/desktop' build
# In apps/server, separately:
# bun run db:check
# bun run build
```

Use `bun run magic` only when intentionally applying formatting fixes; inspect
and commit those changes before collecting clean baseline evidence. Do not
substitute root `bun test` for `bun run test`. The 0086 CI audit job contains
these additional gates; repeat in the reviewed checkout:

```fish
for file in packages/scripts/src/*-test.py apps/desktop/native/capture/verify-*-package-test.py
    python $file; or break
end
node --test packages/scripts/src/*.test.mjs packages/scripts/opus-audit/*.test.mjs packages/scripts/streaming-quality/*.test.mjs packages/e2e/interop-0074/*.test.mjs packages/e2e/stability-0075/*.test.mjs
python packages/scripts/src/audit-ui-copy-0085.py
python packages/scripts/src/audit-distribution.py --require-client-build > $evidence/distribution.json
python packages/scripts/src/verify-release-candidate.py server --dist apps/server/build/out --version-file package.json --revision (git rev-parse HEAD)
```

Record each Python command separately (the interactive loop stops on failure;
its completion is not an aggregate pass assertion). Run the existing full
translation report (`cd packages/scripts; bun run synci18n`) and review findings;
it is not a complete localization gate. Run CMake/CTest and real native helper
checks on appropriate SDK/runtime per 0072/0073. Use the actual 0086 hosted CI
and E2E logs; local YAML/shell syntax checks are not hosted runs.

### B. Manual and integration matrix

Use the 0077 catalog as the authoritative feature-family checklist. At minimum:

| Matrix area | Required scenarios |
| --- | --- |
| Identity/connect | Login, registration policy, OIDC, invalid/expired/revoked tokens, password-protected join, ban/kick, reconnect, server switch, stale join and plugin/file refresh completions |
| Text and state | Message send/edit/delete, search/pagination, mentions, attachments, pins, reactions, threads/DMs, unread state, notification navigation, roles/invites/categories/channel permissions |
| Plugins/storage/admin | SDK server/client APIs, enable/disable, reload/removal, slots/routes, upload/download/limits, signed access, plugin data, metrics, update management responses, DB/profile migration on copies |
| Voice/media | Join/leave/rejoin, mute/deafen/PTT, webcam, screen share/pause/PiP, receiver resolution/codec/audio, single and multiple publishers, late join, producer/consumer cleanup |
| DSP and output | Each supported NS mode, fallback/overload/failure, raw vs processed preview, AEC/AGC, gate, clipping, switching physical inputs/outputs, mono mic/stereo share and silence after mute/stop |
| Desktop and permission | v1/v2 and mismatch fallback, isolated partition/origin/frame, media/portal refusal, picker cancellation during switch, Quick Stream/League follow, native capture owner, audio process/system consent, hotkeys/tray/deep links |
| Browser/mixed room | All 32 cases in 0074 with pinned upstream and candidate, Chromium/Firefox, both client families in both server products; test extension absent/malformed/version skew and baseline routes |
| Resource/stability | 60-minute call, ten reconnect/cooldown cycles, repeated capture/device changes, network fault/recovery, CPU/PSS/RSS/VRAM, tracks/contexts/helper counts and stale completion handling |
| Platform packaging | Linux x64 AppImage with installed venmic/portal tests, Windows x64 NSIS/MSI install and source/audio behavior, macOS x64/arm64 DMG/ZIP install, signing checks and supported runtime features; all four actual server binary targets, Docker amd64/arm64 and documented Flake path |
| UI | All nine locales, including browser pt-BR detection and saved preferences, layout/zoom, keyboard and screen reader, honest busy/error/unknown/expired statuses |

Use [0070 audio E2E](audio-e2e-0070.md),
[0074 interoperability](browser-interop-0074.md),
[0075 stability](stability-0075.md), [0079 capture](capture-lifecycle-0079.md),
[0069 resource audit](resource-audit-0069.md) and
[0071 streaming quality](streaming-quality-0071.md) for executable procedures.
Use 0059/0067 benchmark/diagnostics and 0068 DSP tests as appropriate. Retain
fixture definitions, raw local metrics and sanitized summaries. Do not share
private WAVs, credentials, raw SDP, signed URLs or production data. Actual
native testing requires an appropriate desktop and hardware; unsupported
paths must be documented and approved, not enabled by changing a feature gate.

### C. Record evidence instead of declaring a pass

Maintain a per-case evidence table (copy into a separate 0088 report):

| Case ID | Commit / upstream ref | Environment / fixture | Command or manual steps | Expected / observed | Result | Evidence / issue / disposition |
| --- | --- | --- | --- | --- | --- | --- |
| H87-xx / matrix case | exact SHA(s) | OS, driver, runtime, browser/desktop, seed | exact command | actual values / behavior | not-run | link to sanitized local result |

Allowed result values: `pass`, `fail`, `blocked`, `unsupported`, `not-run`.
Record counts, exit codes, retries, warnings, elapsed time, logs and measurement
configuration. Only `pass` is a pass. Any explicitly accepted deferral must
identify the unsupported scope, rationale, risk, mitigation, reviewer and
release restriction. No unexplained failure or security/licensing blocker
should be accepted. Re-run affected and full regression gates after fixes;
new code invalidates earlier evidence unless its applicability is justified.

## 6. 0089 release candidate boundary

The owner intends Codex to finish the RC. 0087 authorizes documentation only;
it does not authorize distribution, publication, version bump, signing or
activation of an update feed. The prepared 0086 workflows produce candidate
artifacts only, and both desktop and server automatic updates remain disabled.
Server get-update RPC shape and the stored preference are retained. The
separate manual development-image workflow **can publish** `vibekord:dev` on
this fork; do not run it during a no-publication audit or before licensing
review. Do not run any workflow using upstream credentials or publish targets.

Before a release candidate is distributed:

1. Confirm H87-01–H87-11 dispositions and 0088 evidence; resolve blocking
   security, redistribution, integrity and compatibility issues. Do not waive
   them merely because the numbered roadmap is nearly finished.
2. Agree on exact server and desktop versions, distinct tag/channel conventions
   and a clean, committed, reviewed source revision. A temporarily bumped
   candidate build from 0086 is not a tagged version-bump commit. Preserve
   upstream-compatible client/server/SDK contracts and data paths.
3. Build from the reviewed source on appropriate runners. Verify every expected
   platform artifact, hashes and source manifest, notices and corresponding
   source obligations. Regular candidates intentionally do not contain staged
   OBS runtimes; experimental native packaging is a separate acceptance scope.
   Verify source/metadata routing and signing/notarization where applicable.
4. Install/test on supported platforms, including upgrade/rollback on copied
   data. Keep automatic update gates disabled until the separate authenticated,
   tested fork feeds and rollback mechanism exist. A passing filename/hash
   check is not proof of a safe updater or installation.
5. Produce a final review record with exact commits, artifacts, open limitations,
   tested feature set, known failures/deferrals, and decision. Obtain explicit
   owner approval before any Git tag, GitHub Release or Docker publication.

The deliverable for 0088 is the completed evidence matrix and regression
fixes, not a release announcement. The deliverable for 0089 is a reviewed,
reproducible candidate with verifiable artifacts and explicit scope. Keep the
roadmap's `Prepared`, `Integrated`, and actual acceptance states distinct.

## 7. Preparation verification for 0087

Documentation-only: this patch adds this handover and the patch-input hash
index, updates DEVELOPMENT/README and the 0087 roadmap row. The original
DEVELOPMENT.md was checked against its pinned Git blob
`2acec5c7f7b243d78f35f79a9a29a32a9e0d7320`; README and roadmap contexts are
from the preceding prepared patches and the pinned source. No runtime source,
settings, protocol, dependencies, licenses or release workflows are changed.
Patch checks use reconstructed contexts rather than a full integrated clone.
Do not treat this handover as 0088 or 0089 acceptance.
