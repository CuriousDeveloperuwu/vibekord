# Sharkord Desktop 0.1.4 parity check

Compared on 2026-12-13 with the official [Desktop 0.1.4 release](https://github.com/Sharkord/sharkord-desktop/releases/tag/v0.1.4)
and [web/server 0.0.34 release](https://github.com/Sharkord/sharkord/releases/tag/v0.0.34).
The desktop release repository stores binaries. The corresponding source in the
main repository is `f794ac0` for desktop and `861725e8` for web/server. The
common source commit was `052f8362`, which already includes custom links and
per-server Trusted Links.

| Area | Verified source or integration |
| --- | --- |
| Desktop 0.1.4 | Custom links, per-server trusted schemes and management were already present. The AppImage runtime was already configured for FUSE 3. |
| Desktop 0.1.3 | Native context menu, removal from the unreachable screen and Chromium feature flags were already present. |
| Web/server 0.0.34 | Mobile navigation, link embeds, OIDC session revocation, upload focus and setup timing are present from the shared baseline. |
| SDK | Integrated the upstream channel-list item slot and its capability filtering. |
| Server | Integrated upstream role hierarchy and channel access checks, plus address pinning for outbound media proxy and preview requests. |
| Vibekord | Retained the native capture, OBS, Quick Stream, audio processing and desktop bridge extensions. Vibekord remains a separate release and updater identity. |
| Branding | Derived the Web, PWA and desktop icon assets from the user-supplied Retro CRT Starburst PNG. Public icon paths and the [source PNG](assets/retro-crt-starburst.png) are preserved. |

The address-pinning work addresses the specific missing connection binding
identified in H87-02. Broader outbound and release acceptance remain separate
review items. Version changes are local. Automatic updates remain gated.

## Verification

- 2,934 Bun tests passed. The full Chromium Playwright run had 58 passes and
  two configured skips. The separate plugin suite also exercised the new
  sidebar slot with text and voice channels.
- Client and desktop builds, workspace types and lint, and the frozen lockfile
  check passed. The Chromium-only Vibekord 0.1.4 Linux x64 AppImage was built,
  extracted and verified without opening a window. Its manifest records
  SHA-256 `f737bbe0c8c7d1ec9861bbf3e2561b68be525e20ed5e645b967a21174b5c6e8c`.
- Headless Chromium decoded voice and screen video/audio in both directions
  between the real Vibekord and Sharkord clients on both 0.0.34 servers.
  Sharkord's three-layer and Vibekord's single-layer shares both passed
  teardown. The existing `Consumer not found` warning was reproduced when
  pausing a consumer that had already gone away.
- The targeted Firefox matrix still failed at received mono audio after
  successful login and voice join, including a Sharkord-only baseline case.
  This run did not establish the underlying browser, test-fixture or product
  cause. Native desktop bridge runtime, hardware and Windows/macOS installation
  require separate platform checks.
