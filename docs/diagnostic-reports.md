# Diagnostic reports

Vibekord keeps a short local history of media, capture and connection events. Nothing is
uploaded.

## Getting a report

- **Desktop:** Settings > General > Diagnostics exports a ZIP with `system.json`,
  `diagnostics.jsonl` and a `README.txt`. The level is set in the same place.
- **Browser:** **Copy diagnostic report** in the Voice Debug dialog, up to 1,000 events of
  the open page.
- **Server:** lines that start with `diagnostic ` in `logs/diagnostics.log` in the data
  folder. They are not part of a desktop report.

The desktop history is kept in the logs folder, 2 MiB plus one older file. `main.log` and
`obs.log` are separate and **not** in the ZIP, because they can contain private details.

## Server logs

| File | Content |
| --- | --- |
| Console and `combined.log` | What matters for running the server: who joins, voice, screen shares, shared services, warnings and errors |
| `error.log` | Errors only |
| `diagnostics.log` | Everything, including debug details and every request |

`diagnostics.log` is always on. Each file is limited to 10 MB plus four older ones.
`SHARKORD_DEBUG=true` shows the details in the console and in `combined.log` too.

## Reading it

- Media references match between client and server, so one stream can be followed.
- Video statistics are written every 10 seconds, resource use every minute. Paused video
  has none.
- Missing events prove nothing: old and too frequent ones are dropped, and a crash can
  lose the last ones.

## Privacy

`diagnostics.log` of the server also has names, IP addresses and the paths of requests, so
only share its `diagnostic` lines.

In these, only listed events with listed values are written. No tokens, SDP, addresses, names,
messages, window titles, device names or media. Keep it that way when adding an event, see
the schema in `packages/shared`. A server page can send made-up events, so a report is a
help for debugging and not evidence. Look through it before sharing it.
