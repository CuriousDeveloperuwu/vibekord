# Vibekord native capture helper

Milestone 0030: an independent C++17 process linking directly to libobs, not
launching OBS Studio or using OBS WebSocket. The existing Electron screenshare
and the server WHIP endpoint are unchanged. This is a development probe and local capture smoke test, not
an integrated streaming engine yet.

## Linux development (Arch/CachyOS)

The distro's native `obs-studio` package provides the libobs development files,
OpenGL backend and core modules. Keep it at the same installed version as its
modules. Flatpak OBS alone does not provide the native build dependencies.

Install missing packages through the normal full-system Arch upgrade workflow
(`obs-studio`, `cmake`, `ninja`, `gcc`, `pkgconf`, `wayland`, `libx11`, `glib2`). No OBS
window needs to be open. Do not copy modules from another OBS version.

From the repository root, in the logged-in graphical session (not sudo):

```fish
cmake -S apps/desktop/native/capture -B apps/desktop/native/capture/build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build apps/desktop/native/capture/build
ctest --test-dir apps/desktop/native/capture/build --output-on-failure
./apps/desktop/native/capture/build/vibekord-capture --probe
```

The CLI tests check argument handling without a display. The manual probe
initializes libobs, the native display, GPU video and audio, loads an explicit
set of installed core modules, and prints registered input/encoder/output type
IDs. Successful termination prints `shutdown\tok` and `probe\tok` (tab-separated)
and returns 0. Missing optional encoder/output modules are reported rather than
silently treated as available. An unsuccessful core initialization or lack of
capture/encoder registrations returns nonzero. Module logs go to stderr.

The probe does not instantiate any capture sources, start recording, access a
screen portal session, create encoders or send any network stream. A listed
encoder ID is not a successful hardware encode test. A listed input ID is not a
list of actual windows/displays. Those checks belong to later milestones.

The default module paths support both the OBS 33 core layout and the earlier
Arch `obs-plugins` layout. For another installation, configure both
`-DVIBEKORD_OBS_MODULE_DIR=/absolute/path/to/modules` and
`-DVIBEKORD_OBS_MODULE_DATA_DIR=/absolute/path/to/data`. The graphics library
can be overridden with `-DVIBEKORD_OBS_GRAPHICS=/absolute/path/to/libobs-opengl.so`.
Use only trusted modules and runtime libraries from the same OBS build. The
probe never loads user plugin directories or uses OBS Studio's configuration.

### NVIDIA encoder discovery

OBS starts `obs-nvenc-test` beside the running helper. On Arch/CachyOS the
matching executable is installed at `/usr/bin/obs-nvenc-test`. CMake creates
its symlink in the build output directory automatically, including when
building the helper target directly. A custom installation can supply
`-DVIBEKORD_OBS_NVENC_TEST=/absolute/path/to/obs-nvenc-test` from the same
OBS runtime. Do not mix OBS versions. If the executable is missing, the
probe can still report other available encoders. The symlink is for local
development only, not for distribution.

## PipeWire capture smoke test (0031)

```fish
./apps/desktop/native/capture/build/vibekord-capture --capture-smoke
```

Run from the logged-in graphical session. Select a monitor or window in the
system portal within 60 seconds. Move a visible window or play moving content
for 10 seconds. The helper creates the unified PipeWire source, attaches it to
an OBS scene, and fits it into the existing 1280x720/60 output. It does not
reuse OBS Studio settings or saved portal restore tokens. Ctrl+C or SIGTERM
stops the test; cancellation, timeout or inactive source returns nonzero.
The raw callback is disconnected, the output channel cleared, and the scene
item removed before the public scene is removed from the main canvas. Then the
scene/source references are released and deferred destruction is awaited while
libobs and its modules are still initialized. Test normal completion and Ctrl+C
or portal cancellation before proceeding to encoding.

The report includes source dimensions, composed output dimensions, delivered
raw-frame count/rate, sampled luma changes and non-black frame count. A static
or entirely black source fails the smoke test intentionally. Success prints
`shutdown\tok` and `capture-smoke\tok`. Raw readback is for this diagnostic
only: composed FPS is not actual unique capture FPS or encoder performance.
The sample grid can miss small changes, and source dimensions alone do not
prove ongoing capture or reliably detect portal revocation. No pixel data,
hashes or restore tokens are exported or saved. No encoder, output or network
stream is started. The command can be run again to choose a different source;
long-lived source switching and Windows capture are not implemented yet.

## NVENC encoding smoke test (0032)

```fish
./apps/desktop/native/capture/build/vibekord-capture --encode-smoke
./apps/desktop/native/capture/build/vibekord-capture --encode-smoke-av1
```

Run the commands separately. Both use the same portal-selected source and
720p60 NV12 composition as 0031. The H.264 and AV1 tests explicitly request the
registered NVENC texture encoder, with CBR 4000 kbps, P5, no B-frames or
lookahead and a two-second keyframe interval. These are diagnostic profiles,
not production defaults. No software encoder is silently selected by the
helper. OBS itself may reroute to non-texture NVENC; check the libobs logs for
that fallback. Encoder registration or the requested ID alone does not prove
that the texture path was used. The output counts delivered encoded video
frames and bytes for ten seconds. It never writes media or sends a stream.
No raw frame subscription is used in this test, so it does not deliberately
introduce a CPU readback. The measured FPS/bitrate includes encoder startup
and is not a benchmark of unique capture frames or image quality. Source
visibility was checked separately by 0031; encoded packet counts cannot
prove that the encoded picture is not black. A successful shutdown prints
`encode-smoke\tok` or `encode-smoke-av1\tok`.

This milestone tests NVIDIA on Linux first; automatic cross-vendor hardware
selection, controlled software fallback and configurable production profiles
remain to be implemented. No WHIP transmission or audio encoding yet.

## Scope and distribution

Linux only for now. Production source switching, general encoder selection, WHIP output,
Electron supervision/IPC, audio routing and Windows capture are separate
milestones. The eventual package must carry its own matching OBS runtime and
required modules; this development setup deliberately uses the installed ones.
The helper source is GPL-2.0-or-later. Before distributing binaries, include the
applicable license texts, corresponding source and build instructions for the
helper and bundled OBS components; review the other bundled dependency terms.

References: https://docs.obsproject.com/frontends and
https://docs.obsproject.com/reference-modules .

## 0033: local video-only WHIP smoke test

Start the isolated Vibekord test server at `http://127.0.0.1:4991`, join a
voice channel and generate a fresh native-share token in the client. Use
Fish to pass the bearer through stdin without putting it in the command line,
shell history, environment or a file:

```fish
read --silent --prompt-str 'WHIP token: ' whip_token
printf '%s\n' "$whip_token" | ./apps/desktop/native/capture/build/vibekord-capture --whip-smoke
set -e whip_token
```

Select a monitor or window in the portal. The helper uses the same 720p60,
4 Mbit/s H.264 NVENC settings as the encoding smoke test, with no audio.
It streams for 30 seconds after the first sent video bytes (or until Ctrl+C),
then stops the OBS output and releases the service, encoder and capture.
Check the actual picture in a second voice client and that the native share
is removed on stop. Sent bytes are not proof of receiver decoding. A fresh
token is needed for every attempt; automatic reconnect is disabled.

This diagnostic only targets the trusted local server. Before supporting
remote servers, review the OBS WHIP plugin's authenticated redirect and
resource-URL handling. Never pass a bearer as an argument or persist it.
The server now returns HTTP 200 on successful DELETE (0033a), matching OBS.
Verify the server/session state.

## 0034a: managed helper lifetime (local development only)

`--whip-managed` uses the same fixed local WHIP endpoint and video profile
as `--whip-smoke`, but has no 30-second limit. Its supervisor must supply a
pipe or Unix socket on stdin, write the 64 hexadecimal token characters
plus a newline, and keep the pipe open. Do not send further commands on that pipe. Closing
it (including supervisor death), SIGINT or SIGTERM requests shutdown. During
HTTP negotiation, cancellation waits for the existing negotiation deadline;
the supervisor must allow time for OBS to stop and release its resources.

Machine-readable stdout markers (tab separated): `managed\t1` declares
protocol version 1, `managed\tstreaming` means first local sent video bytes,
`managed\tstopping` indicates normal stream stop, and `managed\tcancelled`
indicates cancellation before streaming. Success still requires process exit
and normal OBS shutdown if initialized; stdout markers alone are not proof
of receiver video.
When the parent dies, the helper ignores SIGPIPE to let cleanup proceed even
if the log pipes have closed. The helper is still localhost-only, H.264 NVENC,
video-only, and not wired to Electron yet.

Fish manual test: supply a fresh token and keep the pipe open for 60 seconds.
The 60 seconds start before source selection, not at first transmitted frame.

```fish
read --silent --prompt-str 'WHIP token: ' whip_token
begin
    printf '%s\n' "$whip_token"
    sleep 60
end | ./apps/desktop/native/capture/build/vibekord-capture --whip-managed
set -e whip_token
```

The stream should continue beyond 30 seconds when selected promptly, and
close normally when stdin reaches EOF. Keep the existing smoke tests intact.

## 0034a.1: H.264 late-join compatibility

For WHIP, explicitly enable NVENC `repeat_headers`, as OBS's own WHIP
service does when applying encoder settings. This repeats SPS/PPS with
IDR pictures so a receiver joining after stream start can synchronize.
Keep the existing two-second keyframe interval, zero B-frames and bitrate.
Test with the viewer connected before stream start, and separately by
joining after at least ten seconds of streaming. In the server diagnostics,
look for increasing `keyframesSeen` and viewer outbound packet counts;
confirm the actual picture. No server or browser changes are needed for
this test. The fix is shared by `--whip-smoke` and `--whip-managed`.

## 0034b: Desktop integration (local development)

Build the helper as above and rebuild client, server and desktop. Launch
Electron from the desktop package in development mode (not a packaged app).
Add `http://127.0.0.1:4991` as the server, join voice, click OBS, and click
Start OBS screen share. The current H.264 NVENC 720p60 video-only profile
is unchanged. Choose the source through the Wayland system dialog. No
manual token or external OBS Studio is needed. Stop via the OBS menu or
the ordinary screenshare stop control. Leaving voice, disconnecting,
navigating away, or closing the renderer closes the helper's stdin.

Only the active local development view may start a helper; no paths or
endpoints are accepted from the renderer. The supervisor permits one helper
at a time and waits for process exit. The normal server authorization still
applies. Production/remote WHIP, other encoders, sound, packaging and local
preview are not part of this patch. Web clients keep the external OBS flow.

Server RTP diagnostics retain the existing bounded keyframe recovery checks
(first 120 seconds). Default output is one compact summary at first sample
and every 15 seconds. Set `SHARKORD_NATIVE_RTP_DEBUG=true` on the test server
to restore full RTP dumps. Lifecycle, failures and explicit keyframe requests
are still logged. The helper's raw stdout/stderr are not forwarded to the
server; only fixed status markers are consumed by the desktop supervisor.

## 0035: selectable native profiles (local development)

The OBS menu now selects a fixed resolution/FPS/CBR bitrate preset and
NVENC H.264 or experimental AV1. The default remains H.264 720p60 4 Mbps.
Profiles are validated in the desktop supervisor and again in the helper.
No arbitrary executable, endpoint, encoder ID, or settings are accepted.
The bearer stays on stdin, and legacy bridge clients keep the default.
The managed CLI also accepts e.g. `--whip-managed 1080p60 h264`.
The server accepts AV1 Main only when its router supports it. H.264
negotiation is unchanged; higher resolution/FPS compatibility depends on
the actual OBS SDP and receiver. Do not count unsupported profiles as
successful benchmarks. This patch does not add remote endpoints, audio,
other GPU vendors or packaging. Rebuild the CMake helper, client, server
and desktop before testing. Test the default, then 1080p60 H.264 and AV1,
including a late viewer; do not treat successful encoder start as proof
of receiver decoding or of unique capture FPS.

## Custom native bitrate

The managed OBS menu accepts an integer CBR target from 500 to 100000
kbit/s, independently of resolution, FPS and codec. Choosing another
preset restores its default bitrate. The override applies at stream start;
stop and restart to change it. The CLI accepts e.g.
`--whip-managed 1080p60 av1 12000`. Older CLI invocations retain their
preset defaults. The desktop validates the override and the helper checks
it again before initializing libobs. Server bandwidth limits remain unchanged.

## 0036: optional native audio (Linux development)

Audio is off by default. In the OBS menu choose System audio or use Find apps
while the target application is playing sound, then select its executable.
Multiple instances of that executable share the selection. The existing venmic
singleton links PipeWire playback streams excluding Vibekord's own output and
input devices. It keeps an exclusive lease until the native helper exits.
The helper opens only the `vencord-screen-share` virtual source through
pipewire-pulse (OBS linux-pulseaudio) and sends stereo 48 kHz Opus at 128 kbit/s
using the existing WHIP audio+video output. No automatic microphone or unfiltered
monitor fallback is allowed. The virtual source must deliver samples before
starting WHIP; start audio playback before testing. Rebuild the CMake helper, desktop and server/client.
Test silent video, system audio, selected application (play a second unrelated
application and voice audio to check exclusion), portal cancellation, stopping,
and repeated starts with both video codecs. This is not yet a bundled runtime;
actual module availability and audio delivery must be verified on the host.

## 0037: real stream A/B measurement

The viewer's voice controls have a Benchmark popover. Use the same sender,
receiver, monitor/window, workload, audio setting, resolution, FPS, bitrate
and codec for each engine. Keep the stream visible in the same pinned/grid
layout. Start a normal Chromium or native OBS screen share, choose its target
profile/bitrate in the viewer panel, then Run. The panel automatically warms
up for 15 seconds and measures actual received RTP and video presentation
for 60 seconds. Stop/switch the sender manually (Wayland consent remains
required); alternate engines, three runs each, with a cooldown between runs.
Results survive stream restarts in the same page; export JSON before reload.
The median table groups by sender, target profile, bitrate, negotiated codec
and audio presence. Actual received resolution and fmtp differences are
reported. Missing stats are null. A stopped/replaced consumer, hidden page,
changed source element or invalid counter aborts instead of saving a result.
The JSON contains one-second RTP samples, decoded/presented FPS, byte-rate,
drops, observed presentation gaps, decoder/jitter-buffer timings and supported
freeze counters. The 1% low is calculated only when frame callbacks were not
skipped; it is not game FPS. Native helper totals are logged once in the
desktop log at clean stop. They are whole-stream diagnostics, not time-aligned
with the viewer measurement window. The existing Chromium sender statistics
remain available. This is the first actual-stream benchmark, not automatic
source switching, synchronized GPU/CPU/game telemetry, SSIM/VMAF or a measured
end-to-end latency test. Do not mix synthetic benchmark results into it.

## 0038: remote WHIP and shared screen-share dialog

In a supported Wayland development build, the normal Share Screen dialog
selects OBS or Chromium. OBS is the initial choice when the built helper is
available; otherwise the existing Chromium path is used. Native settings are
selected in the same dialog (including bitrate and application/system audio).
The OBS token-copy popover is no longer mounted by the voice toolbar. The
manual helper smoke commands and server WHIP API remain available.

The main process derives the WHIP origin from the configured server view.
HTTPS is required outside loopback, with normal certificate and hostname
validation. The relay binds an ephemeral IPv4 loopback port and supplies a
separate random local bearer to libobs over stdin. It forwards only the one
SDP POST and the associated DELETE, rejects all upstream redirects and accepts
only a same-origin `/whip/native/<uuid>` Location. The helper receives only a
loopback port, never the remote URL or remote bearer. HTTP is allowed for
literal loopback (including localhost mapped to IPv4). Media still flows
through the negotiated WebRTC transport, not the HTTP relay. The reverse proxy
must preserve HTTPS origin information and support WHIP POST/DELETE; the server's
announced ICE candidates and UDP ports must be externally reachable.

If the helper exits, the supervisor also attempts resource DELETE and releases
its audio routing. Failed negotiations require a fresh token. Automatic source
recovery/reconnect and network-driven bitrate adaptation are not implemented;
no token is replayed and the user explicitly starts a new share after failure.
The OBS WHIP plugin's existing metrics do not provide a reliable available
uplink bandwidth estimate. Rebuild the CMake helper and the client/desktop.
For the temporary benchmark toolbar button, build the client with
`env VITE_VIBEKORD_BENCHMARK=1 bun run --filter 'client' build`. A normal build
without that variable hides the button. Server and desktop need the updated
client assets and desktop bridge respectively.

## 0039: Linux hardware encoder selection and local runtime staging

The managed helper tries registered NVENC, QSV and VAAPI texture encoders for
exactly the chosen H.264 or AV1 codec. A short in-memory encode probe of the
selected source and profile runs before the single-use WHIP POST. Only a
successful probe selects a backend. The desktop logs the selected backend;
no silent software encoder or codec substitution is made. On an unsupported
profile the share fails cleanly and Chromium remains available. The NVENC-only
CLI smoke commands still work as before. QSV bitrate above 65535 kbit/s is
rejected rather than overflowing the OBS 32 implementation's 16-bit field.
The alternative Intel/AMD paths require hardware testing, including late join,
SPS/PPS repetition, correct codec profile, audio and high-bitrate stability.

For a **local Linux x64 package test**, build the CMake helper on the same
distribution you plan to test, then run these commands from the repository root:

```sh
python3 apps/desktop/native/capture/stage-linux-runtime.py
bun run --filter '@sharkord/desktop' package:dev-linux
```

The staging script copies only explicitly allowlisted OBS modules, their data,
libobs and OpenGL libraries, the helper, and available GPU test executables from
one trusted OBS installation (defaults: `/usr/lib`, `/usr/share/obs`, `/usr/bin`).
It checks that the helper resolves libobs from the requested library directory,
and checks ELF dependencies in the staged runtime. `--lib-dir`, `--data-dir`,
`--bin-dir` select a different matching installation; `--extra-lib` explicitly
adds a trusted dependency under its needed SONAME if appropriate. `ldd` is run
on trusted local binaries only. The generated `runtime/` directory is ignored
by Git. The local packaging command requires the staged helper, verifies the
packaged runtime, and writes the AppImage to `apps/desktop/dist/linux-native/`.
The Wayland helper uses the bundled OBS libraries, modules and data from
`resources/native-capture/runtime`. Do not delete the distro
OBS package on your daily system just to test this; use a clean same-distro VM
with the required GPU access and host dependencies instead.

### Local OBS preview

The managed helper taps the active OBS video encoder for the preview. It sends
bounded video packets over the existing local helper pipe. The desktop forwards
them to the owning server view, where Chromium decodes them into the same
muted preview tile used for direct screen shares. Preview packets are confined
to the local process and desktop IPC. A preview uses no SFU consumer, audio
capture, second encoder or separate screen consent prompt.

### Release AppImages

Linux AppImage packaging requires the staged OBS helper, OBS libraries, the
PipeWire module and the WHIP module. The release workflow stages them with
`bash apps/desktop/native/capture/stage-release-obs.sh`. This builds the helper
in a pinned Arch Linux container using the matching OBS 33.0.3 package and
produces a corresponding source archive beside the AppImage.

The current native runtime targets x86-64 Arch/CachyOS with a compatible
multimedia ABI and a functioning Wayland/PipeWire portal. OBS Studio does
not need to be installed. The runtime's `host-dependencies.txt` lists the
system library dependencies, including the Arch FFmpeg and libdatachannel
ABIs. The packaged helper and its selected modules need verification on a
clean target system. Hardware encoders and desktop portal flows still need
testing on a real desktop.


### Remembered stream settings and hardware fallback

The desktop screen-share dialog remembers the last confirmed engine, native
profile, codec and bitrate in the server view's local storage. It never saves
source identifiers, bearer tokens or native audio selections. A new OBS share
starts with audio off. Chromium keeps its existing device settings.

An unavailable native runtime selects Chromium without replacing the saved OBS
preference. When the helper reports that no requested hardware encoder works,
the client first ends the unused native session, then opens a fresh Chromium
settings dialog (audio off initially). The user must confirm and choose a source
again. Portal cancellation, other startup errors and disconnects do not trigger
an automatic second capture. The codec and bitrate are not silently changed.

## 0041: experimental Windows native capture helper

The Windows/MSVC build uses D3D11 and Windows Graphics Capture with the same
WHIP and hardware encoder code. Desktop shares use the Chromium source picker
for explicit screen or window selection. The native helper opens that exact
source. When the user selects a League window, the desktop can move the OBS
source between verified windows from that installation without restarting WHIP. Windows OBS can share
the default audio output after a local confirmation, including Vibekord calls.
Use Chromium for application-only audio. The standalone capture smoke command still
uses the native display dialog. Desktop Streaming settings provide a paced
720p60 benchmark with H.264 and AV1 results and delivered frame rates.

For developers on Windows with MSVC, CMake and an ABI-matched OBS SDK/runtime:

```powershell
cmake -S apps/desktop/native/capture -B apps/desktop/native/capture/build -A x64 -DCMAKE_PREFIX_PATH=C:/path/to/obs-sdk
cmake --build apps/desktop/native/capture/build --config Release
python apps/desktop/native/capture/stage-windows-runtime.py --obs-root C:/path/to/unpacked-obs-studio --helper apps/desktop/native/capture/build/Release/vibekord-capture.exe
apps/desktop/native/capture/runtime/bin/vibekord-capture.exe --capture-smoke
```

The release workflow pins the official OBS 33.0.3 Windows x64 archive and
matching headers. It builds the helper with MSVC, compares the libobs ABI,
checks module loading without opening the picker, and includes the matching
source archive as a separate build artifact. The staging script also supports
the older local OBS 32 directory layout. Use the same OBS build for the SDK
and DLLs. Real Windows screen and window capture with physical GPU encoding
still need verification on target devices.

## 0042: bounded output failures and test-server readiness

The WHIP helper watches encoded video packet progress separately from total
sent bytes. A counter reset or 15 seconds without progress ends the share,
even if audio is still sending. It does not interpret repeated video images
as proof of source loss, and it does not estimate available bandwidth.
The relay now remembers a validated Location as soon as it receives the
upstream headers, so invalid/truncated answers can be cleaned up immediately.
The body read has an absolute timeout; redirects remain disabled. The helper
never reuses a consumed server token. Restarting requires a new user-approved
capture and token. Automatic reconnection and network-driven bitrate control
are still not implemented.

For temporary sender diagnostics, start the desktop with
`env VIBEKORD_NATIVE_CAPTURE_DEBUG=1 bun run --filter '@sharkord/desktop' dev`.
The supervisor logs cumulative encoded frames, sent bytes, compositor frame
attempts and lagged frames every five seconds. Sent bytes include audio;
compositor frames do not prove unique capture frames. Chromium motion shares
request the browser's maintain-framerate degradation preference on the RTP
sender; text/detail shares keep their current policy. This is best effort
and retains WebRTC congestion control. Actual FPS improvements need a new
controlled A/B test.

Before a public release, validate the staged Linux package on a clean,
matching-distribution GPU-capable system without OBS installed. Validate
H.264/AV1, system/application audio with no call echo, user stop, leave/move,
portal revoke, helper termination, late join, pin/fullscreen, and a long
stream. Windows is an experimental monitor-only helper, not a finished
native desktop engine. Intel/AMD and Windows need their own hardware tests.

For the private VPS test, keep the production server/data untouched, use
separate data, HTTP listener and WebRTC ports, valid HTTPS and an announced
public ICE address. Verify that WHIP POST/DELETE are forwarded without
redirects; open only the dedicated WebRTC ports. Test from another network,
including bad certificates, lost connections, upload saturation and cleanup
of the old share. Do not publish a runtime bundle until all redistributable
library and corresponding-source obligations have been verified.


## Windows game capture and application audio (experimental)

The desktop picker includes verified League windows that Chromium does not
list. The user approves a source in the picker. Vibekord automatically tries
the bundled OBS 33.0.3 `game_capture` source for a recognized Steam game or
verified League match. Regular windows, the League lobby and displays use WGC.
The graphics hook targets the specific approved game window.
The standalone helper and physical display capture still use the existing paths.
The picker retains the window handle, PID and exact process creation FILETIME,
then rechecks them after consent. The native helper verifies them again.

While the hook initializes, WGC remains available. When the graphics hook is
ready, the same source, canvas, encoder and WHIP session continue. A failed
hook, lost hook or ambiguous title falls back to the exact approved WGC window;
there is one hook attempt per selected window/process identity. The League
watcher uses WGC for the lobby and tries Game Capture when it switches to a
verified match. No automatic anti-cheat compatibility mode,
elevation or bypass is attempted.

Stock OBS window-title matching is not a hard PID pin for the graphics hook.
Vibekord checks the configured title, uniqueness, OBS's matcher and the
approved process lifetime; races in the stock hook cannot be ruled out.

Windows 11 exposes a separate Application audio choice for a verified window.
WASAPI process loopback includes that process and its descendants. On a
committed League transition the old audio client is stopped and the new
process is opened; a missing/unavailable source stays silent rather than
falling back to the system mix. Initial activation failure aborts the start.
System audio still requires separate consent and includes Vibekord calls.
Windows 10 and unverified windows retain explicit system audio or no audio.
The helper logs a peak in dBFS every five seconds of process audio. Compare it
before and after a League transition to diagnose differences in source level.
The upstream local-video/WebRTC compatibility route remains video-only.

The staging and package audit require `libobs-winrt.dll` and matching 32/64-bit
`graphics-hook`, `inject-helper` and `get-graphics-offsets` components in the
win-capture module data. The helper is not elevated. Actual OBS, WGC, game
capture and WASAPI behavior must be checked on a real Windows desktop.

### Acceptance checks

- Build the Windows Package Audit workflow and inspect CTest/package verification.
- On Windows 11, share a game with app audio while another app and a Vibekord
  call produce sound. The remote viewer must hear only the approved process
  tree. Stop the selected process; no other process may replace its audio.
- Exercise a Steam game, an ordinary window and League lobby / match / lobby.
  Include missing Chromium previews, fullscreen, source closure, duplicate
  titles and a hook failure.
  Confirm the WHIP resource stays unchanged during successful source swaps.
- Inspect `obs.log` for `game-capture-ready`, fallback and process-audio
  readiness/unavailability messages. Confirm the application-audio option is
  absent on Windows 10 and display-only sources.
- Verify H.264 and AV1, remote frame rate, audio/video sync, stop/restart,
  cancellation during both dialogs, and Linux/Wayland regression tests.

## Comparing NVENC tunings

libobs uses the `hq` tuning and a quarter-resolution first pass by default. The
helper can compare that with the `ll` tuning and a single pass. It encodes a
synthetic pattern locally, without capturing or sending anything:

```sh
vibekord-capture --compare-nvenc 1080p60 h264 8000
```

Three rounds alternate `quality` and `low-latency`. Each line reports the frame
rate, the mean and maximum time from the composed frame to its packet, and lagged
and skipped frames. Run it once idle and once while a game loads the GPU.

Set `VIBEKORD_NVENC_TUNING=low-latency` in the desktop app's environment to use
the second tuning for real streams. Any other value keeps the default. Compare the
picture during fast motion as well, since the tuning gives up some quality.
