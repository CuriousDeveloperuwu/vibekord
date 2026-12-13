# 0060: Hardware encode/decode validation

Status: Prepared. Based on vibekord-dev 0b643900 and compatible with the 0059
performance audit patch. No GPU measurements or performance improvement claimed.

## Scope

- Use the existing mediasoup send capability intersection. Plain H.264 prefers
  constrained baseline independently of offer ordering. H.264 High retains its
  constrained-high/high/main/baseline fallback, while VP8, VP9, AV1 and Auto
  retain their existing selection. The server does not transcode; sender
  capabilities do not imply that every remote viewer can decode the stream.
- Real stream benchmark exports initial and interval decoder implementation,
  power-efficiency flag and conservative acceleration classification. Missing
  reports are null/unknown, and false flags are retained. The classification is
  a browser report, not a hardware proof. Compare runs with identical FMTP.
- Keep Chromium's normal software fallback; do not force GPU flags or change
  driver blocklists. Managed OBS intentionally requires a hardware encoder;
  if unavailable, stop and explicitly select Chromium using the existing share
  dialog. Do not silently capture a different source or switch engine.

## Acceptance on physical systems

Use the 0059 procedure and identical source, settings, server, receiver and
workload. Record revision, Electron/Chromium/Firefox versions, OS/session,
GPU and driver. Run each supported combination three times:

| Engine | Requested codec | Checks |
| --- | --- | --- |
| Chromium | Auto, H.264, H.264 High, VP8, VP9, AV1 | Actual codec/profile, encode and decode reports, GPU engine utilization, CPU, frame drops, latency |
| Chromium | Same with GPU encoding disabled, after restart | Software fallback or explicit error; no unintended capture or audio loss |
| Managed OBS | H.264, AV1 where available | Actual encoder backend and independent GPU video-engine usage; unavailable encoder fails cleanly |
| External OBS | H.264 and supported AV1 | Existing WHIP lifecycle, permissions, stop/reconnect, no credential logging |

Test Windows and Linux AppImage on X11 and Wayland, with an upstream Sharkord
client/server and Firefox in the baseline matrix. On unsupported hardware or
profiles record unsupported, not zero utilization. Collect GPU encode/decode
engine counters independently (e.g. vendor tooling or Windows Task Manager),
not just the GPU process CPU percentage. Run the existing synthetic benchmark
for a local encode/decode check and the real stream benchmark for receiver
samples; the synthetic loopback is not a real capture or SFU measurement.

Verify `bun run magic`, `bun run test`, client and desktop builds, and native
helper tests. Confirm source consent, single sender encoding, shared bitrate
limits, audio, cleanup and baseline interoperability. Keep 0059 and 0060
Prepared until the physical measurements and regression results are recorded.
