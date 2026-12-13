# 0073 — Linux AppImage, PipeWire and portal acceptance

Status: Prepared. Based on `1afae36aec70b865fc252e3f9a0bc0e77ac5ae79`
with the 0072 roadmap entry applied first. No mediasoup, server protocol,
codec negotiation or default capture engine change.

## Changes and boundaries

- The manual Linux Package Audit workflow builds a clean x64 Chromium-only
  AppImage, checks the unpacked and extracted layouts, and uploads an audit
  artifact only. It never publishes a release. The verifier checks ELF
  architecture, executable permissions, ASAR and the unpacked venmic native
  addon. For a locally staged OBS build, it also compares hashes of every
  runtime file, validates the marker, checks the module allowlist and rejects
  symlinks in the runtime. These are structural checks, not ABI or GPU proof.
- Linux runtime staging includes the optional `linux-capture` module for X11
  inventory diagnostics. It checks dependency resolution for all staged shared
  libraries in addition to the helper and modules. A failed replacement retains
  the previous runtime (or a recoverable `.runtime-stage-backup-*` directory
  if restoration fails). Do not stage concurrently with packaging or capture.
  The remaining host libraries and redistribution/license obligations still
  need review; this is not a universal cross-distro OBS runtime.
- Failed initial venmic/PipeWire initialization can be retried on demand after
  five seconds. The shared audio-route lease preserves the previous owner when
  unlink throws; new links cannot replace an active route, and failed cleanup
  must succeed before a new route can be linked. Failed link attempts also
  attempt cleanup. This protects JavaScript ownership and error paths; venmic's
  asynchronous PipeWire operations still need real graph and receiver checks.
- Chromium virtual-microphone acquisition releases its acquired route if no
  live track is returned, stops unused tracks and does not log the device ID.
  It never substitutes a physical microphone. A denied start does not issue a
  stop for a route it did not acquire.
- **Native managed OBS remains Wayland-only.** On X11 the established Chromium
  screen/window capture path remains supported; native `--probe` and local
  hardware diagnostics can be used separately. Do not enable managed X11 by
  changing the platform check alone: the native source currently depends on
  the PipeWire screen-cast portal. X11 or a Wayland session alone does not prove
  portal/backend support. The Windows experimental gate from 0072 is untouched.

## Run the isolated checks

From the repository root:

```fish
python apps/desktop/native/capture/verify-linux-package-test.py
bun test apps/desktop/src/main/screen-share/__tests__/audio-lease.test.ts
python apps/desktop/native/capture/linux-session-audit.py
bun run magic
bun run test
```

The session audit queries only ScreenCast D-Bus properties (version, source and
cursor masks) and whether `pw-cli info 0` / `pactl info` succeed. Missing tools,
timeouts and invalid responses remain explicit. It does not start a screen-cast
session or read capture frames. The source mask interpretation follows the
[ScreenCast portal specification](https://flatpak.github.io/xdg-desktop-portal/docs/doc-org.freedesktop.portal.ScreenCast.html).
An advertised window/monitor type is not proof that the compositor will grant
permission or deliver valid frames. Record failures separately from unavailable
features. No raw device list or session/display addresses are exported.

## Build and check the AppImage

Use a clean checkout/build directory (no prior `dist` artifacts). On CachyOS or
another supported target distribution, install the normal build dependencies as
in the native capture README. Do not remove the user's existing OBS installation
or change their portals/desktop configuration to make the test pass.

For the Chromium-only audit build, verify that `native/capture/runtime` is not
present in the desktop directory. The dedicated workflow uses a fresh checkout.
For native tests, build with the installed matching OBS SDK and stage as in
`apps/desktop/native/capture/README.md`:

```fish
cmake -S apps/desktop/native/capture -B apps/desktop/native/capture/build
and cmake --build apps/desktop/native/capture/build
and ctest --test-dir apps/desktop/native/capture/build --output-on-failure
and python apps/desktop/native/capture/stage-linux-runtime.py
and bun run --filter '@sharkord/desktop' package:dev-linux
```

Verify the native unpacked package against the staged tree:

```fish
python apps/desktop/native/capture/verify-linux-package.py \
  --root apps/desktop/dist/linux-unpacked \
  --staged-runtime apps/desktop/native/capture/runtime
```

Omit `--staged-runtime` for a Chromium-only build. Use `--arch arm64` for an
explicitly built arm64 package. For the actual AppImage, extract a **trusted,
locally built** artifact in an empty temporary directory with its
`--appimage-extract` option. Run the same verifier on the resulting
`squashfs-root`, supplying the absolute AppImage path via `--appimage`, and the
absolute staged runtime path if applicable. This checks the extracted package;
passing only the ELF header is not a filesystem-content validation.

Run the staged helper `--probe` and `--hardware-probe 720p60 h264 4000` /
`--hardware-probe 720p60 av1 4000` with `LD_LIBRARY_PATH` set to the staged
`lib` directory. Repeat for the actual packaged helper on the target system.
Use a separate test account or VM with GPU access and host dependencies; verify
that no OBS host library is needed. A successful package audit does not prove
that the addon, libraries, modules, driver or helper can initialize.

## Physical test matrix (not yet run)

Record exact revision, AppImage hash, distro/kernel, desktop/compositor, portal
backend and version, PipeWire/WirePlumber/pipewire-pulse, GPU/driver, Electron
and OBS versions. Use private test servers and generated/self-recorded content.
Run both dev and packaged builds, with a second receiver that can report actual
frames and audio (0070/0071).

| Scenario | Expected |
| --- | --- |
| X11 Chromium: display and window, audio off | Explicit source choice, visible frames, no audio |
| Wayland Chromium: display and window | Actual compositor portal permission; cancellation and revocation end only the intended share |
| Wayland native OBS: H.264 and AV1 | Actual source consent and selected hardware backend, valid video/audio at receiver |
| X11 native diagnostics | Record module/encoder registration and real probe separately; no managed OBS availability claim |
| PipeWire system audio | Only authorized playback scope, no Vibekord voice echo or mic |
| Chromium app audio: two same-binary Wine/Steam apps | Only selected process; disappearing process never broadens to system audio |
| Native app audio | Explicit executable scope (all matching instances); no microphone or hidden system fallback |
| Missing/late PipeWire or pulse service | Clear failure or video-only Chromium; retry on demand after service becomes ready |
| Link failure, unlink failure, virtual source missing | No second active lease; stop tracks and retry cleanup, no unfiltered fallback |
| Quick Stream / ordinary capture, stop, leave, switch server, restart | Correct owner, source and audio scope, no leftover producer/helper/audio route |
| AppImage on clean same-distro environment | Actual startup, settings, venmic, portal and native helper behavior without host OBS |
| Linux upstream client/server pairings | Ordinary negotiated media continues without fork handshake |

Before and after each run inspect the local PipeWire graph for lingering links
and virtual source lifetime; check the receiver with distinct non-private test
tones and mute/PTT. Do not publish raw graph output, device labels or window
names. Verify headset/speakers, default-output changes, EasyEffects/virtual
sinks, Wine/Proton, portal permission denial and source closure. Use comparable
Chromium/native measurements for 0071, and the lifetime tests in 0075.

## Validation performed for this patch

Synthetic package/rollback and portal-response tests, and isolated audio-lease
logic tests, are supplied. They do not execute the real portal, venmic, SFU,
OBS helper or AppImage. Full Bun gates, native build, real AppImage build and
physical Linux desktop tests must be run before this roadmap row is Verified.
