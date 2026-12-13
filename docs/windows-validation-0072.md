# 0072 — Windows packaging, capture and audio

Status: Prepared against `1afae36a`. Windows x64 acceptance is pending. No
new server protocol, codec, permissions or bridge capabilities. Regular Windows
screen sharing continues through Chromium; native OBS remains experimental.

## Unpublished Windows build

Run the **Windows Package Audit** workflow manually on `vibekord-dev`, or on
an isolated Windows x64 checkout with Bun, Python 3.12 and Node installed:

```powershell
bun install --frozen-lockfile --filter '@sharkord/desktop'
Set-Location apps/desktop
bun run check-types
bun run test
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
bun run package --win --x64 --publish never
if ($LASTEXITCODE -ne 0) { throw 'Windows packaging failed' }
python native/capture/verify-windows-package.py
```

Use a clean output directory. The audit checks the x64 unpacked PE executable,
app.asar, versioned NSIS and MSI artifacts and absence of the experimental
runtime in the regular package. A PE/compound-file signature is only a layout
check, not an installer execution or signing check. The workflow uploads build
artifacts to the workflow run, not to GitHub Releases. It does not use a release
token, bump versions or push tags. Do not use the existing Desktop Release
workflow: it still has an upstream Sharkord publish destination, which must be
corrected separately in 0086. The actual installer/update identity must be
reviewed before shipping. Keep Windows SmartScreen and normal OS security enabled.

## Isolated local OBS package (not distributable)

On an actual x64 Windows machine, follow the experimental helper instructions in
`apps/desktop/native/capture/README.md` (matching OBS SDK and runtime, MSVC,
CMake, CTest, trusted local OBS distribution). Use `stage-windows-runtime.py`
to stage the matching files. No system OBS plugin scan and no downloads from
untrusted locations. Do not put an experimental runtime into the normal release.

From `apps/desktop` on Windows:

```powershell
python native/capture/verify-windows-package-test.py
bun run build
if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed' }
bunx --no-install electron-builder --config electron-builder.windows-audit.yml --win --x64 --dir --publish never
if ($LASTEXITCODE -ne 0) { throw 'Native audit package failed' }
python native/capture/verify-windows-package.py --dist dist-windows-native-audit --staged-runtime native/capture/runtime
if ($LASTEXITCODE -ne 0) { throw 'Native runtime layout failed' }
```

The local config extends the v26 regular builder config, but copies the staged
runtime only into a separate unpacked audit directory. Always use `--dir` and
`--publish never`. The verifier checks required OBS files, PE architecture of
bin/module DLLs and executables and a SHA-256 inventory match with the staged
runtime. It rejects installers in this audit directory. Delete only your own
old test output before rerunning; do not delete user profiles or server data.
Distribution, matching dependencies, notices, GPL source obligations and
signing remain separate release requirements.

Test `dist-windows-native-audit/win-unpacked/Vibekord.exe` with an isolated
profile or VM. General → Screen share → OBS hardware encoder now exposes the
existing 0071a local test on Windows. The backend selector is disabled because
managed capture is not enabled. The trusted local shell invokes only the
explicitly staged x64 helper; it does not search PATH or OBS Studio's installed
plugins. The test uses synthetic frames and the existing 720p60/4000 kbps probe
for H.264 and AV1, and does not request screen/audio capture. Missing runtime,
missing modules, incompatible drivers and probe failures remain distinct from
a usable result. The ordinary Windows package has no helper and reports
unavailable. The Linux native path is unchanged.

Also test the packaged helper directly on the same machine:

```powershell
$helper = 'dist-windows-native-audit/win-unpacked/resources/native-capture/runtime/bin/vibekord-capture.exe'
& $helper --probe
& $helper --hardware-probe 720p60 h264 4000
& $helper --hardware-probe 720p60 av1 4000
& $helper --capture-smoke
```

Check every exit code and record the actual GPU/driver and libobs version.
`--capture-smoke` requests a display explicitly and is a standalone diagnostic,
not integrated OBS streaming. Test cancellation, multiple monitors, HDR→SDR,
and NVENC/QSV/AMF where present; VA-API is Linux-oriented. A successful encoder
probe is not evidence that native live streaming or audio works. Do not enable
Windows managed capture until source selection, full WHIP lifecycle, safe audio
handling and target machine tests pass. Windows native audio is not implemented.

## Actual Windows acceptance matrix

Use isolated accounts/servers and known tones or self-generated scenes (0070,
0071). Record revision, OS build, Electron/browser version, OBS runtime, GPU,
driver, codec, audio device, output and receiver result. Keep receiver audio
recordings local and do not capture private material.

| Scenario | Expected |
| --- | --- |
| NSIS and MSI separately in clean x64 VM | Install, launch, app identity, uninstall; no unexpected upstream update |
| Upgrade an isolated test profile | Settings, server list and user data preserved |
| Microphone, camera, playback device selection | Actual receiver output; mute/PTT/deafen, device change and reconnect |
| Chromium window and display, video only | Explicit selected source; no microphone or system mix |
| Windows 11 window + requested audio | Actual selected process audio; unrelated processes excluded |
| Windows 11 monitor + requested audio | System audio excluding Vibekord's own playback |
| Windows 10 and unresolvable/closed window | Existing conservative video-only behavior; no broader fallback |
| Cancel picker, switch voice/server, stop/start | No stale authorization or unrequested audio |
| League lobby/game switching and Quick Stream | Existing consent and identity checks, no unexpected desktop capture |
| H.264/H.264 High/VP8/VP9/AV1 | Record actual negotiated codec, decoder and GPU evidence; unsupported clearly reported |
| Mixed Sharkord/Vibekord peers | Ordinary capture and voice still work without fork-only negotiation |
| External OBS WHIP on Windows | H.264/AV1 where supported, explicit audio source, one-time token and cleanup |
| Standalone native helper with staged runtime | Probe and monitor capture tests, no native audio claim |

Windows 11 process-loopback gating is preserved. The monitor source must now
have a valid screen ID, not merely a `screen:` prefix. The fixed PowerShell
resolver rechecks the HWND owner and process liveness after inspection. This
narrows a race, not a guarantee of lifetime process identity; actual Chromium
process-loopback behavior and own-audio exclusion require physical tests.
Electron's custom device-ID path remains version-sensitive. No whole-system
fallback for failed window audio and no Windows 10 process-loopback promise.

## Verification limits

The Python layout fixtures and isolated Windows source-ID tests can be run on
Linux; they are synthetic. CI build, PowerShell/user32 runtime, Windows installer
execution, native GPU probes and receiver media tests have not been performed
by this patch. Record failures or unavailable hardware rather than marking 0072
Verified. Run the full workspace gates after integration. Follow 0074/0075 for
full mixed-client and long-running acceptance.
