# Hosting

## Ports

| Port | For |
| --- | --- |
| `4991/tcp` | Web client and API, the one your reverse proxy points to |
| `40000/udp` and `40000/tcp` | Voice, video and streams |
| `40001/udp` | Direct connections of [shared services](shared-services.md), optional |

The last one is always the port after the one for voice. A reverse proxy such as Caddy or
nginx only handles `4991`. The other ports have to reach the server directly.

Use HTTPS for everything but `localhost`. Browsers only allow the microphone, the camera
and screen sharing there.

## Settings

The server writes a `config.ini` into its data folder. Environment variables win over it:

| Variable | For |
| --- | --- |
| `SHARKORD_DATA_PATH` | Folder for the database, uploads, plugins and logs |
| `SHARKORD_HOST`, `SHARKORD_PORT` | Address and port of the web client and API |
| `SHARKORD_WEBRTC_PORT` | Port for voice and streams |
| `SHARKORD_WEBRTC_ANNOUNCED_ADDRESS` | Public address, if the server does not find it by itself |
| `SHARKORD_WEBRTC_INTERNAL_ANNOUNCED_ADDRESS` | Address in your own network, for a server at home |
| `SHARKORD_TRUSTED_PROXIES` | Addresses of your reverse proxy, private networks are trusted already |
| `SHARKORD_WEBRTC_MAX_BITRATE` | Limit for incoming media per connection in bit/s, `0` for none |
| `SHARKORD_WEBRTC_MAX_OUTGOING_BITRATE` | Limit for outgoing media per connection in bit/s, `0` for none |

New servers have no bitrate limit. An existing `config.ini` keeps the limit it has.

## Updating

1. Stop the server.
2. Copy the data folder. It holds everything, there is no other backup.
3. Replace the server file with the one of the new release and start it.

The server does not update itself. It saves a copy of the database before it changes its
structure, but not of uploads and settings.

## Coming from Sharkord

Vibekord uses the same data formats. Try it with a copy of your data folder first and keep
the original. Sharkord apps can still connect to a Vibekord server.
