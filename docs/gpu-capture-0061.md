# 0061: GPU-efficient capture

Status: Prepared. Based on `vibekord-dev` commit `0b643900` with 0059 and
0060 applied. No physical GPU or desktop portal was available during patch
preparation. No performance gain or zero-copy result is claimed.

## Implementation

Chromium previously passed ideal resolution and frame rate to `getDisplayMedia`.
The selected surface could therefore deliver a larger or faster track than the
requested quality. Before preview or encoder creation, the client now checks
reported track geometry. It requests ideal and maximum width, height and frame
rate on that same track if a reported dimension or frame rate is too high.
This allows the browser to downscale/decimate before downstream consumers,
without adding a canvas, frame readback, duplicate stream or software converter.
The actual capture backend may still acquire the source at its native size.

A rejected constraint retains the current track and existing encoder bitrate
and frame-rate limits. Missing geometry is not treated as proof of compliance.
The `screen: capture limits` diagnostic records numeric before/after geometry
and a status, not the source name or device ID. `requested` means the request
resolved with no reported overshoot; it does not prove a GPU path. `unchanged`
can mean the browser did not expose settings. This is a startup check only;
window resizing and later adaptation must be measured, not assumed bounded.
See the [W3C Screen Capture specification](https://www.w3.org/TR/screen-capture/)
for aspect-preserving downscaling, frame decimation and constraint semantics.

The existing native libobs helper already sets base/output dimensions to the
same target, requests GPU NV12 conversion, and uses texture-capable encoders.
The raw NV12 callback is used by the explicit capture smoke test only, not by
managed WHIP. Do not remove the local hardware encoder probe: it runs before
consuming a single-use token and protects the fallback path. The Electron debug
log now accepts only fixed numeric source/output size markers from the helper
when `VIBEKORD_NATIVE_CAPTURE_DEBUG=1`; it does not forward arbitrary stdout.
No change to the portal, Windows source selection, capture permissions, audio
routing, desktop bridge, codecs or WHIP lifecycle is made.

Texture-capable encoding, GPU conversion and equal canvas/output dimensions
are not proof of DMA-BUF import, GPU-local textures or zero-copy. The PipeWire
portal may negotiate shared memory, and hybrid GPU paths may stage data in RAM.
The existing managed libobs helper is Linux Wayland-gated; its Windows CLI
support is not equivalent to a shipped Windows desktop integration. Native
Windows region selection remains open, as does the broader 0063 source lifecycle.
See [native capture build instructions](../apps/desktop/native/capture/README.md).

## Validation against 0059 baseline

1. Run the existing [0059 audit](streaming-audit-0059.md) before and after the
   change, with the same sender/receiver, scene, codec, bitrate and driver.
   Alternate order, three runs per condition. Include 4K/120 Hz source to
   1080p60 output, ultrawide and portrait windows, small windows and 144p/1 FPS.
2. Test Electron AppImage on X11 and Wayland, Windows Electron, and Chromium
   and Firefox browsers. Check the browser source chooser/portal cancellation,
   denial, closing a source during startup, voice disconnect, audio selection,
   and League replacement. Do not grant screen capture by another path.
3. Compare actual capture settings, encoded dimensions/FPS, render FPS, drops,
   latency, CPU, GPU engines, RAM/VRAM, and game frame time. Missing values are
   unavailable, not zero. Check smaller sources are not enlarged by this change.
4. Check native debug output in a real Wayland session; compare source geometry
   with the selected output and existing progress metrics. Test portal denial,
   no hardware encoder and stop/cleanup, then Chromium fallback. For Windows,
   test the CLI picker separately and leave region capture unverified.
5. For zero-copy evidence, use platform GPU/driver tracing: PipeWire negotiated
   buffer type and GPU upload/readback activity on Wayland; GPU copy engines and
   capture/encode activity on Windows. Do not change flags or force capture
   backends based on a single synthetic result.
6. Run `bun run magic`, `bun run test`, client/desktop builds, native build and
   CTest. Record exact revisions and real platform measurements in the roadmap
   before marking 0061 Verified. Continue to preserve mixed Sharkord peers.

## Local preparation checks

The new capture-limit and native geometry parser tests are hardware-independent.
They exercise overshoot, unchanged/unknown settings, fallback and malformed
helper output. They do not prove browser constraint behavior or GPU throughput.
