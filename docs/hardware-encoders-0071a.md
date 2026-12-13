# 0071a — Local hardware encoder selection

Status: Prepared; based on `31ec924f` (vibekord-dev). Integrate after the
0059–0070 Codex functional audit. No HEVC, mediasoup changes, server capabilities,
new network protocol or changes to Sharkord's baseline.

## Behavior

Desktop General → Screen share → OBS hardware encoder chooses Auto (default),
NVENC, Intel QSV, VA-API or AMD AMF. The optional local preference is stored in
`servers.json` desktop settings, independent of server and global media consent.
The shell-only IPC reads the preference and reports the local probe; remote
server views cannot enumerate GPU backends or write this preference. Old settings
without the field use Auto. Ordinary and Quick Stream managed capture use the
same preference; changes affect the next stream only. Auto preserves the
existing candidate order and fallback between **hardware** backends before
negotiation. Explicit selection tries only candidates of that backend, including
QSV variants, never software or a different codec/backend. The supervisor also
checks the actual helper backend marker before accepting a successful start.
No alternate WHIP token or source is selected automatically.

The local test is opt-in. The helper initializes its isolated libobs runtime,
creates an empty scene and requires actual encoded packets from the same texture
encoder candidates and settings used for managed streaming. It does not create
a capture source, open the portal, record audio or send network media. The
results distinguish usable, unavailable (no matching registered texture encoder)
and failed (registered but no successful packet probe). A failed/incomplete
process is not a hardware result. The UI tests H.264 and AV1 at 720p60/4000 kbps,
not the maximum supported resolution/bitrate. No probe runs during a managed
stream or another probe; capture cannot start while testing. An active backend
can be inspected by pressing the same button during a stream. The actual codec
and backend also remain in the existing sanitized native capture log.

The same startup probe still runs with the consented source and actual requested
quality at every managed start. The standalone probe is a snapshot, not an
authorization, guarantee of high-resolution encode or evidence of GPU utilization.
Chromium retains its existing automatic acceleration and software fallback;
encoder/decoder evidence in 0060/0067 is based on actual reported implementation.
Do not force browser GPU flags or guess NVENC/QSV from PCI vendor names.

## Platform and hardware boundaries

- Managed native desktop capture remains gated to Linux Wayland. Windows
  helper and X11 standalone diagnostics can be tested using the matching build;
  enabling their managed desktop capture is part of 0072/0073, not this patch.
- NVENC, QSV, VA-API and AMF use the existing OBS module registrations. The
  actual driver/module/texture support determines what is available. AMD AMF
  is normally Windows; Linux AMD generally uses VA-API. QSV availability
  depends on the OBS build/oneVPL and platform. Not every backend supports AV1.
- This selects a backend, not a physical adapter index. Hybrid systems can
  select e.g. QSV versus NVENC when both probe successfully. libobs still uses
  its existing graphics adapter and backend defaults; multiple cards of one
  vendor, cross-adapter texture transfer and zero-copy require independent tests.
- External OBS Studio remains configured in OBS; its encoder choice is not
  controlled by Vibekord. Receiver hardware decoding is selected by WebRTC and
  must be measured, not inferred from sender hardware.
- The GUI uses fallback English strings where a locale has no new key; the
  complete localization audit is 0085.

## Verification

Rebuild the helper using `apps/desktop/native/capture/README.md` and restage the
runtime for packaged tests. Test both a fresh and existing profile. On Linux
from the repository root, for a development helper:

```fish
apps/desktop/native/capture/build/vibekord-capture --hardware-probe 720p60 h264 4000
apps/desktop/native/capture/build/vibekord-capture --hardware-probe 720p60 av1 4000
apps/desktop/native/capture/build/vibekord-capture --hardware-probe custom:1440p:120 av1 25000
bun run magic
bun run test
```

Run the existing native CMake/CTest suite; then build the full helper and desktop.
Record exact OS, revision, libobs version, GPU(s), driver, actual codec and backend,
video engine utilization, capture/encode/receive/render FPS and latency. Follow
0071 on comparable quality settings. For each of NVENC/QSV/VA-API/AMF and both
codecs, record the results or unavailable reason (including missing driver/module).
Check Auto and explicit selection on dual-GPU hardware; select an unavailable
backend and verify failure without a silent alternative or stale native share.
Check Quick Stream, manual share, portal cancellation, audio selection, start/stop,
server/channel switches, helper crash, capture while probe is busy and app exit.
Try old helper with Auto (old CLI unchanged) and explicit backend (must fail).
Verify both directions with Sharkord peers, including actual receiver decoding;
unsupported decoder must not be presented as successful playback. Confirm that
local settings and probe details are not exposed through server-view IPC.

Isolated parser and selection tests are supplied, including strict protocol
completion, invalid input and no backend substitution. Native libobs build,
actual GPU probes, full workspace test and runtime/packaging verification require
the target checkout and hardware. Do not mark the roadmap Verified without them.
