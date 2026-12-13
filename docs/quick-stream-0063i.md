# 0063i — Quick Stream lifecycle hardening

Status: Prepared. No new game-library, profile UI or audio permissions.
0063e–h were not requested and are not roadmap requirements.

## Changes

- Bind a quick start/stop to its original producer transport and voice channel.
  Delayed picker results, failed/retired transport producers and stale audio
  callbacks must not change the replacement session. Capture grants are claimed
  immediately before the Chromium display request. Pending capture references
  are cleaned without clearing a replacement session's tracks.
- Screen share settings requests settle if their dialog is replaced, closed or
  the guarded session becomes stale. Confirmation still requires the live
  dialog and session. The dialog subscriber is removed on settlement.
- A Quick OBS startup has one local abort signal until completion. Switching
  the active view or most recent voice session revokes pending capture grants
  and aborts in-flight native startup; a completed share is not stopped by a
  view change. The native relay reservation and child are cancelled by their
  own identity. A failed stop IPC retains the exact capture ID for retry.
- Do not persist portal or audio permissions or make the handshake mandatory.

## Automated checks

Run `bun run magic` and `bun run test` in the repository. New focused tests:
`apps/client/src/components/voice-provider/__tests__/quick-stream-lifecycle.test.ts`
and `apps/desktop/src/main/screen-share/__tests__/quick-native-start.test.ts`.
The tests use real lifecycle helpers with fake deferred IPC/child cancellation
and transport identities. They are not Electron or SFU end-to-end tests.

## Required platform integration checks (phase 5)

| Scenario | Expected |
| --- | --- |
| Hold/repeat Quick Stream during confirmation or native startup | One operation; no overlapping helper or duplicate producer |
| Switch A→B→A during a picker / OBS handshake | Old grant revoked; no stale share start |
| Leave and rejoin the same channel while capture is pending | No old producer or state update applied to the new transport |
| Deny/cancel portal, source picker, audio picker, settings | No unintended desktop or all-audio fallback; explicit video-only behavior |
| Native helper fails or exits while starting | Relay and audio cleanup, no orphaned helper, next start works |
| Native stop rejects; retry | Exact owned ID retained, never stop a replacement |
| OBS already exited / manual share replaces it | Stale ID cleared, replacement remains untouched |
| League lobby/game/lobby, manual lock and source loss | Existing 0063 behavior retained |
| Real Windows/X11, Wayland portal/OBS, mixed Sharkord rooms | Run 0071–0075 and document limits |

The portal still requires explicit source confirmation. Main-process authorization
cannot prove that a renderer's native dialog selects a particular game. Closing
or denying audio selection can intentionally continue with video only. Failed
WHIP DELETE can rely on the server timeout; a token issued just before a voice
session change is left to server-side expiration rather than stopping a possibly
unrelated replacement. Full real-device tests remain outstanding.
