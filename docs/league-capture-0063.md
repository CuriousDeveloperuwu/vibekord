# 0063: League of Legends automatic capture switch

Status: Prepared; based on `vibekord-dev` at `0b643900` with 0059–0062 applied.
The existing Windows/macOS Electron League follow is extended, not replaced.
No live League/desktop capture, complete workspace build or mixed-client test
was performed during patch preparation.

## Behavior and boundaries

- Initial source selection and trusted local opt-in dialog remain mandatory.
  The existing window owner/executable and installation checks remain in force.
- Prepare/confirm require the active connected voice server and same-origin main
  frame. Target lookup checks the original server's voice membership and origin
  before and after asynchronous enumeration; a hidden view can continue streaming.
- Only a verified target listed in the lease can be opened; identity is rechecked
  before `replaceTrack`. Missing verified source suppresses its video and audio
  while recovery runs. Enumeration failure alone is not evidence of disappearance.
- The lock action on the own screen-share card disables future switches, revokes
  the desktop lease, and retains the current track and producer. A replacement
  already submitted to WebRTC may finish; it is not rolled back. An ordinary
  ended track still expires. The local opt-out at selection time is unchanged.
- The desktop's current role is updated from a reported, previously verified
  committed target, not a merely proposed target. Windows process-lifecycle
  hold remains a hint only, not capture authorization.
- Only video is replaced; no new audio capture or wider audio permission. The
  existing source-loss grace and server producer lifecycle are retained. The
  lock action is not a new arbitrary window picker or a resume permission.
- Linux/Proton, broader game detection, external OBS and managed libobs are
  unchanged. League follow is not promised on those capture paths. Existing
  browser permission controls and bridge protocol are unchanged.

## Runtime acceptance (Windows and macOS)

| Scenario | Expected |
| --- | --- |
| Decline local prompt | Selected window remains; no follow button or switch |
| Accept prompt; enter game; return to lobby | Same screen producer/voice session, verified windows only |
| Game window temporarily disappears | Video/audio suppressed while source is missing; recover or expire |
| Game capture fails before replacement | Old still-authorized lobby remains; no premature game-role commit |
| Multiple ambiguous game windows / other installation / spoofed title | No unauthorized automatic selection |
| Click lock in lobby or game | No later switch; same producer; normal stop and grace still work |
| Click lock during capture or revalidation | Uncommitted replacement stopped; no new switch |
| Click lock during already submitted replaceTrack | In-flight switch may finish; no subsequent switches |
| Stop via OS controls on existing window | Never silently restart |
| Disconnect, reconnect, navigate, close or switch server view | Old lease invalidated on disconnect/navigation; no new capture without consent; hidden connected view remains eligible |
| Denied permissions, reused HWND, identity lookup failure | No unverified new source; ordinary sharing still works |
| Audio off / selected application / enabled audio | No wider audio scope; missing-source audio muted until recovery |
| Sharkord peer or desktop without League bridge | Ordinary capture unchanged |

Use the existing voice/session tests plus `bun test` for the two League test
folders and client recovery tests, then `bun run magic` and the client/desktop
builds. Verify actual producer ID, codec, source identity, frame loss and audio
scope on a second client. Test lifecycle against the actual game and OS capture
controls; deterministic tests cannot prove native HWND/CGWindowID security or
real capture behavior. Do not mark 0063 verified until these checks pass.
