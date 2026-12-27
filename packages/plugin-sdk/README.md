# Sharkord Plugin SDK

For docs, see [docs](https://sharkord.com/docs/plugins/overview).

### Mouse capture

Import `captureMouse` from `@sharkord/plugin-sdk/client` and call it from a
click on your game surface. While captured, mouse events expose relative
movement through `movementX` and `movementY`. The promise rejects if the
browser denies capture. Keep the returned release function for your stop
control and component cleanup.

For fullscreen, enter fullscreen on the game surface first, then capture
that same element on a click. Holding Escape for 700 ms releases the mouse
and closes that plugin fullscreen. Browsers can also release the pointer
with their own Escape gesture. A plugin calling the release function itself
can stay in fullscreen.
