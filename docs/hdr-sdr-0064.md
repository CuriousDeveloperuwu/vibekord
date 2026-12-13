# 0064: HDR-to-SDR tone mapping

Status: Prepared. Based on `vibekord-dev` at `0b643900` with 0059–0063
applied. The separate 0063a–0063c work is not included. No physical HDR
capture or encoded color validation has been performed.

## Implementation

The managed libobs helper already sets its compositing and output dimensions
from the selected profile, requests GPU conversion and outputs 8-bit NV12,
BT.709, limited range. Keep those settings. Use libobs's nominal SDR white
(300 nits) and HDR peak (1000 nits) explicitly; these are reference settings,
not the actual monitor luminance or a calibration of its SDR white.

The Windows native developer capture previously set `force_sdr=true`. In
OBS 32.0.0, DXGI takes a simple multiplier rather than the HDR-to-SDR draw
path when that flag is true, and WGC requests an 8-bit surface rather than
an HDR floating-point surface. With the flag disabled the source can retain
HDR precision and OBS can select the appropriate SDR composition path. OBS's
existing shaders handle the conversion; do not implement a separate PQ/HLG
shader or add a filter that could tone-map already-SDR input again. SDR
sources keep their regular path. The output and codec negotiation remain SDR.
The setting is intentionally not exposed as a new per-stream control.

References, reviewed at OBS tag 32.0.0:

- [DXGI monitor source](https://github.com/obsproject/obs-studio/blob/32.0.0/plugins/win-capture/duplicator-monitor-capture.c)
- [WGC implementation](https://github.com/obsproject/obs-studio/blob/32.0.0/libobs-winrt/winrt-capture.cpp)
- [libobs core API](https://github.com/obsproject/obs-studio/blob/32.0.0/libobs/obs.h)

The managed helper refuses an unexpected output format, color matrix or range
before selecting a source. The raw diagnostic reports the configured output
color and nominal levels, and aggregates the existing sampled luma grid into
below-black (<16), black (=16), white (=235), and above-white (>235) counts.
Legitimate black/white bars, ringing and the selected content affect these
counts. They are **not** proof of clipping, color accuracy, HDR input or actual
GPU utilization. No extra raw subscription, readback, pixel storage, or IPC
message is introduced during streaming. Existing token, portal, picker,
permission and codec behavior is unchanged.

Chromium and external OBS remain independent pipelines. `getDisplayMedia`
does not supply a portable HDR transfer/gamut contract, and CSS color filters
would affect local playback rather than the encoded stream. External WHIP
may already be tone-mapped or may be HDR; do not blindly convert it or rewrite
SDP/bitstream metadata. On Linux, compositor/PipeWire/OBS versions determine
what dynamic range is delivered: already-SDR buffers must not be tone-mapped
again. Windows native is still an opt-in developer build; this patch does not
enable a previously unsupported production backend. PQ/HLG and wide-gamut
content must be tested separately on the actual source and renderer.

## Validation

From the root on a machine with matching OBS headers and runtime:

```fish
cmake -S apps/desktop/native/capture -B apps/desktop/native/capture/build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build apps/desktop/native/capture/build
ctest --test-dir apps/desktop/native/capture/build --output-on-failure
```

The standalone `capture-luma-range` test covers empty counts, every possible
8-bit value, interior values and repeated endpoints. The existing diagnostic
`--capture-smoke` mode uses a real selected source; use its documented CLI
syntax for the platform. This diagnostic intentionally reads back NV12, unlike
managed encoded streaming. Move a small element so the existing changing-frame
check passes. Check `capture-output-color`, `capture-reference-nits` and the
sample counters. Do not compare raw smoke FPS with actual encoder throughput.

For the 0059 baseline and post-0064 run, hold source, encoder, resolution, FPS,
bitrate, GPU and display settings constant. Repeat each case at least three
times with real receiver playback and the 0062 rendering metrics:

| Source | Check |
| --- | --- |
| SDR BT.709 grayscale/ramp and color bars | No washed-out blacks, crushed shadows or unnecessary second tone map |
| HDR10/PQ 1000-nit ramp with 100/203/400/1000-nit patches and BT.2020 colors | Highlight separation, neutral grays, sensible gamut conversion |
| HLG and mixed SDR desktop/HDR game | No double mapping; report if compositor/capture does not deliver HDR |
| HDR off/on mid-share, resize and reconnect | Correct recovery or explicit failure, no permission bypass |
| Chromium and external OBS controls | No regression in already-SDR sources; document any HDR limitations |

Use a color-managed HDR source and known patches; visual inspection alone is
not a colorimetric test. Inspect a consented test recording at the receiver
using an appropriate scope or FFmpeg/ffprobe; check decoded luma/chroma and
primaries/transfer/matrix/range. Expected SDR signaling is BT.709 and limited
range when signaled, not BT.2020/PQ/HLG. If an encoder omits or mislabels the
metadata, record the exact codec/backend and do not mark it verified. Do not
infer an HDR transfer function from a histogram or force SDR signaling onto
an unverified stream. Compare GPU engine utilization and encode/decode FPS
against 0059 with a real desktop, not the standalone unit test.

Verify the Windows DXGI and WGC paths, an SDR/HDR receiver, Linux/Wayland
portal path and the unchanged Chromium fallback. The full native build and
all platform/physical measurements remain outstanding. Mark 0064 Verified
only after the acceptance criteria are demonstrated.
