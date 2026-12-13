# 0068 — DSP quality assurance

Status: Prepared (offline subset tested). No production audio behavior or
settings are changed. This is an objective regression harness for the three
JavaScript worklets, not a validation of the entire microphone chain.

## Reproduction

Run from the repository root with Node 22:

```fish
node --test packages/scripts/src/dsp-audit.test.mjs
node packages/scripts/src/dsp-audit.mjs > dsp-synthetic.json
```

The default fixture contains deterministic harmonic bursts, quiet syllables,
sibilant-like noise and pauses. Four conditions (clean, quiet fan, loud fan,
broadband noise) and five processing combinations (bypass, de-esser 6 dB,
adaptive gain, gate, combined) generate 20 independent results. Every run starts
with new worklet state and uses 48 kHz mono 128-sample blocks. The combined
configuration approximates de-esser -> gain -> gate; it omits the native Web
Audio effects and noise-suppression engine. The VM loads production sources,
not copied implementations. JSON includes source and fixture hashes, platform,
Node version, condition, mode and per-block timings. It does not contain PCM,
source names, capture devices or credentials.

To compare a consented, clean speech recording or a generated speech fixture,
convert a clip of at most 30 seconds to 48 kHz mono raw float32 little-endian PCM.
Use a new local directory for optional listening files:

```fish
ffmpeg -i clean.wav -ar 48000 -ac 1 -f f32le clean.f32le
node packages/scripts/src/dsp-audit.mjs --pcm clean.f32le --listen-dir dsp-listening > dsp-speech.json
```

For a reproducible machine-generated speech fixture:

```fish
espeak -v en-us -s 150 -w speech.wav 'The quick brown fox jumps over the lazy dog. Quiet speech, sharp sounds, and short pauses.'
ffmpeg -i speech.wav -ar 48000 -ac 1 -f f32le speech.f32le
node packages/scripts/src/dsp-audit.mjs --pcm speech.f32le --listen-dir dsp-speech-listening > dsp-tts.json
```

Use a new output directory per run. WAV files contain local audio; do not
commit recordings or publish them without permission. The optional CLI path
and audio never leave the machine. WAV exports are 16-bit listening copies;
metrics are calculated on the float output before quantization.

## Metrics and limitations

- A strong chirp probe finds the algorithmic sample offset by normalized
  correlation; a weak/ambiguous correlation aborts. This is not device,
  worklet scheduling, WebRTC or end-to-end delay.
- Active blocks are selected by reference RMS >= 0.0005. Reference SNR is
  calculated after alignment and includes gain changes and intentional
  processing. Scale-invariant SDR is a gain-insensitive waveform proxy; it
  is not PESQ, POLQA, STOI, DNSMOS or a listening score. Exact/undefined dB
  values are null, with exact matches explicitly marked. Do not rank speech
  quality from one number.
- Pause RMS compares the final 300 ms (less the measured delay) with the
  corresponding input window. Peak and clipping count use all float samples.
- VM p50/p99 processing times are informational host timings, not browser
  real-time guarantees; no GPU/CPU load estimate is inferred from them.
- Fault tests cover missing input, disabling/re-enabling the gate, malformed
  configuration, raw diagnostic isolation, clipping-hold recovery and invalid
  inputs to the harness. They do not simulate browser processorerror events,
  model initialization failure, device changes or the complete graph lifecycle.

## Observed offline baseline

Node 22.16.0, Linux x64; 8 tests passed. The three source files used in the
isolated run matched the repository's Git blob hashes. Both 20-case matrices
completed (synthetic and eSpeak-generated speech), with 21 local listening WAVs
for the latter. No human listening assessment has been performed.

| Observation | Result |
| --- | --- |
| Bypass, de-esser, gain chirp offset | 0 ms |
| Gate and combined chirp offset | 720 samples / 15 ms |
| Synthetic quiet fan pause RMS, bypass -> combined | 0.000965 -> 0 |
| Synthetic loud fan pause RMS, bypass -> combined | 0.012061 -> 0.024021 |
| eSpeak loud fan pause RMS, bypass -> combined | 0.012040 -> 0.021182 |
| eSpeak loud fan active SI-SDR proxy, bypass -> combined | 18.50 -> 13.22 dB |

The adaptive gain can amplify continuous background noise in this isolated
configuration. This is a candidate for further investigation with the full
noise-suppression chain, not proof of a production regression. The gain and
gate settings were chosen for the audit, not asserted to be universal defaults.

## Remaining acceptance checks on real hardware

1. Capture repeatable clean and noisy speech fixtures with consent, including
   quiet onsets, sibilance, keyboard, fan, background speech and echo. Use
   identical source and playback levels; record exact revision, hardware,
   browser, engine, settings and environment. Retain the unprocessed reference.
2. Exercise off/browser NS/RNNoise/DeepFilterNet and EQ, gain, de-esser,
   compressor, limiter, gate and AEC independently and together. Record actual
   active DSP engine and fallback, not just the requested setting. Measure
   complete graph latency with an independent loopback reference and report
   median/p95 and uncertainty. Use an appropriately validated speech metric
   on natural speech where available, including clean-reference degradation.
3. Conduct blinded, level-matched listening comparisons for noise, intelligibility,
   pumping, clipping, missing consonants and artifacts. Do not mistake silence
   for improvement. Include multiple speakers and input levels.
4. Inject worklet load and runtime failures, model initialization errors,
   suspended context, missing devices and overload. Verify existing fallback,
   recovery, mute/PTT behavior, teardown and privacy. Test Firefox and Chromium,
   Windows and Linux including real hardware. Record actual measured latency
   and quality; no acceptance threshold is claimed from the synthetic fixture.
5. Run the existing full Bun suite and client/desktop/server builds. These were
   not available in the isolated environment. The patch was checked against
   reconstructed documentation context, not a complete checkout.
