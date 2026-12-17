# Local diagnostic reports

Vibekord keeps a bounded diagnostic history to help investigate real-world media,
capture, rendering and connection bugs without collecting content or uploading
telemetry. The diagnostic schema is shared by the browser, desktop, native OBS
supervisor and server.

## Desktop

In **Settings > General > Diagnostics**, select the minimum level (INFO by
default) and export a ZIP report. DEBUG adds verbose events; WARN and ERROR
reduce the amount of recorded information. The level is saved locally and also
controls the existing desktop and OBS log file thresholds.

The ZIP contains only:

- `system.json`: app and runtime versions, platform, architecture, OS release,
  CPU count, memory size, Electron GPU feature status, report time and session.
- `diagnostics.jsonl`: validated records from the current and previous journal.
- `README.txt`: a reminder that the report is local and should be shared only
  with someone you trust.

The journal is written in the existing desktop logs directory and rolls over at
2 MiB, retaining at most one previous file. Legacy `main.log` and `obs.log`
continue to rotate separately at 5 MiB. They are **not** included in the report:
legacy logs and local DevTools/voice raw snapshots can contain sensitive
information. Review them separately before sharing. Arbitrary remote console
strings are no longer persisted by the main-frame console listener.

The export is available only in the trusted desktop shell, not to hosted server
pages. It uses a native Save dialog and does not transmit files. Local capture
logs include source switches, OBS module/encoder status, timing, audio route,
process-loopback peaks, and native capture progress.

## Browser

The Voice Debug dialog's **Copy diagnostic report** action copies the sanitized
history (up to 1,000 events in the current page). The existing raw debug view
remains local and is not included in that action. The standalone browser does
not write files or preserve history across page reloads. Desktop-hosted Vibekord
pages forward validated events to the desktop journal. Older server versions
that do not implement this schema continue to work, but cannot supply these
browser events.

WebSocket and media lifecycle events include transport state, capture decisions,
DSP transitions, source changes and viewer presentation/fallback. Active screen
video senders and receivers sample RTP counters every 10 seconds, with a maximum
of three layers per sample and no overlapping stats requests. Paused/closed video
does not generate samples. Desktop and server resource samples run every minute.

## Server

Server-side diagnostic events appear in the existing Winston logs and console
output with the prefix `diagnostic ` followed by a schema-v1 JSON object. Use
`docker compose logs` for the running service or inspect its persisted
`combined.log`. Existing 10 MiB/five-file log rotation applies. Server debug
logging remains controlled by the existing server debug configuration. Server
logs are intentionally not gathered by remote desktop clients; review and share
them separately as needed. Legacy server log lines may contain user IDs.

## Format, privacy and limitations

Each diagnostic event includes an epoch-millisecond timestamp, source, level,
fixed event name and individually allowlisted scalars. Desktop/server records
also identify their own application-process session. Media references link
browser and server records when both know the same random transport, producer,
consumer or WHIP resource UUID. Native capture correlation uses an independent
random diagnostic ID rather than the capture authorization ID. These references
are non-secret correlation labels, not authentication or user anonymization.

No tokens, cookies, SDP, IP addresses, URLs, usernames, channel IDs, message
content, raw exceptions, window titles, device labels or media samples are
serialized into the diagnostic schema. A hosted page can fabricate diagnostic
records, so treat them as troubleshooting information rather than trusted audit
evidence. Reports include technical metadata and should be reviewed before
sharing. Rate limits and rotation intentionally drop old or excessive events;
logs do not prove that an event did not occur. Diagnostics are best-effort and
cannot guarantee a report after an abrupt crash or an inaccessible disk.

## Release verification

Run the workspace tests, type checks, formatting and builds. In packaged Windows
and Linux clients, reproduce voice join/rejoin, DSP fallback, window/screen/game
sharing with audio enabled and disabled, source switching, League follow,
viewer crop/enhancement, stream stop and a disconnected server. Export the ZIP
and verify all three files, relevant timelines, media references matching server
events, no raw capture/source names or secrets, and correct saved log-level
behavior. Repeat with a standalone browser, and confirm the raw tab is excluded
from Copy diagnostic report. Check that long sessions rotate the journal and
that a failed export does not affect an active call.
