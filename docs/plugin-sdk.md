# Vibekord plugin SDK additions

Everything here is on top of the Sharkord SDK v3. An official Sharkord server
does not have it and still accepts the plugin, because the SDK number is the
same. A plugin meant for both has to check first, for example `if (ctx.rooms)`
on the server. In Vibekord Desktop the client functions also exist on an
official server, where messages are rejected, so let your server half tell the
client what works.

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

Each registered action is counted on its own, per user. The server's global
limit (120 calls a minute by default) applies to each of them. An action can ask
for less:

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

## Messages from the client

For input that needs no answer, such as a movement. The way back is `ctx.push`.

```ts
// client, once at module scope
const sendMessage = createSendMessage<TSharkord>();

await sendMessage({ x, y });

// server
ctx.clients.onMessage(({ userId, data }) => { ... });
ctx.clients.onMessage(handler, { requiresPermission: 'play' });
```

- At most 4 KB, over the connection that is already open, not in the activity
  log.
- `userId` is verified, `data` is not. Check it.
- The type is `messages` in the contract.
- Messages are handed over as they arrive. Number them if the order matters.

## Limits per plugin

Without a budget each action has the global limit of the server and messages
have 100 per 10 seconds, always per user. A plugin that needs more asks in its
manifest:

```json
"budget": {
  "actions": { "maxRequests": 200, "windowMs": 10000 },
  "messages": { "maxRequests": 300, "windowMs": 10000 }
}
```

The owner allows it on the page of the plugin in the server settings. Until
then, and after an update that asks for something else, the earlier limits
apply. The `actions` budget is shared by all actions of the plugin and replaces
the global limit, `rateLimit` of an action still applies. At most 100 per
second. Using up a budget only slows down this plugin for this user.

`sendMessage` resolves with what is left. `createGetBudget()` returns a function
that reads it at any time, without using any of it:

```ts
const getBudget = createGetBudget();
const { messages, actions } = await getBudget();
// messages: { maxRequests, windowMs, remaining, resetInMs }, actions by name
```

## Rooms

```ts
const room = ctx.rooms.create({
  maxMembers: 4,
  reconnectMs: 30_000,
  onJoin: ({ userId }) => { ... },
  onDisconnect: ({ userId }) => { ... },
  onReconnect: ({ userId }) => room.send({ state }),
  onLeave: ({ userId, reason }) => { ... }
});

room.join(userId); // false when it is full or the user is offline
room.send({ tick }, { except: [userId] });
room.close();
```

- A member is a user, not a connection. Losing the last connection starts
  `reconnectMs`, and only then the user leaves with the reason `disconnected`.
- What was sent meanwhile is not delivered later. Send the state in
  `onReconnect`.
- Rooms are in memory and end with the plugin.

## Workers

```ts
// server/pathfinder.js
export default async (input) => findPath(input);

// server/index.js
const worker = ctx.workers.create('server/pathfinder.js', {
  memoryLimitMb: 256,
  timeoutMs: 5_000,
  idleMs: 5 * 60_000
});
const path = await worker.run({ from, to });
```

- A process of its own, so a long calculation does not hold up the server. One
  run at a time per worker, at most four workers per plugin.
- Above a limit the process is killed and `run` rejects. `idleMs` without work
  (a minute by default, at most ten) and unloading the plugin end it too.
- `run` starts a new process by itself. `worker.start()` does it ahead of time
  and starts `idleMs` over, for example when a message from the client says that
  the player is back: `ctx.clients.onMessage(() => worker.start())`.
- A new process knows nothing of the old one. Pass what a run needs as its
  input.
- Input and result are copied, the environment of the server is not passed on.
- It is not a sandbox. The file can use the disk and the network.
- The file is not part of the server bundle, so your build has to emit it.

## Plugins that need each other

```json
"dependencies": { "game-core": "^1.2.0" }
```

`game-core` loads first and its `ctx.api.get('game-core')` works in `onLoad`. If
it is missing, disabled or has another version, the plugin does not load and its
page says why. It loads by itself once that is fixed. Turning the dependency off
later leaves the plugin running, listen to `ctx.api.onChange`. `ctx.api.list()`
also has the versions.

An official Sharkord server ignores `dependencies` and `budget`.

## Who has a page open

```ts
ctx.events.on('page:opened', ({ pageId, userId }) => { ... });
ctx.events.on('page:closed', ({ pageId, userId }) => { ... });

ctx.pages.viewers('game'); // user ids
await ctx.push.toPage('game', { pageId: 'game', tick: 1 });
```

- A user counts once, however many tabs they have. `page:closed` follows the
  last one, also when the connection is lost.
- Open means shown in the main view. A hidden `keepAlive` page is closed. A
  window in the background is still open.
- After a reload of the plugin, `viewers` already lists who has the page open,
  without a `page:opened`.
- `toPage` reaches every connection of these users, so name the page in the
  data.
- Pages are declared in the client bundle. The server checks that the user may
  open the plugin's pages, not that `pageId` exists.

## Client assets

Files in `client/assets/` are served next to the bundle and cached for a year.

**They are readable without signing in, by anyone who knows the address.** The
permission of a page does not cover them. Never put keys, private data or
anything that is only for some users there. Serve those through `ctx.http` with
`requiresPermission`.

The name must carry a content hash of at least 8 characters, after the last `-`
or `.`: `logo-B3xK9f2Q.png`. It needs a digit or an upper case letter, so that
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

The page is hidden instead of removed when the user leaves it. Timers, sounds
and pushes go on, so pause what nobody sees. At most four hidden pages are kept,
the one left longest ago goes first. Reloading the client or losing access ends
all of them.

Hidden pages are silent unless the user turns that off in the settings. The
client mutes `<audio>` and `<video>` elements of the page and `usePluginAudio`.
It cannot reach Web Audio, `new Audio()` and sandboxed frames, so silence those
yourself while `usePageVisible()` is `false`.

What a page adds to `document.body` stays visible when the page is hidden.
Remove or hide it yourself, and keep its `z-index` below 40: from there on it
covers the drawers on phones and the dialogs of the client.

## Profile pictures

`useUserAvatarUrl(userId)` in a component, `actions.getUserAvatarUrl(userId)`
elsewhere. Both return `undefined` for a user without a picture. The address can
carry a token that expires, so do not store it.
