# 0074 — Browser and Sharkord interoperability

Status: Prepared. Vibekord base `1afae36aec70b865fc252e3f9a0bc0e77ac5ae79`;
upstream reference `Sharkord/sharkord` development commit
`fb4ad67b01ea4f5830f5803a6d9f0579cdd62f57`. These are pinned source references,
not a claim of compatible released versions. Use the actual integration revision
in the manifest after applying 0072–0074. No production protocol, codecs, version
checks or permissions are modified. The harness is independent of 0070; that
patch was not present in the remote tree when 0074 was prepared.

## Automated real-application matrix

`packages/e2e/interop-0074` exercises two actual application clients in the
same voice channel on an actual test SFU. Each server runs all ordered pairs of
Sharkord/Chromium, Sharkord/Firefox, Vibekord/Chromium and Vibekord/Firefox:
16 pairs per server, 32 total. Both homogeneous and mixed-product rooms are
included, and each cross-browser direction is independently tested. A case
needs login, voice, decoded mono, simulated display permission denial, decoded
stereo, advancing displayed video frames, screen stop, and mono after stop.
A browser that cannot perform a step is a failed case with a stage to investigate;
this is not automatically a production defect. A single passing pair is not a
complete matrix. The JSON summary never counts missing or incomplete cases as
successful.

The input is generated in disposable browser contexts: mono 500 Hz microphone,
500 Hz left / 1000 Hz right screen audio, 640×360 moving canvas. Capture API
boundaries alone are replaced; the real client, server, transport negotiation and
receiving media elements are not mocked. The runner requests VP8 at 720p15 / 2 Mbps
with microphone processing disabled for transport isolation. Actual codec/profile
must still be checked in WebRTC diagnostics; a requested setting is not proof of
negotiation. Reuse 0066's existing decoded PCM classifier (including stereo channel
separation). A live audio track and playing receiver element are required. The
video check counts actual presentation callbacks, not just a live track. The
synthetic NotAllowedError test verifies recovery of the client share control, not
an OS/browser permission prompt. The harness neither records audio/video nor
asserts physical output-device behavior. Repeat with actual devices and normal
DSP using 0070 and the manual cases below.

### Provision two isolated servers and four origins

1. Check out the pinned upstream and the integration revision in separate working
   directories; record their full hashes. Build the actual production clients
   from each checkout with its own lockfile and `bun run build` in `apps/client`.
   Run two independent disposable servers with separate data, HTTP and WebRTC
   ports, seeded local accounts and a voice channel. Do not copy production data,
   use production credentials or seed a live deployment. Disable OIDC/registration
   prompts for the test accounts and complete server/profile setup in advance.
2. Serve each built client with each server. Both clients derive the production
   API and WebSocket host from the page origin; changing the URL alone on an
   ordinary server loads that server's own frontend, not the other product.
   Use four loopback-only reverse-proxy origins (example ports below). Serve the
   exact built static assets for the chosen client; forward HTTP API routes and
   WebSocket upgrades to the indicated server. Keep each server's ICE ports and
   announced address reachable by both browsers. No public listener is needed.

   | Origin | Static client | API and WebSocket backend |
   | --- | --- | --- |
   | 127.0.0.1:8801 | Sharkord | Sharkord |
   | 127.0.0.1:8802 | Sharkord | Vibekord |
   | 127.0.0.1:8803 | Vibekord | Sharkord |
   | 127.0.0.1:8804 | Vibekord | Vibekord |

   For a local reverse proxy, route WebSocket upgrades at `/` to the backend,
   and forward `/info`, `/healthz`, `/manifest.json`, `/login`, `/upload`,
   `/public/*`, `/plugins/*`, `/plugin-components/*`, `/plugin-bundle/*`,
   `/plugin-upload`, and other API routes from that revision's HTTP route table.
   Serve `/` and the built asset paths from the selected client, not the backend.
   Configure any additional media proxy/WHIP paths according to the actual
   checked-out server route table. Verify `/info` and built asset provenance on
   each origin before running. Vite development mode hardcodes port 4991 for
   signaling, so do not simply run two ordinary `bun dev` clients on one host
   and assume the mixed server matrix is exercised. A production version mismatch
   may legitimately trigger the existing server-updated dialog. Record that
   failure and repeat with an explicitly pinned compatible upstream revision if
   necessary; never change version strings or bypass the version guard to pass.
3. Copy `manifest.example.json` to a private temporary directory. Replace the
   revision, origin, channel, account names and numeric user IDs with the actual
   fixtures. Account IDs must refer to the real seeded users; the receiver is
   selected by the sender's numeric ID. Use two distinct users per server and
   no other participants. The example is illustrative, not a seed script.
   The runner validates four distinct loopback origins, exact revision hashes,
   and separate test identities. Revision and origin-to-backend mapping are
   operator supplied; the runner cannot attest which binaries a proxy serves.
   Check logs and asset checksums to confirm provenance. It does not save account
   names, password environment variables, origins, raw errors or SDP to reports.

### Run on CachyOS (fish)

From the repository root, after workspace dependency installation:

```fish
node --test packages/e2e/interop-0074/matrix.test.mjs
cd packages/e2e
bunx playwright install chromium firefox
```

In the same shell set the four test passwords (example values only for a
locally seeded disposable database):

```fish
set -lx INTEROP_SHARKORD_A password123
set -lx INTEROP_SHARKORD_B password123
set -lx INTEROP_VIBEKORD_A password123
set -lx INTEROP_VIBEKORD_B password123
node interop-0074/run.mjs /tmp/interop-manifest.json /tmp/interop-single.json vibekord:vibekord:chromium:sharkord:firefox
node interop-0074/run.mjs /tmp/interop-manifest.json /tmp/interop-full.json
```

Reports are created exclusively, never overwritten; exit 0 means the selected
cases passed, 1 means a selected case failed, 2 means setup failed. Only
`summary.complete` indicates all 32 cases passed. Run serially, never alongside
other tests using the same accounts or servers. Browser processes are fresh for
each case and closed on failure. Headless browsers, fake devices and injected
capture are test-only; the runner is not included in production bundles. No
real permission or hardware evidence is generated by this script. If the browser
cannot capture/display the synthetic test media, inspect that exact stage locally
rather than changing production behavior blindly. Record test repetitions (at
least three for reproduced media failures), OS/session, actual browser and server
versions, negotiated codec/fmtp and any untested platform; omit raw SDP and secrets.

## Manual acceptance — required in addition to the automated matrix

Use the same pinned client/server pairings, real browser profiles and test
rooms. Test both supported and unsupported cases, documenting explicit refusal
or baseline fallback instead of assuming every browser supports system audio.
For each row, record result (`pass`, `fail`, `unsupported`, `not-run`), revision,
OS/session/browser/desktop versions, source/capture method, expected/observed
behavior and sanitized evidence. `unsupported` and `not-run` are not passes.

| Area | Required cases | Acceptance |
| --- | --- | --- |
| Real microphone | Chromium and Firefox, both server products and client products; allow, deny, revoke, device change | Consented voice works; no unfiltered mic or unintended device on failure |
| Real display | Same pairs; window and monitor; video only, audio requested; cancel/deny/revoke; repeated start/stop | No unconsented source, no surprise system audio, honest unsupported status, reliable cleanup |
| Actual audio | 0066 mono/stereo fixture, 0070 when available, real device and speaker/sink loopback, normal DSP and bypass | Independent channels verified in decoded/physical output; mute/PTT/deafen and ordinary voice preserved |
| Video/codecs | VP8 baseline, VP9, H.264 baseline/high, AV1 when negotiated; native/external OBS to both browsers where available | Actual decode and visible frame progression; unsupported profiles fail explicitly; no invented fallback |
| Desktop bridge | Sharkord shell v1 with both served clients; Vibekord shell v2 with both served clients | Baseline bridge works for compatible v1/v2 combinations; no enhanced feature without both negotiated capability and permission |
| Web baseline | Both clients in ordinary browser; no `window.sharkordDesktop` | Normal connection, voice and screen share independent of desktop bridge |
| Unknown bridge | Version-mismatched shell or isolated test fixture; missing/invalid connect result | Correct mismatch/plain web path; no privilege escalation or extension IPC |
| Mixed rooms | Both clients simultaneously on each server, send/receive in both directions; late join, leave, rejoin | Existing voice, chat and stream consumption remain usable; upstream peers need no Vibekord handshake |
| Permission boundaries | Denied media/voice permissions, inactive server view, subframe/origin mismatch, bridge version mismatch | No native capture/token or system-audio authorization without correct consent and session |

Desktop checks must use actual matching packaged/development shells, not the
synthetic browser runner. The upstream reference advertises bridge v1; the fork
supports legacy v1 and current v2. Preserve each application's own version and
handshake logic. Absent/malformed/version-skewed handshakes and long-running
reconnect races receive further dedicated coverage in 0075. Never disable a
permission or bypass a handshake to obtain a green result. Check server logs for
actual capability negotiation and codec use without exporting sensitive data.

## Preparation evidence

Seven isolated Node tests cover the matrix, manifest, and incomplete/duplicate
result handling. JavaScript syntax checked. The exact existing 0066 `measure.js`
blob (`353fd1f0216032c0b2dbf8a8aba2078409463983`) was verified. An isolated Chromium
page exercised generated mono/stereo, denial, presentation callbacks and stopped
tracks; this was a local fixture/measurement smoke test, not a peer connection,
SFU, Firefox or native permission test. Browser localhost navigation in the
preparation environment was blocked by policy; the smoke used an inline page.
No live matrix was executed. Full workspace gates, actual proxy/server setup,
Firefox, mixed-product and desktop tests remain required before marking 0074
Verified. Run `bun run magic` and `bun run test` in the integrated checkout.
