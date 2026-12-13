# 0070: End-to-end audio validation

Status: Prepared, based on `31ec924f25b794bae3a51f820909bc2ba84606df`.
The diagnostic and opt-in SFU test are implemented; the full application run
and real input/output-device acceptance are separate gates. No production
DSP, playback, permissions, codec negotiation or server protocol changes.

## Automated: real app / SFU, synthetic input

Run in the existing development checkout, not a production server or a room
with real users. The test reuses the existing seeded E2E server and client,
with two isolated Chromium browser contexts (`testowner` and `usera`). It
opens the normal `Voice` channel, exercising the real application's UI,
producer/consumer transports, mediasoup, microphone pipeline, screen-audio
pipeline, and receiver `StreamAudio` elements. The microphone uses a generated
PCM16 file through Chromium's fake media device. Display capture uses a
synthetic canvas and a two-channel Web Audio stream in the sender test page.
It does not open a real microphone or a desktop/window picker. PTT uses a
simulated local bridge connection and real hotkey dispatcher, not physical keys.

From the repository root:

```fish
node --test packages/scripts/opus-audit/measure.test.mjs packages/scripts/opus-audit/output-audit.test.mjs
and bun run magic
and bun run test
```

Run the opt-in Playwright test separately (the normal E2E suite skips this spec):

```fish
cd packages/e2e
bun run seed:e2e
and env VIBEKORD_AUDIO_E2E=1 bunx playwright test audio-e2e.pw.ts --workers=1
```

Use the existing Playwright Chromium installation (`bunx playwright install
chromium` if missing). Do not run this against the live production data path:
`seed:e2e` intentionally replaces only the disposable `e2e-data` database. Run
this spec alone to avoid other E2E tests taking over its seeded users or ports.
Record the exact browser revision, OS, server commit, command and exit status.

| Test phase | Evidence required |
| --- | --- |
| Open / mute / unmute microphone | Mono signal at actual remote decoded track, then silence, then tone returns |
| Receiver deafen / undeafen | Actual receiver audio element toggles mute, then decoded tone and playback return |
| Synthetic screen audio | Independent 500 Hz left / 1000 Hz right decoded at receiver screen-share element |
| Stop screen share | Screen audio element no longer has a live track, ordinary voice still works |
| Rejected share-state update | Injected RPC failure stops the new local capture tracks; ordinary voice still works |
| PTT closed / held / released | Silence / mono tone / silence in actual receiver track |
| Rapid PTT press/release | Mic settles to closed and receiver becomes silent; not a bound on transient leakage |

The probes explicitly identify a single live track on the expected receiver
element, reject missing/changed tracks, and attach JSON summaries (no PCM or
credentials) to the Playwright report. The active-channel measurements reuse
0066's spectral classifier. Silence requires RMS <= -55 dBFS and peak <= -40
dBFS in all sampled windows after warmup. These are fixture-specific thresholds,
not universal voice-quality targets. A test failure is evidence for investigation,
not permission to change Opus channel negotiation speculatively.

The browser test measures the track feeding the element plus element playback
state. It is not a recording of the system output, does not verify physical
PTT events or OS capture permission, and does not prove that `setSinkId`
actually routes audio to the intended hardware. Do not mark the row Verified
on an automated pass alone.

## Actual receiver output (required)

Generate deterministic fixtures into a new local directory (the CLI refuses to
overwrite an existing WAV). All fixtures are 20 seconds of 48 kHz PCM16 at
about -12 dBFS peak. `mono-1000` is distinct from the original mono fixture so
an input change can be demonstrated by actual received signal, not just a label.

```fish
set audit_dir (mktemp -d)
node packages/scripts/opus-audit/output-audit.mjs fixture mono $audit_dir/mic-a.wav
and node packages/scripts/opus-audit/output-audit.mjs fixture mono-1000 $audit_dir/mic-b.wav
and node packages/scripts/opus-audit/output-audit.mjs fixture stereo $audit_dir/stream.wav
```

Use two test accounts/devices and a private test voice room. Route only these
fixtures to the test input (e.g. two virtual microphones), or play `stream.wav`
through the consented application/system audio capture or OBS media source.
Loop the fixture if a test takes longer than 20 seconds. First disable noise
suppression, gate, EQ/compressor and automatic gain for transport isolation;
then repeat with ordinary speech and the user's normal DSP settings. Speech
needs listening/0068 evidence, not the tone classifier.

Capture the receiver's actual selected output using a dedicated sink monitor
or a physical two-channel loopback into a recorder. A monitor proves audio at
that OS sink, not sound at the speaker or headphone transducer. Keep playback
volume at a safe fixed level; use an isolated virtual sink if possible. Disable
notifications, all unrelated audio and OS mono/downmix/spatial effects for the
baseline. Never record private conversations. On PipeWire with PulseAudio
compatibility, `pactl list short sources` lists monitor sources; choose the
monitor belonging to the receiver's intended sink, not a microphone. With
`parecord` installed, a recording can be made from that source (set `monitor`
to the verified local monitor name first):

```fish
parecord --device="$monitor" --file-format=wav --rate=48000 --channels=2 --format=s16le $audit_dir/receiver-a.wav
```

Stop recording after at least five seconds of a stable phase. Capture each
phase separately. Preserve two channels to verify both output channels. Other
recorders are fine if they export uncompressed PCM16 WAV, one or two channels,
8–192 kHz. A one-channel mono/silence recording only verifies that channel;
a one-channel recording cannot establish stereo. Do not normalize the file or
trim away unexpected leakage. The analyzer ignores one second at each end for
recording startup/shutdown, then measures each 250 ms window (at least twelve
windows, at most 120 seconds per recording).

```fish
node packages/scripts/opus-audit/output-audit.mjs analyze mono $audit_dir/receiver-a.wav
node packages/scripts/opus-audit/output-audit.mjs analyze mono-1000 $audit_dir/receiver-b.wav
node packages/scripts/opus-audit/output-audit.mjs analyze stereo $audit_dir/receiver-stream.wav
node packages/scripts/opus-audit/output-audit.mjs analyze silence $audit_dir/receiver-muted.wav
```

Create those receiver files by recording the corresponding phase; do not
substitute the generated sender WAVs as output evidence. JSON reports contain
only aggregate measurements. Exit 0 = fixture pass, 1 = fail, 2 = invalid or
inconclusive. For mono/stereo, at least 90% of windows must pass 0066's tone
separation/level checks (>= -45 dBFS expected peak; >= 15 dB separation; mono
left/right within 6 dB). Silence must satisfy both <= -55 dBFS RMS and <= -40
dBFS peak for every measured window. An active signal pass does not imply good
speech quality or absence of clicks; inspect clipping, listen and use 0068.

| Real-device case | Receiver recording / acceptance |
| --- | --- |
| Mono microphone, DSP bypass then normal DSP | `mono` (bypass); intelligible non-private speech and 0068 measurements with normal DSP |
| Chromium screen audio / managed OBS WHIP / external OBS | `stereo` where supported, both independent channels, no unexpected mic or desktop audio |
| Sender mute / unmute | `silence` while muted, expected tone after unmute |
| Actual physical PTT key held / released / rapid tap | Expected tone while held; `silence` after release; check key-up on focus loss and bridge/portal disconnect |
| Receiver mute/deafen then restore | Selected sink `silence` while muted; tone restored without changing sender mute state |
| Volume <=100% and boost >100% | `mono` / `stereo` on each playback path; no doubled audio, clipping or unexpected routing |
| Change input A (500 Hz) to B (1000 Hz) during call | `mono` before change, `mono-1000` after, no remaining A; repeat while muted and while PTT released |
| Disconnect selected input, choose replacement | No private/unapproved fallback; record observed product behavior, expected signal after explicit selection; check mute/PTT state |
| Change output sink A to B during call | Tone at A initially, A silent after switch, B expected tone; test both normal and boosted paths, then return to A |
| Disconnect output, reconnect or choose replacement | Record fallback/warning and actual destination; no unintended audible output after explicit mute/deafen |
| Leave/rejoin or stop screen share | Ended source no longer audible; remaining permitted tracks keep playing |

Test each supported engine on real Windows/Linux devices, and repeat
Chromium/Firefox pairs and Sharkord/Vibekord combinations as required by 0074.
Keep the actual OS permissions and source-selection dialogs enabled. A missing
supported device, unavailable output routing API, denied capture, failed ICE,
or absent bridge capability is an untested/failed prerequisite, not a pass.
Use headphones/virtual routing to avoid feedback. Do not mistake a raw inbound
RTP/track probe for a physical output measurement.

## Record results

For each case: revision, sender/receiver browser or desktop version, OS,
hardware/driver, test method (synthetic SFU, sink monitor or physical loopback),
engine, device type (no hardware identifiers or private names), DSP/mute/PTT
settings, selected route, expected/observed signal, JSON measurements,
pass/fail/inconclusive, and reproducible failure steps. Store private WAVs
locally only; share numeric summaries if needed. No production configuration
changes are made by these scripts. Full builds, the real two-client Playwright
run, OS capture and device-switch tests must be completed on a suitable checkout.

Development checks on the preparation environment: nine new PCM analyzer
unit tests and seven existing 0066 tests passed. A standalone Chromium smoke
with the generated screen source attached directly to an audio element passed
all ten stereo windows, then passed all ten silence windows after disabling its
track. This was not a peer connection or SFU test. The E2E spec also passed an
isolated strict TypeScript check using the installed Playwright core types and
minimal declarations for the repository's test harness; the actual workspace
check still needs to run. The environment lacks Bun and the full repository
checkout (GitHub DNS unavailable).

On 2026-12-13 both opt-in Chromium 158.0.8127.18 tests passed against the
local SFU on CachyOS. The run covered the playback and capture rollback cases
above. Physical capture, device routing and selected OS sink output are
still unverified. See the [functional audit](../ROADMAP.md#functional-audit-of-00590070-2026-12-13).
