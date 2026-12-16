import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  findMissingLeagueWindows,
  matchLeagueWindows,
  matchNativeLeagueWindows,
  pickLeagueWindow
} from '../league-window';

const client = { id: 'window:10:0', name: 'League of Legends' };
const game = { id: 'window:20:0', name: 'League of Legends (TM) Client' };
const root = 'C:/Riot Games/League of Legends';
const owners = [
  { id: '10', executable: `${root}/LeagueClientUx.exe` },
  { id: '20', executable: `${root}/Game/League of Legends.exe` }
];

test('follows game and returns to same-installation lobby', () => {
  const windows = matchLeagueWindows([client, game], owners, 'win32');
  assert.equal(windows.length, 2);
  assert.equal(pickLeagueWindow(windows, windows[0].root, client.id), game.id);
  assert.equal(
    pickLeagueWindow(windows.slice(0, 1), windows[0].root, game.id),
    client.id
  );
});

test('rejects spoofed title and other installation', () => {
  assert.equal(
    matchLeagueWindows(
      [game],
      [{ id: '20', executable: 'C:/Windows/notepad.exe' }],
      'win32'
    ).length,
    0
  );
  const windows = matchLeagueWindows(
    [client, game],
    [
      owners[0],
      {
        id: '20',
        executable: 'D:/League of Legends/Game/League of Legends.exe'
      }
    ],
    'win32'
  );
  assert.equal(
    pickLeagueWindow(windows, windows[0].root, client.id),
    client.id
  );
});

test('ignores screen capture and Linux', () => {
  assert.equal(
    matchLeagueWindows([{ ...client, id: 'screen:10:0' }], owners, 'win32')
      .length,
    0
  );
  assert.equal(matchLeagueWindows([client, game], owners, 'linux').length, 0);
});

test('matches macOS client and game bundle executables', () => {
  const root = '/Applications/League of Legends.app/Contents/LoL';
  const windows = matchLeagueWindows(
    [client, game],
    [
      {
        id: '10',
        executable: `${root}/LeagueClientUx.app/Contents/MacOS/LeagueClientUx`
      },
      {
        id: '20',
        executable: `${root}/Game/LeagueofLegends.app/Contents/MacOS/LeagueofLegends`
      }
    ],
    'darwin'
  );
  assert.equal(pickLeagueWindow(windows, root, client.id), game.id);
});

test('does not select an ambiguous new game window', () => {
  const windows = matchLeagueWindows(
    [client, game, { ...game, id: 'window:30:0' }],
    [...owners, { ...owners[1], id: '30' }],
    'win32'
  );
  assert.equal(
    pickLeagueWindow(windows, windows[0].root, client.id),
    client.id
  );
});

test('OBS can follow a native fullscreen window Chromium does not enumerate', () => {
  const installation = 'D:/Games/League';
  const nativeOwners = [
    { id: '10', executable: `${installation}/LeagueClientUx.exe` },
    { id: '20', executable: `${installation}/Game/League of Legends.exe` },
    { id: '40', executable: 'E:/League/Game/League of Legends.exe' },
    { id: '0', executable: `${installation}/Game/League of Legends.exe` }
  ];
  const chromium = matchLeagueWindows(
    [{ ...client, name: 'Localized lobby' }],
    nativeOwners,
    'win32'
  );
  assert.equal(
    pickLeagueWindow(chromium, installation.toLowerCase(), client.id),
    client.id
  );
  const native = matchNativeLeagueWindows(nativeOwners);
  assert.equal(
    pickLeagueWindow(native, installation.toLowerCase(), client.id),
    game.id
  );
});

test('native matching rejects zero handles, unknown executables and duplicate owners', () => {
  const native = matchNativeLeagueWindows([
    { ...owners[0], id: '0' },
    { id: '20', executable: 'C:/Windows/notepad.exe' },
    owners[1]
  ]);
  assert.deepEqual(native, []);
});

test('adds only native League windows missing from the picker', () => {
  const native = matchNativeLeagueWindows(owners);
  assert.deepEqual(
    findMissingLeagueWindows([game], native).map(({ sourceId, role }) => ({
      sourceId,
      role
    })),
    [{ sourceId: client.id, role: 'client' }]
  );
  assert.deepEqual(findMissingLeagueWindows([client, game], native), []);
});
