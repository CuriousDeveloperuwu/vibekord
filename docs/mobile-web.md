# Phone browser

The web client is the only way to use Vibekord on a phone. A phone keeps the phone
layout when it is turned sideways, even though it is then wider than `md`.

## Layout

- `md`, `max-md` and `phone-landscape` in `apps/client/src/index.css` detect a phone by
  its touch screen and device size. `MEDIA_QUERY` in
  `packages/ui/src/lib/use-media-query.ts` mirrors them, change both together. The
  window height is not used, because an open keyboard shrinks it.
- Without an open channel the channel list fills the screen. A plugin with a home
  screen still comes first.
- Plugin components of the header and the composer fold behind a button. They stay
  mounted while they are hidden.
- A running call shows a small bar with mute, deafen and disconnect above everything
  else. Sideways the call controls stand next to the tiles.
- Settings show the list first, then the selected entry.
- The back button leaves the open layer first, see `useBackGuard`.

## Fullscreen

Plugin pages have a fullscreen button on every device. The page is expanded with CSS
and the document enters fullscreen, so its dialogs stay visible and it never remounts.
iPhones have no fullscreen for pages. There the page and the voice grid cover the
app, while the browser bars stay. Installed on the home screen, the bars are gone too.

The exit button stays visible on touch devices and is above anything a plugin draws.
With a mouse it appears at the top edge.

Swipes inside a plugin page belong to the plugin. The header still opens the drawers.

## Checked

`packages/e2e/tests/mobile.pw.ts` runs in emulated Chromium, upright and sideways,
also without the fullscreen API. Real devices, Safari, its keyboard handling and
screen locking during a call are not tested.
