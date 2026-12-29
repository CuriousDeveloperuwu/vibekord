# Testing

Use a disposable checkout and data folder. Seeding deletes data, so never point a test
at a real server or profile.

## Every change

```sh
bun run magic   # lint, format, types
bun run test    # not plain `bun test`
```

Stop a running dev server first, the server tests need UDP port 40000.

```sh
cd packages/e2e
bunx playwright install chromium
bun run test:e2e
```

## Real audio and video

These run two real clients against the real SFU with generated media. They share the
seeded users, so run them alone.

```sh
cd packages/e2e
bun run seed:e2e
VIBEKORD_AUDIO_E2E=1 bunx playwright test audio-e2e stream-windows --workers=1
```

- `audio-e2e`: mono and stereo sound, mute, deafen, push-to-talk, clips and source switches.
- `stream-windows`: streams go on in fullscreen, picture-in-picture and the voice window,
  also next to a plugin window.

If joining voice times out, set `SHARKORD_WEBRTC_PORT=40200` and
`SHARKORD_WEBRTC_ANNOUNCED_ADDRESS=127.0.0.1`.

A synthetic pass does not say anything about microphones, speakers, capture or GPUs.
Count frames that are really shown: the current time of a live video also advances
while it is frozen.

## Sharkord and Vibekord together

`interop-0074` tests every pair of Sharkord, Vibekord, Chromium and Firefox in both
directions on both servers.

1. Build both products in separate checkouts and start two disposable servers with
   their own data, HTTP and WebRTC ports.
2. Put four local reverse-proxy origins in front, one for each client on each server.
   The client files come from the chosen product, the API and WebSocket from the server.
   `bun dev` does not work here, its client always connects to port 4991.
3. Copy `manifest.example.json`, enter the revisions, origins and accounts, and set the
   passwords in the variables it names.

```sh
cd packages/e2e
node interop-0074/run.mjs manifest.json one.json vibekord:vibekord:chromium:sharkord:firefox
node interop-0074/run.mjs manifest.json all.json
```

The stability run uses the same manifest. The numbers are minutes, reconnects and seconds
between samples.

```sh
node stability-0075/soak.mjs manifest.json smoke.jsonl 1 4 15
node stability-0075/soak.mjs manifest.json full.jsonl 60 10 60
```

## Streaming quality

Compare Chromium and OBS with the same source, codec, resolution, frame rate and bitrate,
at least three times each in alternating order. Export the benchmark of the receiver and
fill in a copy of `packages/scripts/src/streaming-audit.manifest.json`.

```sh
# a moving pattern with a clock to share, open http://127.0.0.1:8771
python -m http.server 8771 --bind 127.0.0.1 --directory packages/scripts/streaming-quality

bun packages/scripts/src/streaming-audit.mjs benchmark.json manifest.json > report.json
node packages/scripts/streaming-quality/compare.mjs benchmark.json manifest.json pairs.json > comparison.json
```

The exports contain channel and user ids. Keep them local.

For lag or blocky video, export the diagnostic reports of the sender and the viewer and
compare them with the server log of the same time. Rising NACKs at the server point to the
upload of the sender, a problem of a single viewer points to their download or computer.

## CPU and memory

Linux only. Pass the main processes to watch, and write `active:1` or `cooldown:1` to the
phase file while it runs.

```sh
echo idle:0 > phase
python packages/scripts/src/resource-audit.py sample --root client=PID --root server=PID \
  --phase-file phase --out samples.jsonl --seconds 3600 --interval 2 --pss
python packages/scripts/src/resource-audit.py report samples.jsonl > summary.json
python packages/scripts/src/compare-resource-audits.py before.json after.json
```

## Microphone processing

```sh
node packages/scripts/src/dsp-audit.mjs > dsp.json

ffmpeg -i speech.wav -ar 48000 -ac 1 -f f32le speech.f32le
node packages/scripts/src/dsp-audit.mjs --pcm speech.f32le --listen-dir listen > speech.json
```

## Packages and releases

```sh
python packages/scripts/src/audit-baseline.py > baseline.json
python packages/scripts/src/audit-features.py baseline.json > features.json
python packages/scripts/src/audit-distribution.py --require-client-build > distribution.json
```

- `audit-features` checks that no feature or upstream route got lost.
- `audit-distribution` lists what a build contains, see [Third-party parts](third-party.md).
- The native helper has its own steps in the
  [capture README](../apps/desktop/native/capture/README.md).
- The **Linux** and **Windows Package Audit** workflows build and check installers without
  publishing them. Installing them on a real system is a separate check.
