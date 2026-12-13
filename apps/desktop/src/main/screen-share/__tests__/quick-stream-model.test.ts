import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  canClaimQuickPicker,
  createQuickPressGate,
  gameProfileKey,
  isSteamGame,
  isWindowSource,
  matchesNativeCapture,
  parseProcStart,
  parseQuickStreamProfile,
  parseX11Focus,
  parseX11Pid,
  readProfileMap,
  sameGameWindow,
  shouldUseQuickPortal,
  type TGameWindowIdentity
} from '../quick-stream-model';

const settings = {
  screenResolution: '1080p',
  screenFramerate: 60,
  screenCodec: 'video/H264',
  screenBitrate: 8000,
  screenContentHint: 'motion'
};
const game: TGameWindowIdentity = {
  sourceId: 'window:42:0',
  pid: 19,
  started: '100',
  executable: '/opt/wine64-preloader',
  gameExecutable: '/games/steamapps/common/Game/game.exe'
};

test('validates and whitelists only quality preferences', () => {
  assert.deepEqual(
    parseQuickStreamProfile({
      ...settings,
      microphoneId: 'private',
      shareSystemAudio: true
    }),
    settings
  );
  for (const bad of [
    { screenFramerate: NaN },
    { screenFramerate: 241 },
    { screenCodec: 'video/unknown' },
    { screenBitrate: 100001 },
    { screenResolution: '9999p' },
    { screenContentHint: 'other' }
  ]) {
    assert.equal(parseQuickStreamProfile({ ...settings, ...bad }), undefined);
  }
});
test('uses only nonzero window IDs and strict X11 output', () => {
  for (const id of [
    'screen:1:0',
    'window:0:0',
    'window:1:1',
    'window:9999999999999999:0',
    'window:1;ls:0'
  ])
    assert.equal(isWindowSource(id), false);
  assert.equal(isWindowSource('window:42:0'), true);
  assert.equal(
    parseX11Focus('_NET_ACTIVE_WINDOW(WINDOW): window id # 0x2a\n'),
    'window:42:0'
  );
  assert.equal(
    parseX11Focus('_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0'),
    undefined
  );
  assert.equal(
    parseX11Focus('_NET_ACTIVE_WINDOW(WINDOW): window id # 0x1, 0x2'),
    undefined
  );
  assert.equal(parseX11Pid('_NET_WM_PID(CARDINAL) = 123'), 123);
  assert.equal(parseX11Pid('_NET_WM_PID(CARDINAL) = 0'), undefined);
});
test('separates games sharing a Wine loader and rejects an unresolved loader', () => {
  assert.ok(isSteamGame(game));
  assert.notEqual(
    gameProfileKey(game, 'linux'),
    gameProfileKey(
      { ...game, gameExecutable: '/games/steamapps/common/Other/other.exe' },
      'linux'
    )
  );
  assert.equal(
    gameProfileKey({ ...game, gameExecutable: undefined }, 'linux'),
    undefined
  );
  assert.equal(
    isSteamGame({
      ...game,
      gameExecutable: '/steamapps/common/Proton 9.0/files/bin/wine'
    }),
    false
  );
});
test('windows profile identity is case-insensitive', () => {
  assert.equal(
    gameProfileKey({ ...game, gameExecutable: 'C:\\Games\\Test.EXE' }, 'win32'),
    gameProfileKey({ ...game, gameExecutable: 'c:/games/test.exe' }, 'win32')
  );
});
test('rejects reused window, pid, process start and game identity', () => {
  assert.equal(sameGameWindow(game, { ...game }), true);
  for (const change of [
    { pid: 20 },
    { sourceId: 'window:43:0' },
    { started: '101' },
    { executable: '/other' },
    { gameExecutable: '/other.exe' }
  ])
    assert.equal(sameGameWindow(game, { ...game, ...change }), false);
  assert.equal(sameGameWindow(game, undefined), false);
});
test('debounces repeated presses until there has been a quiet interval', () => {
  const press = createQuickPressGate();
  assert.equal(press(0), true);
  for (let t = 100; t < 3000; t += 100) assert.equal(press(t), false);
  assert.equal(press(4000), true);
});
test('rejects malformed or oversized local profile maps', () => {
  const key = gameProfileKey(game, 'linux')!;
  assert.deepEqual(
    [...readProfileMap(JSON.stringify({ [key]: settings, unknown: settings }))],
    [[key, settings]]
  );
  assert.equal(readProfileMap('bad').size, 0);
  assert.equal(readProfileMap(' '.repeat(65537)).size, 0);
  assert.equal(
    readProfileMap(
      JSON.stringify({ [key]: { ...settings, screenBitrate: -1 } })
    ).size,
    0
  );
});
test('reads process lifetime even when the comm field contains parentheses', () => {
  const fields = ['S', ...Array(18).fill('0'), '12345', '0'];
  assert.equal(
    parseProcStart('19 (name with ) parens) ' + fields.join(' ')),
    '12345'
  );
  assert.equal(parseProcStart('truncated'), undefined);
});

test('Wayland picker mode requires explicit bridge support', () => {
  assert.equal(shouldUseQuickPortal('linux', 'wayland', true), true);
  for (const optIn of [undefined, false, 'true', 1])
    assert.equal(shouldUseQuickPortal('linux', 'wayland', optIn), false);
  assert.equal(shouldUseQuickPortal('linux', 'x11', true), false);
  assert.equal(shouldUseQuickPortal('win32', 'wayland', true), false);
});
test('picker ticket is bound to the eligible view and expiration', () => {
  const grant = { mode: 'picker' as const, ticket: 'local-ticket', until: 100 };
  assert.equal(canClaimQuickPicker(grant, 'local-ticket', 100, true), true);
  assert.equal(canClaimQuickPicker(grant, 'local-ticket', 101, true), false);
  assert.equal(canClaimQuickPicker(grant, 'local-ticket', 99, false), false);
  assert.equal(canClaimQuickPicker(grant, 'another-ticket', 99, true), false);
  assert.equal(canClaimQuickPicker(grant, null, 99, true), false);
  assert.equal(canClaimQuickPicker(undefined, 'local-ticket', 99, true), false);
});
test('exact native stop cannot stop a replacement or another view', () => {
  const active = { owner: 42, id: 'current' };
  assert.equal(matchesNativeCapture(active, 42, 'current'), true);
  assert.equal(matchesNativeCapture(active, 42, 'previous'), false);
  assert.equal(matchesNativeCapture(active, 43, 'current'), false);
  assert.equal(matchesNativeCapture(undefined, 42, 'current'), false);
  assert.equal(matchesNativeCapture(active, 42), true);
});
