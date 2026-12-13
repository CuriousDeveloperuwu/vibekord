# 0066: Firefox WebRTC / Opus channel audit

Status: Prepared; diagnostic implementation and isolated tests, no reproduced
Firefox defect and no production negotiation change.

## Existing negotiation

- `apps/server/src/runtimes/voice.ts` advertises Opus at 48000 Hz with two
  RTP channels, `stereo=1`, `sprop-stereo=1`, FEC and DTX support.
- `apps/client/src/components/voice-provider/index.tsx` requests one microphone
  channel and a mono DSP destination, with `opusStereo: false`; screen audio
  requests two capture channels and `opusStereo: true`.
- WHIP ingest accepts `opus/48000/2` and preserves supported Opus FMTP fields
  in `apps/server/src/helpers/native-share-sdp.ts`.
- `stream-audio-playback.ts` uses the native audio element until boost above
  100% is requested. Its gain graph and the selected output device must also
  be tested before attributing an observed channel issue to WebRTC.

The SDP channel count is an RTP capability, not the number of independent
channels in decoded PCM. `stereo` expresses a receiver preference and
`sprop-stereo` is a sender property; they are not interchangeable. Do not
rewrite `/2` to `/1`, force microphone stereo or modify SFU capabilities
without reproducing the defect and locating its stage.

## Local baseline and mixed-browser test

Run from the repository root:

```fish
node --test packages/scripts/opus-audit/measure.test.mjs
python -m http.server 8766 --bind 127.0.0.1 --directory packages/scripts/opus-audit
```

Open `http://127.0.0.1:8766` in the desktop/browser environment. No npm
installation, microphone permission, external signaling or STUN/TURN server is
needed. The diagnostic generates a mono 500 Hz tone and a stereo fixture with
500 Hz left / 1000 Hz right, both at about -12 dBFS peak. The test measures
actual received audio via a silent Web Audio graph; no recording is saved.

1. In Firefox and Chromium separately, run same-browser loopback for mono
   and stereo, first with the diagnostic stereo checkbox off. Repeat stereo
   with the checkbox on (the receiver answer alone requests `stereo=1`).
2. For Chromium -> Firefox, open a page in each browser on the same machine.
   Select the same signal in both. On the sender click Create sender offer;
   copy SDP to the receiver textarea; click Accept offer / create receiver
   answer. Copy the answer back to the sender; click Accept answer on sender.
   On the receiver click Measure receiver. Repeat in reverse and for both
   fixtures and both stereo request settings. Keep the receiver foregrounded.
3. Export sanitized JSON on the receiver, record sender/browser version and
   operating system separately, and repeat each run three times. Stop/reset
   both pages between runs. Never publish raw SDP: it contains ICE details,
   credentials and fingerprints. The export only retains Opus codec fields,
   packet counts and spectral summaries. A local ICE timeout (including mDNS
   or firewall problems) is an inconclusive transport test, not mono evidence.

The stereo-request experiment modifies only the diagnostic SDP, never app
negotiation. A browser may reject that experimental SDP; record that failure.
The direct peer path does not exercise mediasoup or the app's DSP/playback.

The analyzer requires an active Opus inbound RTP report and received packets
for a loopback pass, plus at least 90% of ten measurement windows satisfying
these fixture-specific thresholds: expected peaks >= -45 dBFS and at least
15 dB separation from undesired peaks; mono must appear on both output channels
within 6 dB after explicit speakers upmix. It distinguishes folded, swapped,
one-sided or silent audio from correct stereo. Missing stats are inconclusive,
not proof of mono. These thresholds are for controlled tones, not music or
speech quality. The WAV download is a 20-second PCM fixture for the SFU tests.

## Real Vibekord / Sharkord rooms (required before acceptance)

- Use a test room, no real microphone recordings. Route the mono WAV through
  a consented virtual microphone (or a browser fake device on a test profile);
  use the stereo WAV as OBS media or browser/system audio. Disable microphone
  DSP for initial transport isolation, then repeat with the normal DSP chain.
  Ensure the source itself has the expected channels before capture.
- Test all four Chromium/Firefox sender and receiver pairs on the fork server,
  native/external OBS -> each browser, and repeat with upstream Sharkord peers
  and server where supported. Compare mono voice vs stereo screen/system audio.
- At the sender, record capture `getSettings().channelCount`, actual producer
  RTP parameters, and the Opus offer/answer fields from browser WebRTC internals.
  At the server record router capabilities and producer/consumer RTP parameters
  (codec only, no identifiers or ICE/DTLS data). At the receiver record inbound
  Opus stats and the decoded channel measurement. Compare directionally;
  do not infer actual stereo from `channels: 2` or `sprop-stereo: 1` alone.
- For a local receiver measurement, open DevTools on the app, create a snippet
  containing `packages/scripts/opus-audit/measure.js`, and execute it. Inspect
  the intended remote audio element and select it in the Elements inspector
  (or use an explicitly verified element reference). While the fixture plays,
  run the following in the console, using `mono` for the microphone fixture:

  ```js
  await vibekordOpusAudit.measureDecodedTrack($0.srcObject.getAudioTracks()[0], 'stereo')
  ```

  This only measures the selected track; it does not change it or record audio.
  Start at <=100% volume without prior boost so `srcObject` is the remote
  stream; repeat after engaging the boost graph (>100%) to check playback.
  Check actual output routing and OS mono accessibility settings separately.
  Activate the page if AudioContext is suspended; do not measure other users.
- Record OS/browser/server revision, source and DSP settings, capture method,
  codec FMTP, decoded peaks, playback path, observed symptoms and whether a
  difference appears before or after SFU negotiation. Repeat failures before
  changing any production setting.

## Validation and limitations

Seven isolated Node tests cover Opus-only SDP reporting, stereo FMTP edits,
missing FMTP, correct mono/stereo, folded/swapped/silent signals, missing or
transient evidence and deterministic PCM fixtures. The JS scripts passed
syntax checks. This environment has no Firefox or Bun; a local Chromium HTTP
navigation was blocked by the browser policy, and a direct inline-page attempt
failed to establish peer connectivity. No decoded RTP result was obtained.
Full application builds, cross-browser tests and actual SFU tests remain open.
Keep the existing production negotiation intact until the defect is reproduced.
