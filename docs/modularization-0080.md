# Patch 0080: responsibility boundaries

Status: Prepared; full workspace and runtime verification pending.

Baseline: `0689de00678f36070afcc903ed3654c2659d7b90` on `vibekord-dev`, integrating patches 0072–0079.
This patch is an incremental response to A76-07 in the architecture audit.

## Changes

- Client: move microphone capture, DSP settings, mute synchronization, generation
  guards, producer creation and resource retirement into `useMicrophoneCapture`.
  The voice provider retains transport ownership, callback ordering and session
  orchestration. The shared capture helpers and the lifecycle changes from 0079
  remain in use. No new automatic cleanup effect is introduced.
- Server: separate the existing SFU router codec policy from `VoiceRuntime`.
  Codec order, H264 profiles and stereo Opus parameters remain unchanged.
- Client: separate stream comparison/grouping and display formatting from the
  benchmark popover. Existing history, measurement and rendering stay intact.
- Desktop: move session permission handler registration and the existing origin
  comparison out of `server-views.ts`. The same session, server, consent and
  external-link callbacks are supplied by the view. Display capture and view
  ownership remain in the original module. No permission is added or removed.

No dependency, database migration, default, IPC or protocol change is intended.
The patch does not attempt the subsequent 0081 error-path or 0084 security audit.

## Verification

Source regions were fetched at the pinned revision and their byte-level
checksums matched the local patch inputs. `git apply --check` and application
were validated against a reconstructed fixture containing the exact affected
source regions, not a complete checkout. Added Bun tests cover router codec
policy, benchmark comparison and Electron permission handler behavior.

The preparation environment cannot clone github.com and does not have Bun.
Full workspace type checking, formatting/lint, Bun tests, production builds,
Electron execution and live media compatibility remain unverified. Run the
existing 0079 microphone/capture tests and 0070/0074/0075 interoperability gates
in a disposable checkout, with platform tests on the supported systems.

Remaining audit work: review screen-share orchestration, native capture helper,
plugin/SDK boundaries and server runtime state ownership. Do not split further
solely on file size. Record any follow-up extraction and its tests separately.
