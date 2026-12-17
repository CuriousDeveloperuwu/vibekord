# Local stream presentation

The appearance button on a received screen share or external video controls only
this viewer's rendering. Settings are opt-in, stored locally under a versioned
key per screen or external stream, and survive pinning/remounting. The default
is the original unprocessed stream. Reset restores it immediately. Neither
the receiver's MediaStream nor its codec, simulcast preference, transport,
audio, capture permissions, encoder or the upstream protocol is modified.

- Aspect ratio presets: original, 16:9, 21:9, 4:3 and 1:1, with horizontal and
  vertical position controls. A 3440x1440 source cropped to 16:9 shows
  2560x1440, with 440 pixels discarded from each side when centered.
- Cropping uniformly scales the decoded video and clips it at the viewport
  (including when WebGL is unavailable); Tailwind's default video size cap is
  disabled for the cropped video. Shader taps use the same source rectangle.
- Managed OBS can fit ultrawide or portrait sources into a fixed 16:9 encoder
  frame, leaving centered black bars. RC7 reports the actual source geometry
  over the scoped WHIP resource. Compatible viewers use that metadata to
  reconstruct the content rectangle and retain the user's crop preference
  across source changes. The relay retries the latest geometry with backoff
  (up to 30 seconds between attempts), reasserting it periodically without
  restarting media. Older servers without geometry support retain the manual
  content-ratio fallback. No pixel-based black-bar detection is attempted.
- NIS uses a scalar FP32 SDR fragment port of NVIDIA's SDK 1.0.3 directional
  scaler, edge map, 64-phase coefficient banks and USM. FSR 1 uses FP32 EASU
  and RCAS with noise suppression. CAS uses AMD's linear-light three-channel
  non-scaling algorithm. The MIT notices and upstream source links are in the
  ported shaders and coefficient table. These are not the vendors' optimized
  native compute implementations.
- For smaller output, browser bilinear resampling precedes enhancement. At
  native dimensions RCAS/CAS can run directly. Sharpness zero disables USM,
  RCAS or CAS while preserving the selected scaling.
- Rendering follows presented video frames, pauses when the card is hidden,
  paused or outside fullscreen, and releases GL resources. Output uses the
  displayed area, device pixel ratio and zoom, limited to 2x per source axis,
  4096 pixels per axis and 3840x2160 pixels total. Higher magnification is
  handled by CSS. A missing/failed WebGL2 context, unsupported texture or
  shader failure falls back to the normal video with the selected CSS crop.
  Software-only WebGL contexts may be rejected to avoid excessive CPU load.
- The original HTML video remains the source for audio-independent playback,
  visibility, statistics and native picture-in-picture. Native PiP shows
  the unprocessed, uncropped stream; the regular and fullscreen cards show
  the local enhancements. No additional encoding or network traffic occurs.
- The pipeline targets SDR video. HDR fidelity and hardware performance
  have not been established. GPU upload may involve driver-dependent copies,
  and the FP32 NIS port may be expensive on low-end GPUs.

## Verification

Base: `24aceb2375388f1268f9db2aa13722752d0be237` (vibekord-dev).

From `apps/client`:

```sh
bun test src/components/channel-view/voice/stream-presentation/__tests__/model.test.ts
python3 src/components/channel-view/voice/stream-presentation/__tests__/shader-smoke.py
```

The optional Python smoke uses system Mesa EGL and GLES libraries on Linux; it
does not require a Python package install or physical GPU. All five GLSL ES
programs compiled, linked and rendered on Mesa llvmpipe. Synthetic checks
covered flat-color preservation, crop boundaries, vertical orientation and
EASU/RCAS, bilinear/CAS and bilinear/NIS framebuffer sequences. Pure geometry,
preference normalization and pass selection assertions passed with Node 24
using a test adapter (Bun was not installed in the patch workspace).

The original integration passed seven Bun model tests and Mesa shader smoke.
For the RC5 crop fix, all nine model tests passed with the Node test adapter
and the five Mesa shader programs passed the smoke test again. The opt-in SFU
audio E2E now also checks that a square crop actually extends the decoded video
past the viewport without distorting its aspect. That browser integration test
has not yet been run against the patch.
On CachyOS (X11 and Wayland) and Windows, exercise
1080p60 and 3440x1440 streams with changing simulcast layers, different DPI,
fullscreen/zoom/pin, pause/resume, hidden tabs, stream end/restart, multiple
streams, unsupported/disabled WebGL and GPU context loss. Compare received
quality, audio/AV sync, p95 presentation delay, dropped frames, GPU/VRAM usage
and color with enhancement off. Test external WHIP and upstream Sharkord
compatibility without changing negotiated protocols.
