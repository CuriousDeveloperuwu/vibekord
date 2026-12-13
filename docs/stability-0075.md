# 0075 — Stability and regression gate

Status: Prepared. Based on `1afae36aec70b865fc252e3f9a0bc0e77ac5ae79` plus
0072–0074. The tests use the 0074 isolated-server manifest and synthetic media
fixtures; 0070 is separately required for actual output-device acceptance.
No production code, protocol, permissions or codec policy is changed.

## Isolated regression tests

From the repository root with installed workspace dependencies:

```fish
node --test packages/e2e/stability-0075/*.test.mjs
```

The tests exercise the actual TypeScript source of the shared negotiation,
client generation tracking, server socket-local negotiation and Quick Stream
lifecycle. TypeScript transpilation isolates each module instance; only React's
subscription hook and the desktop notification boundary are stubbed. No global
mock registration is used. This is not a full app or TypeScript type check.
Cases include absent/null/malformed/version-skewed offers and replies, extra
capabilities, late/duplicate acknowledgements, reused hashes, 1,000 alternating
reconnect attempts, independent upstream and enhanced socket encoding policies,
replaced voice transports and late native stop completion. The signaling tests
also verify exact tRPC request/response matching, unchanged baseline fields,
batches, unrelated messages, close forwarding and new socket isolation.

## Long call and signaling recovery

Prepare two disposable loopback servers and four distinct client origins using
[0074](browser-interop-0074.md). The soak uses the Vibekord server and sender;
the receiver can be Vibekord or Sharkord, in Chromium or Firefox. It requires
the actual client/server revisions, two test accounts, a voice channel, and
password environment variables from the 0074 manifest. Do not use a production
server, login, room or real screen/microphone. Run the tests sequentially.

From `packages/e2e`:

```fish
# Short integration smoke: 1 minute, 4 reconnects, sample every 15 seconds.
node stability-0075/soak.mjs /tmp/interop-manifest.json /tmp/soak-smoke.jsonl 1 4 15
# Full test: 60 minutes, 10 reconnects, sample every 60 seconds.
node stability-0075/soak.mjs /tmp/interop-manifest.json /tmp/soak-chromium.jsonl
# Mixed client/browser direction.
node stability-0075/soak.mjs /tmp/interop-manifest.json /tmp/soak-mixed.jsonl 60 10 60 vibekord:vibekord:chromium:sharkord:firefox
```

Repeat with Firefox sender, Chromium and Firefox receivers, and Sharkord
receivers. Run the full 0074 matrix on both server products independently. A
single successful soak does not establish all pairings or platforms.

The runner opens two fresh browser processes, joins a real SFU voice room and
starts a synthetic screen share. It checks decoded mono voice, independent
left/right stereo audio and displayed video frames at each sample. During the
continuous phase a one-second receiver monitor checks the same three track
identities, playback state, visibility and scheduling gaps; unexpected socket
replacement also fails the test. This is sampled evidence, not proof that every
packet arrived or every frame was presented between samples. Record actual RTP
statistics and resource usage with 0067, 0069 and 0071 separately.

Next it closes both sides of the actual signaling WebSocket with service-restart
code 1012, while a stream is active. Playwright forwards all other messages to
the real server. For each new connection it intercepts only the response to
`others.handshake`, removing the optional offer, substituting a malformed
capability list, substituting an unsupported protocol version, or leaving the
valid offer unchanged. It never changes authentication, server version, hash,
permissions, actual join requests or server acknowledgements. The test requires
observed valid source offer, a new socket, a real successful `others.joinServer`
reply and the expected presence/absence of the optional extension in request
and reply. An unmatched/unknown envelope or missing reply cannot pass. It then
checks stale screen cleanup, ordinary voice (rejoining explicitly if necessary),
a new stereo/video stream and a final stop/leave. A new source selection is
simulated by the existing 0074 capture fixture; real consent remains manual.
The recovery test does not require automatic voice rejoin, does not claim a
server crash/ICE failure test, and never enables a capability by injecting an
acknowledgement. A client that automatically resumes an old share is flagged for
investigation rather than accepted as consented capture.

Reports are exclusive-create, private JSONL files. Each completed sample and
reconnect measurement is appended immediately. The final `summary` row records
whether all requested checks and cleanup passed; missing summary or failed stage
is incomplete/failed. `summary.fullDuration` additionally requires at least
60 minutes and ten reconnect cycles. Exit 0 means the requested run passed,
1 means it failed, 2 means setup/report failure. No raw WebSocket payloads, SDP,
credentials, user names, addresses or error strings are written. SIGINT/SIGTERM
interrupt sleeps; in-flight browser operations have bounded timeouts, then the
runner attempts browser cleanup and writes a partial result. A forced kill may
leave an incomplete report. Do not mark an interrupted run as passed.

## Manual fault and resource matrix (release acceptance)

Use a disposable server, local test devices and generated/consented content.
For each case record exact revisions, OS/session, hardware, driver, runtime
versions, commands, observed outcome, expected outcome and sanitized evidence.
Use `pass`, `fail`, `unsupported`, `not-run` explicitly; only `pass` is positive
acceptance evidence. Repeat reproducible failures before changing code.

| Scenario | Expected behavior |
| --- | --- |
| 60+ minute voice, video and simultaneous screen share, then 3–8 hours | No persistent audio dropout, stalled video, unbounded CPU/RSS/PSS/VRAM growth or stale participants |
| At least ten start/stop, join/leave, channel and server changes | No old producer/consumer, capture process, audio lease, timer or hotkey listener survives the owning session |
| Real network loss, ICE disconnect, server stop/restart, upload saturation | Honest reconnect/error state, ordinary voice recovers or can rejoin, no unsolicited capture or replayed WHIP token |
| Reconnect while joining, opening portal/source picker or starting OBS/Quick Stream | Cancellation is sticky; old completion cannot replace or stop a newer session |
| Helper crash, portal revocation, source loss, GPU failure | Correct cleanup or explicit failure; no automatic different source/backend or unconsented audio |
| Audio mute/PTT/deafen, device switch/removal and playback boost across reconnect | Correct received and physical audio, no unfiltered microphone or stale output |
| Missing/malformed/version-skewed handshake, bridge mismatch, absent desktop bridge | Sharkord baseline works without extension; no enhanced feature or privilege without negotiation and consent |
| Legacy upstream and Vibekord clients in mixed room, reconnect in both directions | Upstream simulcast/voice/chat remains available; no capability inheritance across sockets |
| Repeated app exit/relaunch, install/update, old settings migration | User data/settings survive; no orphan capture or PipeWire routing |

Use 0069 resource sampling with baseline, active and cooldown phases, plus
server transport/producer/consumer counts and native process/audio link counts
where available. A browser exit alone is not evidence that the server released
resources. Include at least ten cooldown cycles and a separate long run. Track
actual GPU/video engine data where supported; report unavailable metrics as
unavailable, not zero. Never collect raw private recordings or user secrets.

## Complete regression gate before Phase 6

- Run the existing full workspace commands from the repository root:
  `bun run magic`, `bun run test`, and each workspace build documented in the
  checkout. Do not use root `bun test` as a replacement for the filtered suite.
- Run the existing seeded E2E suite from `packages/e2e` via `bun run test:e2e`
  on disposable data; run 0070, 0074 and 0075 explicitly. Run 0059–0069 and
  0071–0073 diagnostic tests and actual platform acceptance matrices.
- Run native CMake/CTest, packaging tests and local installer/runtime checks on
  applicable platforms. Real hardware/browser/desktop tests must not be silently
  substituted with mocks. Check all original Sharkord feature families, including
  text, DMs, roles, permissions, uploads, plugins, voice and video.
- Record command, exit status, counts, failures/skips, revision and test type.
  Carry unresolved failures and untested cases into the 0076 architecture audit.
  Do not mark 0075 Verified based only on the prepared harness or unit tests;
  0088 still requires a full regression after the cleanup.

Preparation evidence: 21 isolated Node tests passed using source files verified
against the pinned Git blobs. All new scripts passed syntax checks. No full
workspace, live SFU soak, Firefox, native hardware, real network-loss or packaging
run was performed in the preparation environment. The full integration remains
pending. No claims are made about production long-call stability.
