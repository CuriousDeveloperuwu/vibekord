# Vibekord Roadmap

Vibekord focuses on reliable local voice processing, efficient game streaming
and a maintainable self-hosted chat platform. The active branch is
`vibekord-dev`. Feature status and release readiness are tracked independently.

## Current baseline

| Area | Evidence and limits |
| --- | --- |
| Upstream parity | Desktop 0.1.5 and web/server 0.0.35 source baseline, see the [0.0.35 RC1 notes](docs/v0.0.35-rc.1.md). The Chromium smoke test documented for 0.1.4 passed voice and screen sharing with audio in both directions across Sharkord and Vibekord servers. |
| Automated checks | The parity run passed 2,934 Bun tests and 58 headless Chromium E2E tests, with two configured skips. The separate plugin suite passed all 17 tests. |
| Plugin mouse capture | SDK clients can capture the pointer from a user click. Holding Escape for 700 ms releases it and exits the capture surface’s fullscreen. The Chromium regression test covers capture, explicit release, short Escape and held Escape in fullscreen. Electron permission tests cover top-level origin and frame checks. The Bun suite passed 3,548 tests with two skips. Native desktop input and mixed-peer runtime checks remain open for this change. |
| Linux packaging | The Linux x64 AppImage was built, extracted and verified. Installed runtime, portal and hardware coverage still need target-system checks. |
| Open regressions | Firefox cases fail at received mono audio, including a Sharkord-only reference case. A consumer-close warning can appear at the end of a stream even when teardown completes. |
| Release readiness | [0.0.35 RC1](https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.35-rc.1) is the current experimental candidate. Platform runtime, full interoperability, stability, security and distribution reviews remain open. |

See the [upstream comparison](docs/upstream-parity-0.1.4.md) and
[regression and candidate review](docs/regression-release-0088-0089.md).

## Sharkord interoperability

| Client and server | Required behavior |
| --- | --- |
| Sharkord client and Sharkord server | Upstream reference behavior |
| Sharkord client and Vibekord server | Upstream-compatible core without the Vibekord handshake |
| Vibekord web client and Sharkord server | Upstream-compatible core with supported local features |
| Vibekord web client and Vibekord server | Core plus mutually supported extensions |

Use optional, versioned negotiation for fork features and keep permission
checks independent of capabilities. Preserve the upstream desktop bridge and
validate compatible and mismatched clients separately. The desktop shell loads
the connected server's web client. Test mixed rooms with explicit reference
versions and retain valid upstream simulcast alongside Vibekord's
single-encoding sender path.

## RC10 release

[RC10](https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.34-rc.10)
is published from revision `53d9db34`. Server and bundled web are
`0.0.34-rc.10`, and desktop is `0.1.4-rc.10`. Both release workflows
passed and all 24 files matched the candidate manifests and GitHub
checksums before publication.

## RC12 release

[RC12](https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.34-rc.12)
was published from `f795e609` after both release workflows passed. GitHub
reported matching SHA-256 digests and sizes for all 25 release assets.
See the [RC12 release notes](docs/v0.0.34-rc.12.md).

- Click a voice tile to focus it, click it again to return to the grid, or
  click a different tile to switch focus. Keep the keyed video elements and
  participant strip stable in stage fullscreen. Controls and portals do not
  toggle focus. Pin and zoom buttons and the competing card double-click
  fullscreen shortcut are removed. Compact tiles have no stream controls;
  normal controls and the inline volume bar are centered.
- Add only 9:16 portrait framing to the local crop presets, preserving the
  automatic source geometry and saved target preference.
- A single reconnect owner schedules up to five attempts after 2, 8, 12, 16
  and 22 seconds (60 seconds of waits) with a 10-second handshake deadline.
  Invalidate stale WebSocket callbacks and prevent auto-login racing recovery.
  Confine the reconnect overlay to the server web view, exit voice fullscreen
  on disconnection and leave the separate desktop server rail selectable.
  The server-updated dialog requests a fresh same-origin HTML URL.
- Coin/RPS results expire after three seconds in the voice-stage tile area.
  Local hide-games preference suppresses results and invitations and
  automatically cancels an incoming challenge using the existing cancel
  action. Only the sender or recipient in the authorized voice runtime may
  cancel; no change to negotiated wire shapes or permissions.
- Supported viewed screen shares buffer by default with the existing
  MediaRecorder path. No concurrent count limit; notify once when crossing
  five active recorders. Retain the five-minute/256 MiB per-recorder and
  60-second clip bounds, pause/deafen/visibility cleanup and local consent
  boundaries. Per-server/viewer/streamer opt-outs and the renderer-wide
  disable preference persist locally; the button offers reactivation. Other
  viewers' clipping is unaffected. No encoded-frame ring buffer yet.
- Existing notification sound events support local per-origin custom audio
  files up to 2 MiB / 10 seconds, preview and reset. No remote uploads or
  desktop bridge changes; unavailable files fall back to default sounds.
- Dynamic-bitrate OBS encoders start conservatively and recover quickly on
  healthy feedback up to the configured ceiling; fixed-bitrate encoders and
  benchmarks preserve the selected rate. Respond earlier to shared-uplink
  delay, reserve capacity for voice, reconcile missing bitrate ACKs and retain
  configured-rate behavior if a legacy server explicitly lacks feedback.
  Chromium uses relative RTP priority and a bounded queue-delay cap alongside
  its existing single-encoding CPU guard; the browser's congestion controller
  remains authoritative. No guarantee of QoS outside the local sender.
- Native NVENC P3, QSV TU6 and AMF speed favor realtime frame pacing over
  compression efficiency. Preserve codec/CBR/low-latency settings. Physical
  60 fps, bitrate transitions, severe/repeated congestion, and real hardware
  encoder support still require Windows/Linux measurements.

Verification on `f795e609` includes 3,093 workspace tests, 60 Chromium
E2E tests with two configured skips, and 13 native Linux tests. Format, lint,
type and migration checks passed. A production Chromium
test loaded the new server interface and resumed the session with auto-login
enabled and disabled. A virtual KWin Electron test checked the same
navigation path and switched servers using the desktop rail during a socket
failure. A separate outage test made five real WebSocket attempts after
2, 10, 22, 38 and 60 seconds and then showed the disconnected screen.
Four mixed media cases against Sharkord `052f8362` passed. A mixed
voice room confirmed the game overlays expire, are confined to the voice
stage and can be hidden. The Chromium media tests covered focus switching,
fullscreen, overlay isolation, portrait cropping and replay export. A
browser test previewed, reloaded and reset a local custom sound.

Open hardware checks include sustained replay with many buffers, input
capture and mixing under load, encoder presets and rate recovery on actual
NVENC, QSV and AMF devices, and queue delay and speech quality on shaped links.
The prior Firefox mono-audio investigation and physical package checks
remain open.

## RC11 release

[RC11](https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.34-rc.11)
was published from `e729d5de` after both release workflows passed. GitHub
reported matching SHA-256 digests and sizes for all 25 release assets.
See the [RC11 release notes](docs/v0.0.34-rc.11.md).

- Viewer stream controls include inline volume, pause, presentation, replay,
  picture-in-picture and pin as supported. Voice-stage fullscreen and the
  double-click shortcut remain available. The clip editor adds a seekable
  snapshot, thumbnails, trim handles and titles. Up to five opt-in buffers
  retain up to 300 seconds or 256 MiB each. Five full buffers plus one
  editor snapshot can reach about 1.5 GiB before codec and pending-chunk
  overhead. Exports are keyframe-aligned WebM clips of up to 60 seconds
  and use the existing attachment permissions.
- Rock, paper, scissors and coinflip use the optional negotiated
  `voice-minigames-v1` extension. The server verifies voice membership and
  reaction permission, enforces cooldowns and resolves results. Challenges
  expire after 30 seconds. The initiator's choice stays private until a
  result. Coinflip has a 15-second room cooldown and a 30-second cooldown
  for the initiator. Upstream routes and events remain available without
  negotiation.
- KDE Wayland attempts to associate the exact portal-selected KWin window
  with a unique PipeWire application or Steam audio process. Ambiguous
  selections retain the explicit application picker. A window never falls
  back to monitor audio. The standalone OBS helper and desktop are updated
  together. The upstream desktop bridge contract remains unchanged.
- The x86_64 Arch package installs the desktop launcher, Sharkord URI
  handler and the same staged OBS helper, modules and notices as the AppImage.
  Its updater checks for matching native packages and honors the candidate
  toggle. Users install the chosen package with `pacman -U`.
- Revision `e729d5de` passed 3,075 workspace tests, 59 Chromium E2E tests
  with two configured skips, and 13 native Linux tests. Formatting, lint,
  typechecks, migrations, audit tests and the builds passed. Four mixed
  Chromium cases preserved voice, screen video, screen audio and teardown
  against Sharkord `052f8362` in both directions. A mixed room exercised RPS
  and coinflip with a Sharkord peer present. The extracted CI Arch package
  passed the manual updater check even with an inherited AppImage path.
  Both it and the CI AppImage passed the Sharkord bridge v1 smoke test.
- Hardware verification remains open for KDE/Proton portal selection and
  source switches, capture and audio isolation on physical Windows and Linux
  systems, hardware encoders, native package upgrades on CachyOS and
  EndeavourOS, and replay resource use with five simultaneous buffers.

## RC9 follow-up: replay and capture recovery

- Viewer replay records up to 1920×1080 at 60 fps (never upscales input),
  using 6 Mbps VP8 and a 160 MiB completed-cluster limit. History remains at
  most 180 seconds and each export at most 30 seconds; actual retention and
  achieved frame rate depend on the input, compression, and local hardware.
- Native capture reports source loss and recovery to the main process. The
  supervisor owns a 10-second stop timer, with explicit wait/stop controls in
  the streamer's own preview. League game loss first allows 10 seconds for
  the verified client to become ready. Wait grants another 10 seconds.
- Windows native restart recovery requires a unique window with the original
  full executable path and window class, and for non-game capture the original
  window title. Existing League authorization remains separate.
- Wayland native capture observes the selected portal session type and closure.
  Monitor audio is automatic; window audio may use a trusted backend's explicit
  stream application ID when exactly one PipeWire process matches. Otherwise
  a local app choice is required, with video-only as the default. No fallback
  to system audio or microphone for a window. A closed portal session always
  needs a fresh source selection; no portable API can silently authorize a
  new window instance. Generic Chromium restart remains limited to an existing
  live track or the existing verified League recovery path.
- A portal session that closes during an existing loss upgrades the prompt to
  require source selection while preserving the original deadline. Windows
  recovery rechecks the replacement window's class and, for app capture, title
  before adopting it. The renderer reuses unchanged native loss snapshots.
- KDE Wayland follow-up: the selected portal Start response supplies
  its PipeWire node ID to the desktop supervisor. If the backend lacks a
  direct app ID, inspect the exact selected KWin video node's compositor
  ownership and `kwin-screencast-<desktopFileName>` name. Match only a
  unique explicit PipeWire application ID or exact process name (Steam
  desktop IDs may additionally match the exact SteamAppId of an enumerated
  audio process). On missing or ambiguous identity retain the original app
  choice; never broaden a window to system audio. `pw-dump` is a bounded,
  optional local lookup; no graph/window names are logged. See KWin
  [ScreenCastManager](https://github.com/KDE/kwin/blob/v6.5.0/src/plugins/screencast/screencastmanager.cpp)
  and [ScreenCastStream](https://github.com/KDE/kwin/blob/v6.5.0/src/plugins/screencast/screencaststream.cpp).
  Five focused identity/matching tests and the portable portal state test
  passed; full native GIO/D-Bus test, packaged build and KDE/Proton hardware
  verification remain open. No server update is required for this feature.
- RC10 preparation passed 3,054 workspace tests, 13 native Linux tests, two
  Chromium SFU tests covering replay export and the source-loss overlay, and
  four mixed Sharkord/Vibekord Chromium scenarios. Desktop bridge v6 was tested
  with the current client, RC9 bridge v5 and upstream bridge v1. Formatting,
  types, lint and both client builds passed.
- The release smoke tests booted the packaged Linux server and AppImage, and
  ran the Windows helper with `--help` under Wine. A 1920×1080 clip of 29.7
  seconds and 19 MB was exported as VP8/Opus WebM and sent to a voice channel
  on a disposable server.
- Physical Windows window restart, Wayland portal source and audio switching,
  sustained native encoder continuity and upload quota boundaries remain open.
  This follow-up adds no server media protocol or migration.

## RC9 release review

[RC9](https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.34-rc.9)
is published from revision `e447a75e`. Server and bundled web are
`0.0.34-rc.9`, and desktop is `0.1.4-rc.9`. The two release workflows
passed and all 24 release files matched the verified candidate manifests and
GitHub checksums before publication.

RC9 includes viewer highlights, verified desktop updates and unified desktop
settings. The highlight recorder starts its mute deadline from the video
track event so it releases resources even if the track stops delivering
frame callbacks. The Chromium SFU test exercises the deadline after
exporting a WebM clip.

Verification included 3,047 workspace tests, 13 native Linux tests, two
opt-in Chromium SFU scenarios, four mixed Chromium media scenarios, and
packaged Linux server and AppImage smoke tests. Physical capture, the
extended media soak, Firefox audio, and full installer and signing audits
remain open for the experimental release series.

## Unified desktop settings

The control beside mute and deafen opens the desktop settings. The Server
settings tab lets users select a configured server and edit their profile,
notifications, password, sessions and other account preferences. The server
administration menu opens the same tab for members with management permissions.
Desktop-wide preferences remain available offline.

Each selected server uses its existing authenticated view, so the selector
leaves the active chat and voice server in place. The optional settings bridge
uses the current Vibekord desktop contract. Older clients display their
original interface within the server pane, and browsers use their existing
settings pages.

Verification passed formatting, types, lint, 3,047 workspace tests and both
client builds. Linux Electron smoke tests against separate seeded servers
verified the sidebar entry, server selection, profile save isolation,
notifications and password screens, discard confirmation and menu reopening.
An upstream Sharkord web client using desktop bridge v1 kept its settings
accessible inside the pane. Four mixed Sharkord/Vibekord Chromium scenarios
passed voice and screen sharing with audio in both directions.

## Voice and local media

The outgoing microphone pipeline includes 48 kHz internal processing, selectable
noise suppression with fallback, vocal EQ, gain, adaptive gain, de-essing,
compression, a sample-peak limiter and a voice-activity gate. It has a local
processed microphone test, calibration and diagnostics. Desktop defaults,
per-microphone EQ profiles and versioned backups work locally, including offline
settings. Legacy preferences have migration coverage.

- Test actual microphones, hotplug and output-device routing, including render
  loopback, mute/deafen and push-to-talk. Compare processed audio, latency,
  speech quality and failure recovery under load.
- Keep browser AEC and device processing visible in diagnostics. Confirm the
  actual sample rate, engine and fallback. If requested suppression fails
  completely, mute the output. Keep the unprocessed comparison local.
- Verify profile assignment, backup import, cross-server settings and denied
  permission. Keep saved profiles, origin-specific device IDs and unapproved
  hardware labels local.
- Evaluate dedicated dereverberation with real speech and room recordings.

## Screen sharing and game streaming

Vibekord supports Chromium sharing, experimental managed OBS capture where
available, and external OBS Studio through WHIP. External WHIP controls live
in server streaming settings. The local codec benchmark also runs in desktop
streaming settings without a server. Chromium uses saved quality settings
when starting a share. OBS also offers a per-session quality disclosure with
Auto, H.264 and AV1. Independent bitrate caps, diagnostics, multi-stream layouts
and separate stream volume are available. Quick Stream uses the saved streaming
defaults and captures the verified focused window on Windows/X11 after one-time
local shortcut authorization. It retains League client/game capture follow.
Wayland requires the compositor capture portal; Chromium's additional consent
and unverified audio routes remain restricted. Old local per-game profiles are
retained on disk but no longer override the defaults on a Quick Stream press.

- Remote screen and external video cards offer local per-stream framing and
  optional WebGL2 NIS, FSR 1 EASU/RCAS or CAS enhancement. Cropping is also
  available without WebGL2, with uniform video scaling and optional content
  ratio correction for OBS black bars. These settings never change the received
  track, sender, audio, negotiated quality or server protocol. Native picture-in-picture
  retains the original video. Verify actual GPU performance, frame pacing, color,
  zoom, multi-stream layouts and recovery on Windows and Linux before release.
  RC7 native source geometry recovery coalesces updates, retries transient
  failures until the stream ends, and periodically reasserts the latest size.
  Verify 21:9 → 16:9 → 21:9 across lost acknowledgments and server recovery.
  See [local stream presentation](docs/stream-presentation.md) for the shader
  smoke, the Chromium CSS clipping regression test and remaining verification.
  RC6 build revision `2fad876e` passed the Chromium check for square cropping
  with uniform video scaling, plus stereo tab audio before and after a source
  switch. The Linux native build passed all ten CTest cases.
- Active sharing controls offer source switching separately from stopping.
  Chromium keeps its video producer and session quality; managed OBS stages a
  replacement WGC or Wayland portal source without another encoder or WHIP
  session. A successful manual change revokes League follow. The share-audio
  switch requests automatic scope: monitor system audio, verified window
  process audio, or video only if the scope is not available. Windows process
  loopback requires a supported OS. Linux Chromium can share monitor audio
  on X11, while X11 windows and Wayland portal sources share video only.
  Standalone browser captures retain explicitly granted tab and monitor
  audio. Unverified native windows remain video-only. Missing audio no longer
  generates a warning on each start or switch; the capture dialog explains
  browser limits and actual audio errors remain in diagnostics.
  Explicit Wayland portal cancellation is distinguished from capture failures;
  Windows OBS live discovery separates lightweight enumeration from less
  frequent thumbnail and supplementary League refreshes. Verify both on
  target systems, including cancellation during a live switch.
  Linux legacy OBS streams with an explicitly routed audio lease cannot switch
  without restarting; the new automatic video-only route can switch. Chromium
  League video follow silences the old application audio rather than reusing it.
  Windows native system audio uses the existing WASAPI default output route;
  it does not exclude Vibekord. Test monitor/window/game switches, dismissal,
  audio isolation, League override, repeated switches and stop during selection
  on real Windows and Wayland hardware before release.
  For build revision `d7f0d2fa`, the 2,970 workspace tests, ten Linux native
  CTest cases and both Chromium audio E2E cases passed. The Chromium test
  verified old track teardown and stereo playback at the same receiver
  after switching the source. See [source switching](docs/source-switch.md).
- Native start optimization: one successful hardware encoder initialization
  before WHIP, then first-video verification on the real output. A one-shot
  warm worker may prepare the OBS modules and blank graphics canvas for the
  preferred profile; no capture source, audio, encoder or token is opened
  while idle. Expiry, profile mismatch and unsupported helpers use the cold
  path. Measure selection-to-streaming and receiver first-frame latency on
  Windows and Wayland, including audio, failed hardware and rapid start/stop.
- The existing local **Pause All New Streams by Default** preference applies to
  new screen shares as well. If unset it defaults to on; saved choices still
  win. Screen audio follows the video's choice in either arrival order.
  Manual pause/play survives replacement of a live consumer and setting changes
  do not resume active streams. The policy tests cover both defaults, audio-first
  arrival and consumer replacement. Verify autoplay, late audio and visibility
  in packaged desktop sessions.
- Verify Chromium, managed OBS and external WHIP end to end. Cover source and
  audio consent, expired tokens, reconnect, failed starts, repeated stop and
  cleanup. Retain the Chromium path.
- Windows manual window switching retries an unsuccessful WGC staging once
  within a bounded deadline, retaining the approved old capture until the new
  one is ready. Logs include the switch stage and outcome without window titles
  or raw source identifiers. The staging policy passed deterministic C++ tests
  for retry, timeout, invalid identity and cancellation. The Firefox-window
  switching check on Windows hardware remains pending.
- Measure capture copies, frame pacing, decode and multi-stream rendering.
  Compare identical Chromium and OBS workloads with actual encoder use,
  CPU/GPU, RAM/VRAM, dropped frames and capture-to-display latency.
- Linux release AppImages require the bundled OBS helper, libraries and
  modules. The release workflow pins the Arch-built runtime and provides
  matching sources. Verify end-to-end capture on Arch/CachyOS Wayland and
  validate the multimedia ABI before expanding distribution support.
- The OBS preview reuses encoded video through local desktop IPC. Synthetic
  Linux OBS H.264 and AV1 packets were decoded in Chromium. The local OBS
  tile measures presented frames for its FPS display. Verify real
  Windows and Linux source selection and sustained capture on target GPUs.
- Windows OBS uses the desktop source picker and opens the selected display
  or window through Windows Graphics Capture. Verify real windows and displays
  on Windows 10 and 11, including mixed-DPI displays, source closure, H.264 and
  AV1 hardware, and WHIP playback. The experimental Windows picker now offers
  app-only process loopback on Windows 11, system audio or no audio; app audio
  is bound to the committed window owner and follows League source changes.
  The picker supplements Chromium's source list with locally verified League
  windows. After source approval, OBS automatically tries Game Capture for
  verified League matches and recognized Steam games. League lobby windows,
  other applications and displays use WGC. If Game Capture fails it falls back
  to the approved window without restarting WHIP.
  OBS's stock hook still uses window-title matching internally; this guarded
  mode is experimental, not an absolute HWND/PID pin. Keep normal WGC available.
  On Windows x64 build `24aceb23`, a League test confirmed lobby-to-match and
  match-to-lobby transitions and audible application audio in both. The tester
  reported quiet lobby audio and difficulty finding the lobby window. The
  logs did not measure audio levels. Process-loopback peak levels are now
  logged locally in dBFS without changing gain. Verify the updated picker,
  automatic capture mode, lobby audio levels, fullscreen receiver frame rate,
  audio isolation and hook failure on Windows hardware.
  The Linux helper build passed all 10 CTest cases, including the portable
  Windows target parser. The Windows and Linux package verifier suites passed
  13 and 21 cases respectively. The workspace passed 2,958 tests with
  `bun run test --timeout 15000` for `24aceb23`, which also passed the
  Windows x64 CI build and installer audit.
  The automatic picker change passed 2,961 workspace tests, formatting,
  types, lint and the desktop build. The updated Windows x64 helper
  cross-compiled and passed the staged runtime audit and Wine startup check.
  Capture progress, OBS module status, WHIP responses and opt-in viewer RTP
  diagnostics are recorded in the desktop log directory as `obs.log`.
- With OBS selected in Desktop Streaming settings, upstream Sharkord
  screen sharing can use the native helper as a local video source. The
  desktop decodes the helper output for the upstream WebRTC screen producer.
  Source approval remains in the desktop picker or Wayland portal. Verify the
  path with an unmodified upstream server, Windows and Wayland, and measure
  the cost of local decoding and WebRTC re-encoding. Compatibility audio
  and a dedicated upstream hide-paused control are open.
- Desktop Streaming settings offer a benchmark regardless of the selected
  engine. Test current quality or compare Chromium codec profiles with native
  OBS H.264 and AV1. The recommendation uses a common estimated encode score.
  Saved results can reapply the tested engine, quality and OBS encoder locally.
  Test the results on physical hardware and compare with real screen motion.
- Validate hardware profiles and encoder fallback, HDR-to-SDR conversion,
  Windows region capture, Wayland portal selection and application audio.
- Exercise Quick Stream with real games on Windows and Linux X11/Wayland.
  Verify foreground capture without options or source menus, saved quality and
  engine, one-time shortcut approval and rebinding, unknown/closed windows,
  lobby/game transitions, manual override, reconnect and exact ownership of the
  stream being stopped. Native Windows Quick Stream uses HWND/PID/FILETIME WGC
  and application loopback when supported; X11 Chromium audio is restricted to
  one matching PipeWire process. Windows Chromium direct capture is video-only.
  Wayland retains portal and audio consent when required. Real platform and
  mixed-version tests remain pending.
- Isolate Firefox mono/stereo behavior from the synthetic capture fixture,
  receiver playback and codec negotiation. Verify through the real SFU on
  both server products.

See the [streaming benchmark procedure](docs/streaming-audit-0059.md),
[Firefox audio audit](docs/opus-firefox-0066.md) and
[resource and performance measurements](docs/performance-0083.md).

## One interface for every server

The desktop app can run its own client on Sharkord and Vibekord servers, see
[Bundled client](docs/bundled-client.md). App and account settings share one
window, personal preferences and theme presets apply to every server. Later: a
shared profile and custom colors.

## Plugin SDK for games

Messages from the client, budgets per plugin, rooms, workers and dependencies are
in, see [Plugin SDK](docs/plugin-sdk.md). Still open: a real co-op game under load.

## Phone browser

There is no Android or iOS app, so the web client has a phone layout for both
orientations, see [Phone browser](docs/mobile-web.md). Still open: real iPhones and
Android devices, and voice while the browser is in the background.

## Performance follow-up

RC1 of 0.0.35 adds voice recovery, encoder-measured OBS statistics and a direct
replay source. Mixed Vibekord and Sharkord clients were interrupted for up to 45
seconds against both servers. Still open:

- Run `--compare-nvenc` on NVIDIA hardware, idle and under game load, before
  changing the default tuning. Confirm the live OBS statistics on Windows and Linux.
- Measure the replay buffer with GPU decoding. An encoded-frame ring buffer would
  avoid the second encode, but needs regular keyframes and an H.264 clip format.
- Test voice recovery in Firefox and across real network changes.

The [performance review](docs/performance-review-rc8-followup.md#umsetzung)
records the work on managed OBS preview backpressure, UDP queue pressure,
startup bitrate feedback, shared media statistics, clip buffering, WebGL pixel
budgets and indexed substring search. Migration 0045 backfills and maintains
the search indexes. Validate installation on a copied production database and
compare sustained captures on physical hardware and shaped links before
release.

Verification passed the full workspace suite (3,042 tests), followed by
all 303 desktop tests after the final feedback-polling change. Formatting,
types, lint, migration consistency, web and desktop builds, 13 native Linux
tests, both Chromium SFU tests and four mixed Sharkord/Vibekord Chromium
scenarios passed. The stubbed preload preserved upstream bridge methods.
The opt-in clip export and a fragmented VP8/Opus WebM decoded successfully.
The known consumer visibility warning can still appear during stream teardown.

## RC10 follow-up: voice minigames

- Rock/paper/scissors and coinflip use a new negotiated voice extension.
  A challenge is private, expires after 30 seconds, can be withdrawn by
  its initiator and is released on disconnect or voice-channel exit.
  The server resolves the choices, sends one result to subscribed members
  of that voice runtime and never transmits the initiator's choice early.
- Coin results are server-generated; the initiator receives a 30-second
  cooldown, other present members receive 15 seconds, with non-additive
  replacements and a 15-second room floor. The server independently checks
  voice membership and the voice reaction permission. Read-only participants
  can see results. No migration or changes to the upstream event stream.
- Only one RPS challenge may be active per room; a one-second initiation
  floor and existing reaction route rate limiter limit invitation spam.
  The monochrome overlay uses the supplied hand artwork. Results appear
  immediately for RPS; the coin animates to the server's chosen face.
- Focused validation: five state-machine tests and seven protocol tests
  passed under Node with the Bun-test adapter. The route integration test,
  full workspace formatting, types, lint, build and actual mixed-client
  room/overlay tests still require a full checkout and Bun.

## Viewer highlights (RC8 follow-up)

The highlights and verified updater follow-up passed 3,037 workspace tests,
formatting, types, lint, both opt-in Chromium SFU tests and the web and
desktop builds on the published RC8 source baseline.

- A remote screen card can explicitly enable one local replay buffer per
  renderer. It records viewed video at up to 1920×1080 / 60 fps plus only the
  associated stream audio. The buffer is limited to 180 seconds and 160 MiB of
  completed clusters, with separate bounds on incomplete and queued chunks.
  It stops on pause, deafen, source-track replacement, hidden document or
  card unmount. No network upload happens until the viewer chooses to share.
- The preview selects an end time and up to 30 seconds; actual boundaries
  follow complete WebM clusters and video keyframes. The export remuxes
  recorded slices without a second encode and omits local crop/enhancement.
  Clips can be saved as WebM or explicitly posted to the current voice
  channel's chat through the existing upload and message permissions, limits
  and attachment pipeline. No server API or schema extension is required.
- Local tests cover split unknown-length EBML clusters, history bounds,
  keyframe selection and duration. FFmpeg VP8/Opus inputs split across
  arbitrary byte boundaries produced three independently decodable clips.
  The opt-in Chromium SFU test also builds a clip from a live MediaRecorder
  buffer and downloads it. FFmpeg decoded both VP8 video and Opus audio from
  that exported WebM. Packaged playback/seek, mixed peers, real uploads,
  card remounts, source switches and CPU/GPU cost remain platform checks.
  The replay buffer is opt-in and records the viewer's decoded media.

## RC8 stream stability review

The published RC8 candidate is `f7f62c3f`, which integrates the RC7 release
changes with this working-tree review. Server and bundled web are
`0.0.34-rc.8`. Desktop is `0.1.4-rc.8`. The two release workflows
passed, and all 24 release files were verified before publication. The release
revision passed 3,031 local workspace tests, 13 native Linux tests, two opt-in
Chromium SFU tests and four mixed Sharkord/Vibekord Chromium scenarios. The
packaged Linux x64 server passed the health check and served the web client.

The RC8 Quick Stream and voice/network changes were ported onto the RC6
development baseline. Quick Stream can start managed OBS directly on Windows,
uses Chromium for verified X11 windows, and retains Wayland portal consent.
The existing Sharkord bridge versions and unnegotiated media routes remain
available.

| Path | Check and evidence to collect on a live incident |
| --- | --- |
| Capture, encode and microphone | Chromium adapts its single video encoding under sustained encoder CPU pressure. Managed OBS reports capture lag and progress, and microphone processing now uses one gate in its existing DSP chain. Compare captured or encoded FPS, encode time and lagged frames with RTP loss before attributing frozen video to the network. |
| Sender upload and shared router queue | Chromium keeps WebRTC congestion control. Managed OBS starts at the configured bitrate, subject to the 65,535 kbps hardware safety limit. With live encoder updates it backs off on SFU ingress NACKs or sustained feedback delay and recovers up to the configured bitrate. OBS, mic and other traffic still share the connection. Standalone OBS owns its encoder settings. Feedback request duration also includes server handling and can differ from WebRTC RTT. |
| SFU forwarding | The initial outgoing estimate is 2 Mbps or the lower configured ceiling. Fan-out, retransmissions and keyframes can still raise outbound traffic. The worker reports sustained core pressure separately from whole-system CPU. Server warnings record new RTP loss, discards or NACKs on the affected transport. On Linux, warnings also record drops on the SFU UDP socket and sustained growth of its kernel send queue. Socket samples cover the server interface and do not measure queues at the sender, viewer or router. |
| Viewer download, decode and display | The sidebar uses per-RTP-stream loss over the last sampling interval and shows the selected ICE pair RTT on each leg. Packet health logs add jitter, audio concealment and retransmissions. When transport statistics are healthy, compare receiver decode/drop/freeze counters and local presentation cost. |
| Connection recovery | Optional send ICE restart is negotiated per socket and scoped to the current user's transport. Exhausting retries creates an empty send transport without resuming capture. A receive ICE failure can still require a voice reconnect if signaling remains connected. |

Verification on `e5363816` plus the applied RC8 working-tree changes:

- 3,002 workspace tests passed with `bun run test --timeout 15000`.
  The final focused run passed 71 voice and native-share tests, including
  transport replacement during ICE restart and expired WHIP feedback.
- Workspace formatting, types and lint passed. The web and desktop bundles
  built, and the Linux native helper passed all 10 CTest cases.
- Both opt-in Chromium SFU tests passed, including screen audio across a
  source change and push-to-talk at the receiver. The four mixed Chromium
  cases against the Sharkord reference `052f8362` and the patched Vibekord
  server passed voice, stereo screen audio, video and teardown. The known
  consumer visibility warning still appeared when ending some shares.
- The bundled preload accepted bridge versions 1 to 5 and rejected a version
  mismatch in a stubbed IPC smoke test. Packaged Electron, physical encoders
  and Windows command handling require platform runs.

The follow-up for configured OBS startup bitrate and server drop warnings passed
3,004 workspace tests, formatting, types, lint and both opt-in Chromium SFU
tests. The Linux UDP parser test covers queue sizes, drop counts and port
filtering. An isolated loopback socket with a small receive buffer reported 125
kernel drops under a bounded burst. Sustained transmit queue growth under a
real uplink bottleneck remains a field check.

For a field reproduction, correlate sender and viewer diagnostic exports with
the server logs over the same time range. A rising ingress NACK ratio points to
the sender-to-SFU leg. A spike on one viewer with stable ingress calls for
checking the SFU-to-viewer leg and that viewer's decode/render load. Compare
wired/Wi-Fi, concurrent upload, OS/interface drops, SFU egress and single-core
usage before changing transport limits. The reported 60k cumulative packets
and 200 ms RTT do not identify the affected leg or the interval loss rate.
A shaped link test and a sustained real OBS/Chromium run on target hardware
remain release checks.

## Product and engineering priorities

- RC6 adds locally exportable desktop diagnostic reports, a sanitized browser
  report and structured server events for media troubleshooting. Packaged
  export and cross-log correlation on target systems remain to be verified.
- Repository cleanup based on `bf1a4004` removed six obsolete workspace
  lockfiles and unused internal helpers. The root lockfile pins all workspaces,
  and the client reuses the UI package's class-name helper. Knip now includes
  the Electron bootstrap, dynamic E2E fixtures and standalone audit tools.
  The working-tree inventory retains every feature anchor and all 151 upstream
  tRPC route names. Knip reports no unused files or exports in its configured
  scope. Client and desktop builds, workspace format/type/lint checks and
  frozen lockfile validation passed. All 2,957 workspace tests passed with
  `bun run test --timeout 15000`. The login lockout test took 7.4 seconds and
  exceeded the default five-second timeout in earlier runs. Chromium E2E
  passed 57 cases with four skips. Desktop tests now discover tests under
  `src` without scanning local release archives. Full mixed Sharkord/Vibekord
  and packaged desktop validation remain open for these changes.
- Preserve chat, roles, channels, plugins and the SDK, existing storage and
  migrations, and the complete feature inventory. Continue upstream parity
  checks as supported versions change.
- Keep settings flat, accessible, usable offline in the desktop app and
  consistent across client and desktop. Review inherited copy, translations,
  keyboard and screen-reader access, and consent messages across all nine
  locales.
- Prefer small, reviewable fixes supported by measurements. Preserve data and
  public contracts. Review dynamic imports, IPC, plugin entry points and
  platform paths before removing code.
- Track regression results against exact revisions. Include preserved features,
  measured changes, security and dependency findings, and remaining gaps.

See the [feature inventory](docs/feature-inventory-0077.md) and
[technical handover](docs/handover-0087.md).

## RC2 audit

The [RC2 audit](docs/rc2-audit.md) summarizes the integration candidates and
tracks the performance and security findings with their verification status.
The new integration candidates are deferred. Server release binaries use
`vibekord-*` filenames. Firefox mono remains tracked separately.

## Release acceptance

- Verify all supported features or record each explicit deferral with its
  scope, reason, evidence and release impact.
- Pass builds, formatting, lint, type checks, migrations, workspace tests and
  relevant end-to-end checks. Complete the sustained media and reconnect
  tests, including a 60-minute stability run and resource cleanup.
- Verify mixed Sharkord/Vibekord rooms, legacy desktop bridges, Firefox audio,
  and physical capture on supported desktops. Cover Linux AppImage on X11
  and Wayland, Windows installers and macOS packaging, including installation
  and rollback on copied data.
- Verify local [diagnostic reports](docs/diagnostic-reports.md), including
  privacy filtering, bounded rotation, ZIP export and cross-log media references
  on packaged desktop, standalone browser and server.
- Review security boundaries, license notices, redistributed components and
  corresponding source obligations before distribution. Verify build
  provenance, signing where applicable and separate authenticated update
  channels before enabling automatic updates.
- Packaged desktop clients check stable desktop releases. The local release
  candidate checkbox defaults to enabled on RC installs and disabled on stable
  installs. An explicit choice persists across updates and triggers a new check.
  With candidates enabled the updater offers the highest newer compatible
  installer by desktop version. The RC8 follow-up uses the official GitHub
  release API's asset digest and size over HTTPS, a fixed repository and
  bounded streaming downloads, then rechecks the staged file before any
  execution. Linux writable user-owned AppImages are replaced atomically
  with a rollback copy; supported NSIS installations launch the verified
  installer on confirmation. MSI, macOS, unsupported installs and missing
  digests retain the manual release link. Channel switches invalidate pending
  checks/downloads; no update installs automatically on ordinary quit.
  GitHub API digests establish transport integrity, not an independent
  developer signature. Code signing and build provenance still need the
  distribution audit. The original RC7 release-selection tests remain, and
  isolated tests cover digest and size mismatches, bad redirects, cancelled
  downloads and staged file verification. A Linux smoke test with stubbed
  Electron verified atomic replacement, retention of the previous image and
  restoration when relaunch throws. Real packaged installation, NSIS/UAC
  and channel transitions require Windows/Linux tests.
- Verify native source-dimension updates on manual and League switches,
  automatic removal of encoder padding, preservation of viewer crop preference,
  live Windows source enumeration, and silent explicit picker cancellation.
  A fixed OBS encoder canvas still costs pixels when source and output aspect
  differ; source-shaped encoding without interrupting the share is future work.
- Keep release notes and documentation aligned with the actual candidate and
  obtain explicit review of failed or missing critical checks before release.

See the [candidate review](docs/regression-release-0088-0089.md) and
[distribution audit](docs/distribution-audit-0082.md).
