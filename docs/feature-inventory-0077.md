# 0077 — Feature inventory and compatibility contracts

Status: Prepared. This is the detailed starting inventory for the Codex review,
not a completed review of every source file or acceptance of any runtime case.
References inspected:

- Vibekord `vibekord-dev`: `1afae36aec70b865fc252e3f9a0bc0e77ac5ae79`.
- Sharkord `development`: `fb4ad67b01ea4f5830f5803a6d9f0579cdd62f57` (0074 reference).
- Earlier 0049d/0058 evidence used `052f836235fe9128fbf896aea85db225ab731ab2`;
  keep that result tied to its actual revision, not the new upstream reference.

The remote fork contained 1,759 tracked blobs, including 45 SQL migrations.
0071 and 0071a were present; 0070 and 0072–0076 were not yet present in the
inspected remote. This patch is prepared after 0076. Integrate and verify the
actual local branch, including missing earlier patches; never reapply an already
integrated patch. Read the project rules and run the 0076 baseline first.

## Feature catalog and source review

The machine-readable [catalog](feature-inventory-0077.json) has 27 feature
families. Each records implementation anchors, test/evidence anchors, pending
integration artifacts, key dependencies, public/local contracts, security or
persistence boundaries and required acceptance cases. Roadmap IDs are linked
by scope, not declared verified. A directory anchor is a review entry point,
not proof that each file in it is used or tested. Follow calls through the
actual code, including dynamic imports, IPC, worker URLs and plugin consumers.

| Feature family | Main path / ownership | Next acceptance or audit focus |
| --- | --- | --- |
| Connection and identity | Connect UI → HTTP login/OIDC → tRPC handshake/join → WebSocket subscriptions | Tokens, sessions, version guard, reconnect, stale joins |
| Text and messages | Editor → messages routes/helpers → SQLite → realtime events | Edit/delete/search/pagination, pins, reactions, typing, permission parity |
| Threads and DMs | Thread/DM UI → threads/dms/messages/channels routes | Visibility, unread, follows, membership, close/reopen |
| Categories and channels | Client state → categories/channels routers | Order, permission updates, read state |
| Users, roles, invites, emojis | Server settings/profile UI → scoped routers | Owner hierarchy, invite/moderation/profile parity |
| File and media storage | Upload/file helpers → HTTP and files routes | Signed access, quotas, ownership, path safety |
| Plugins | SDK exports → plugin loader/actions/hooks/events → UI slots | Plugin public contract, dynamic consumers, settings/data and permissions |
| Server administration | Settings UI → others routes/config/metrics | Rate limit, storage and update behavior |
| Voice | Voice provider → producer/consumer transports → mediasoup | Room lifecycle, mute/deafen, reactions, server permission, simulcast |
| Browser media | Capture dialog/devices → producer → receiver card/audio | Consent, codec, actual presentation, webcam, pause/PiP and routing |
| UI, notifications and locales | UI/shared components → browser or desktop notifications | Localization, accessibility, unread navigation, user preferences |
| Desktop shell | Main → partitioned server view → preload bridge and trusted shell | v1/v2, settings, origin isolation, deep link/tray, actual web fallback |
| Negotiation | Optional handshake/join → connection-scoped capability state | Baseline when absent or invalid; never substitute for authorization |
| Mic suppression | Capture → worklets/48 kHz contexts → stable outgoing track | DFN/RNNoise/AEC, active status, fail-closed, DTLN migration |
| Speech effects | EQ/gate/de-esser/gain/limiter/overload controllers | Listening, headroom, latency, saved profiles, live switches |
| Media settings | Device provider ↔ consented desktop media preferences | Calibration, local IDs, EQ backup migration and offline settings |
| Hotkeys | Client dispatcher ↔ desktop/portal/local bridge | Key-down/up, PTT, disconnect and unsupported cases |
| Quick Stream / League | Hotkey → trusted game/window ticket → capture → owned stop | Game/window identity, profiles, manual lock, cancellation and ownership |
| Screen audio | Source/audio consent → PipeWire or Windows loopback → receiver playback | No broadened scope or echo, actual output routing and stereo |
| Native OBS | Trusted desktop → helper/WHIP relay → server ingest/SFU | H.264/AV1, real backend probes, token and process lifecycle |
| Streaming performance | Capture/encoder/receiver stages, adaptive control, HDR | Real frame timing, CPU/GPU, supported codec/decoder, latency |
| DSP/resource diagnostics | Node/Python diagnostic tools | Measured fixtures, real resources, no hidden missing metrics |
| Opus/E2E/soak | Browser/SFU harnesses and real output tests | 32 directed pairs, permission cases, reconnect and long sessions |
| Windows/Linux runtime | Installer/AppImage, staged libobs and native addon | Real OS/GPU, packaging, portal, host dependencies |
| Database/persistence | Schema, migrations, queues, crons and files | Upgrade/backups on copies, transaction invariants and preserved data |
| Build/release | Workspace build, CI, Docker/Flake, updater/installers | Fork release identity, licensing and complete gate coverage |
| Audit/documentation | Project rules, roadmap, baseline, test/script packages | Evidence provenance, scope, handover and acceptance |

Use the 0076 committed-tree inventory to assign every tracked entry to an
area, including test fixtures, model/WASM/assets, migrations, SDK, CI and
configuration. 0077 records the area coverage, and reports paths that match no
area or multiple areas. Area assignment is not a feature mapping, and a feature
anchor match is not a completed review; unmatched paths within an assigned area
still need inspection. Record actual read/review status per path or group in
Codex's audit evidence. Keep unknown/reachable-only-through-runtime paths open.
Before 0078, complete the call-path review for the feature being changed and
identify every owner, setting, public API, event, persistence dependency and test.

## Static public contract comparison (observed source facts)

Compared the simple exported router maps in `apps/server/src/routers/index.ts`
and the 13 domain `index.ts` files at both pinned revisions. Counts below are
named tRPC procedures/subscriptions, not individual HTTP routes or test cases.
The names are saved in the JSON catalog so future cleanup can detect drift.

| Domain | Sharkord | Vibekord |
| --- | ---: | ---: |
| categories | 8 | 8 |
| channels | 15 | 15 |
| dms | 3 | 3 |
| emojis | 7 | 7 |
| files | 3 | 3 |
| invites | 3 | 3 |
| messages | 16 | 16 |
| others | 13 | 13 |
| plugins | 23 | 23 |
| roles | 8 | 8 |
| threads | 4 | 4 |
| users | 22 | 22 |
| voice | 26 | 28 |
| Total | 151 | 153 |

No named upstream procedure/subscription was removed in the inspected fork
maps. The two additions are `voice.createNativeShare` and
`voice.stopNativeShare`. This does **not** establish semantic compatibility:
inspect handler bindings, Zod input/output shape, optional fields, errors,
permissions, subscriptions, producer/consumer parameters and actual behavior.
Preserve handshake-free operation. `single-encoding-v1` is an explicit opt-in,
not a restriction to impose on upstream clients; native WHIP requires negotiated
support **and** normal permissions/consent. No replacement SFU and no HEVC.

Other observed public entry points at the reference revisions:

- HTTP table (`apps/server/src/http/index.ts`): same named GET exact routes
  `/healthz`, `/info`, `/manifest.json`, `MEDIA_PROXY_PATH`, `/oidc/login`,
  `/oidc/callback`; same GET prefixes `/public`, `/plugin-components`,
  `/plugin-bundle`; same POST `/upload`, `/plugin-upload`, `/login`,
  `/oidc/exchange`, `/oidc/backchannel-logout`. Vibekord adds native-share
  POST/DELETE/OPTIONS via `NATIVE_SHARE_PATH`. Review the actual path constants,
  fallback UI serving, CORS, dynamic `/plugins/*` registry, WebSocket upgrade
  and error/access behavior separately. Route table names alone do not prove
  the same handler behavior or constant values.
- `packages/shared/src/desktop.ts`: all 15 upstream `TDesktopBridge` member
  names are present in the fork: `getServerListVisible`,
  `onServerListVisibleChange`, `toggleServerList`, `openSettings`,
  `setUnreadState`, `setConnectionState`, `setVoiceActive`, `startSystemAudio`,
  `stopSystemAudio`, `showNotification`, `setHotkeys`, `getHotkeyCapabilities`,
  `onHotkey`, `onHotkeyErrors`, `onNotificationClick`. Upstream advertises v1;
  fork defines legacy v1/current v2 plus optional Quick Stream, League,
  native capture and local media settings methods. Keep `window.sharkordDesktop`
  and `connect(version)` contract, legacy paths and feature detection. Inspect
  actual preload/main IPC and origin/session checks, not just TS declarations.
- `packages/plugin-sdk/package.json`: both export `.` → `./src/index.ts` and
  `./client` → `./src/client.ts`. This is entrypoint parity, not a proof of
  equivalent SDK types/actions/events or runtime plugins. Inspect exported
  members and actual consumers before deleting or renaming any API.
- Persistence: migration SQL, snapshots and journal, DB schema, desktop
  `servers.json`, browser local storage keys, global media backup versions,
  plugin manifests/data and upload paths are compatibility surfaces. Never
  edit applied migrations or reset user data. Preserve `@sharkord/*` workspace
  and SDK names and upstream attribution independently of product branding.

## Runtime compatibility matrix — required, not yet verified here

Both products refer to real pinned built clients/servers (not UI names). Use
0074's four separate origins to distinguish the static client from the backend;
a desktop shell normally loads the connected server's own frontend. Record
build hashes, browser/desktop versions, OS/driver, actual behavior and evidence.
The initial status of every runtime row below is **not-run at this reference**.
Prior results remain evidence only for their earlier revisions and tested scope.

| Client → server | Core target | Enhanced target |
| --- | --- | --- |
| Sharkord → Sharkord | Upstream reference | Upstream features only |
| Sharkord → Vibekord | Identical baseline, no fork offer required | No required extension calls |
| Vibekord → Sharkord | Identical baseline | Local DSP/EQ where supported; no native-WHIP calls |
| Vibekord → Vibekord | Identical baseline | Mutually negotiated extensions, separately authorized |

For **each** row, exercise authentication/sessions/reconnect, chat, threads/DMs,
roles/channel permissions, uploads/file access, plugins/SDK, voice/video,
screen/system audio and teardown. Check normal and denied operations and
migration of data/settings; compare response/event shape and errors, not just
UI loading. For media, run all 32 ordered sender/receiver browser/client/server
pairs in 0074, including both mixed-product directions on both servers, and
0070/0075 for output, PTT, device change, soak and reconnect. Verify actual
negotiated codecs and receiver media; a live track alone is insufficient.

| Desktop shell | Served client | Required behavior |
| --- | --- | --- |
| Sharkord v1 | Sharkord v1 | Baseline bridge |
| Sharkord v1 | Vibekord | Legacy v1 methods only; optional methods feature-detected |
| Vibekord v2 | Sharkord v1 | Legacy v1 bridge, no mandatory fork calls |
| Vibekord v2 | Vibekord v2 | Baseline plus supported optional local methods |
| No shell | Either | Web baseline without desktop globals |
| Unknown or incompatible version | Either | Honest mismatch/plain web, no privileged IPC |

Run shell rows with both server backends where applicable, actual permissions
and actual OS session. Linux X11/Wayland, Windows and supported macOS paths
must be explicit; unsupported native managed capture remains gated. Include
inactive view, origin/subframe mismatch, revoked media permission, stale owner,
missing/invalid/version-skewed offer and reconnect. Never spoof version strings
or bypass security checks to make the matrix green. Treat a failing or blocked
case as evidence requiring investigation, not justification to remove a feature.

Record each acceptance case separately: feature ID, client/server/shell hashes,
OS/browser/hardware, command or steps, expected/observed behavior, result
(`pass`, `fail`, `blocked`, `unsupported`, `not-run`), sanitized evidence, and
issue/disposition. `unsupported` and `not-run` are not passes. Only reviewed
explicit deferrals can be accepted at release. A green name comparison does not
close any runtime matrix row.

## Reproduce the structural inventory after integration

From the repository root in a clean disposable checkout, with 0070 and
0072–0077 integrated and committed (fish; no server or GPU needed for this step):

```fish
set evidence (mktemp -d)
python packages/scripts/src/audit-baseline.py > $evidence/baseline.json
python packages/scripts/src/audit-features-test.py
python packages/scripts/src/audit-features.py $evidence/baseline.json > $evidence/features.json
```

The checker uses 0076's inventory and reads the committed catalog and router
maps from Git, checks the exact HEAD/path list and clean status, then reports:

- assigned, unassigned and ambiguously assigned file counts/paths;
- matched and missing implementation, test and pending-integration anchors;
- upstream route-name removals, expected additions and unexpected drift;
- committed workspace dependency names/script names from 0076.

Exit 0 means the listed **structural** checks are complete, 1 means missing
anchors, unassigned/ambiguous areas, API-name drift or dirty status, and 2 means
input/parsing/setup error. Runtime status remains `not-verified` even on 0.
The conservative router parser handles only the simple reviewed static
`t.router({ name: binding, ... })` form; other forms require explicit review,
not silently ignored keys. The dependency list is declared package dependencies,
not installed/transitive versions, import reachability or proof of unused
packages. Follow 0082 for lockfile/runtime/assets/licenses and 0086 for test
coverage. The catalog does not grant authorization or run any tests itself.

Run 0076's full gates separately, plus the 0066–0075 specific diagnostics,
real platform tests and the manual matrix above. Record every failure before
refactoring; do not make a failing test green by weakening it. Refresh the
catalog when paths or contracts intentionally change. The 0078–0087 cleanup
must preserve observed behavior or document an explicitly reviewed change.
0088 requires full regression and mixed-room acceptance; 0089 requires release
review. No release or deletion is authorized merely by this inventory.

## Preparation evidence

Static source/tree inspection at the stated references, including all 13
router name maps, HTTP route table, desktop bridge type and SDK export map.
Ten isolated Python tests cover structure, missing references, duplicate or
unmapped paths, dirty status, route drift, strict parsing and catalog consistency.
The actual integrated local baseline, complete source review, API schema diff,
dynamic call-path review and real runtime matrix remain pending. No production
code, protocol, dependencies, migrations, or permissions changed by 0077.
