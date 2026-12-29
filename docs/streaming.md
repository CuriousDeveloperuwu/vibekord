# Streaming

How screen shares are captured, switched, watched and drawn. Open checks are in the
[roadmap](../ROADMAP.md).

## Which sound is shared

| Path | Screen | Window or game |
| --- | --- | --- |
| Windows, Chromium | System sound without Vibekord | Sound of that process |
| Windows, OBS | System sound without Vibekord from Windows 10 2004, everything on older versions | Sound of that process |
| Linux X11, Chromium | System sound without Vibekord | None, an app can fake which process owns a window |
| Linux Wayland | None, unless the portal names the source | None, unless exactly one process matches or the user picks an app |
| Browser | What the browser offers | Sound of a tab, otherwise none |

- Never fall back from one app to the whole system.
- A share without sound is a normal result and does not show a warning.

## Switching the source

- The share keeps its video producer, encoder and quality, so viewers do not rejoin.
- The old source stays until the new one delivers a picture. Cancelling keeps it.
- Choosing a source by hand ends League follow.
- Closing the Wayland portal always needs a new choice. OBS shares on Linux that were
  started with a fixed app sound have to be restarted instead.
- The helper only accepts sources the user approved in the desktop app. The desktop app
  checks the window, process and start time again before it switches.

## Streaming from OBS Studio

Your own OBS can send its picture as your screen share, without the desktop app:

1. Join a voice channel where you may share your screen.
2. Open **User Settings > Screen Sharing > External OBS / WHIP** and prepare a share.
3. In OBS, enter the address and the token in **Settings > Stream > WHIP**. The token works
   once, so create a new one before you connect again.
4. Use H.264 for the video and Opus for the sound. Stop in OBS or in Vibekord. Leaving the
   voice channel ends the share too.

Keep the token private and use HTTPS outside of your own network.

## Bitrate of OBS shares

`native-bitrate-policy.ts` reacts to loss over several seconds and to a rising delay. It
remembers the rate that filled the uplink and stays 15% below it for one to five minutes.
A delay that lower rates do not improve counts as a slower route, not as a full line.
Chromium shares keep the congestion control of the browser.

OBS sends the video at ten times its bitrate, so every frame leaves as one burst and other
traffic waits behind it. The helper sets this to twice the highest bitrate of the stream,
at least 5 Mbit/s. Lower values spread frames further, but delay keyframes. The rate is
fixed while connecting, so it follows the limit and not the current bitrate. Audio is not
held back.

## Pausing hidden streams

A stream nobody sees is paused on the server. Every place that shows one reports it with
`setStreamVisible`: tiles, picture-in-picture and the voice window. Lost reports are
repeated, because a visible stream that stays paused looks frozen.

## Cropping and enhancement

These settings only change the picture of the viewer. They are stored per stream and are
off by default.

- Cropping works without WebGL. OBS reports the real size of its source, so black bars are
  removed without guessing. Older servers need the manual content ratio.
- NIS, FSR 1 and CAS run as WebGL2 shaders on every shown frame, on the main thread. The
  output is limited to twice the source, 4096 pixels per side and 3840x2160 in total.
- Without hardware WebGL2 the normal video is shown.
- High sharpness makes compression blocks more visible.
- Picture-in-picture and the voice window show the original video.
- The shaders are ports with their MIT notices in the files. They assume SDR.

```sh
cd apps/client
bun test src/components/channel-view/voice/stream-presentation
python3 src/components/channel-view/voice/stream-presentation/__tests__/shader-smoke.py
```

## GPU decoding on Linux

Chromium blocks video decoding on NVIDIA cards because their VA-API driver is unofficial.
The desktop setting for it adds `VaapiOnNvidiaGPUs` at the next start.
