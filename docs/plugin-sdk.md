# Vibekord plugin SDK additions

Everything here is on top of the Sharkord SDK v3. An official Sharkord server does
not have it and still accepts the plugin, because the SDK number is the same. A
plugin meant for both has to check first, for example `if (ctx.pages)` on the
server and `store.hooks.usePageVisible` on the client.

## SDK versions

Plugins built for SDK v2 and v3 load. For v2:

- `requires` on actions, commands and HTTP routes is read as
  `requiresNativePermission`. A v3 plugin that still uses `requires` is refused,
  since ignoring it would leave the handler open to everyone.
- `full_screen` in `ctx.ui.enable()` guards the pages, and components in the
  `full_screen` slot are shown as a page.
- `usePlaybackDeviceId` still works.

Not everything behaves as it did in v2. `ctx.messages.edit` only reaches the
plugin's own messages, and direct messages between users are out of reach.
Access that an admin had set per command, action or route is gone after the
upgrade to 0.0.35, and the declared permission applies again. The upgrade also
disables these plugins, so an admin has to turn them back on.

## Action rate limits

Each registered action is counted on its own, per user. The server's global limit
(120 calls a minute by default) applies to each of them. An action can ask for less:

```ts
ctx.actions.register({
  name: 'roll',
  rateLimit: { maxRequests: 5, windowMs: 10_000 },
  async executes() { ... }
});
```

Both limits are checked, so this one can never raise the limit of the admin. The
window is at least one second. The caller learns how long to wait:

```ts
import { getRetryAfterMs } from '@sharkord/plugin-sdk/client';

try {
  await callAction('roll');
} catch (error) {
  const retryAfterMs = getRetryAfterMs(error);
}
```

## Who has a page open

```ts
ctx.events.on('page:opened', ({ pageId, userId }) => { ... });
ctx.events.on('page:closed', ({ pageId, userId }) => { ... });

ctx.pages.viewers('game'); // user ids
await ctx.push.toPage('game', { pageId: 'game', tick: 1 });
```

- A user counts once, however many tabs they have. `page:closed` follows the last
  one, also when the connection is lost.
- Open means shown in the main view. A hidden `keepAlive` page is closed. A window
  in the background is still open.
- After a reload of the plugin, `viewers` already lists who has the page open,
  without a `page:opened`.
- `toPage` reaches every connection of these users, so name the page in the data.
- Pages are declared in the client bundle. The server checks that the user may
  open the plugin's pages, not that `pageId` exists.

## Client assets

Files in `client/assets/` are served next to the bundle and cached for a year.

**They are readable without signing in, by anyone who knows the address.** The
permission of a page does not cover them. Never put keys, private data or anything
that is only for some users there. Serve those through `ctx.http` with
`requiresPermission`.

The name must carry a content hash of at least 8 characters, after the last `-` or
`.`: `logo-B3xK9f2Q.png`. It needs a digit or an upper case letter, so that
`my-component.js` is not taken for one. The plugin log names every file that is
not served. The address follows from the bundle:

```ts
const logo = new URL('./assets/logo-B3xK9f2Q.png', import.meta.url).href;
```

Code loaded on demand must not import `../index.js`: the client loads the bundle
with a version in the address, so it would run a second time.

## Pages that stay open

```tsx
export const pages: TPluginPages = [
  { id: 'game', label: 'Game', component: Game, keepAlive: true }
];

const Game = () => {
  const visible = usePageVisible();
  ...
};
```

The page is hidden instead of removed when the user leaves it. Timers, sounds and
pushes go on, so pause what nobody sees. At most four hidden pages are kept, the one
left longest ago goes first. Reloading the client or losing access ends all of them.

## Profile pictures

`useUserAvatarUrl(userId)` in a component, `actions.getUserAvatarUrl(userId)`
elsewhere. Both return `undefined` for a user without a picture. The address can
carry a token that expires, so do not store it.
