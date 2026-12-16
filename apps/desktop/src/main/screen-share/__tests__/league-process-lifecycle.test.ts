import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  hasLeagueGameProcess,
  matchLeagueWindows,
  pickWindowsLeagueWindow
} from '../league-window';

const root = 'C:/Riot Games/League of Legends';
const client = { id: 'window:10:0', name: 'League of Legends' };
const game = { id: 'window:20:0', name: 'League of Legends (TM) Client' };
const lobbyOwner = { id: '10', executable: `${root}/LeagueClientUx.exe` };
const gameOwner = {
  id: '20',
  executable: `${root}/Game/League of Legends.exe`
};

test('holds the game across temporary HWND loss, then returns to the lobby after process exit', () => {
  const installation = root.toLowerCase();
  const duringLoading = [lobbyOwner, { ...gameOwner, id: '0' }];
  const windows = matchLeagueWindows([client], duringLoading, 'win32');
  const hold = hasLeagueGameProcess(duringLoading, installation, 'win32');
  assert.equal(hold, true);
  const ready = matchLeagueWindows(
    [client, game],
    [lobbyOwner, gameOwner],
    'win32'
  );
  assert.equal(
    pickWindowsLeagueWindow(ready, installation, client.id, 'client', hold),
    game.id
  );

  assert.equal(
    pickWindowsLeagueWindow(windows, installation, game.id, 'game', hold),
    null
  );
  assert.equal(
    pickWindowsLeagueWindow(windows, installation, client.id, 'client', hold),
    client.id
  );
  const next = { ...game, id: 'window:30:0' };
  const restored = matchLeagueWindows(
    [client, next],
    [lobbyOwner, { ...gameOwner, id: '30' }],
    'win32'
  );
  assert.equal(
    pickWindowsLeagueWindow(restored, installation, game.id, 'game', true),
    next.id
  );
  assert.equal(
    pickWindowsLeagueWindow(
      restored,
      installation,
      next.id,
      'game',
      hasLeagueGameProcess([lobbyOwner], installation, 'win32')
    ),
    client.id
  );
});

test('process hints do not authorize an arbitrary or zero HWND, or another installation', () => {
  const installation = root.toLowerCase();
  assert.equal(
    matchLeagueWindows(
      [{ ...game, id: 'window:0:0' }],
      [{ ...gameOwner, id: '0' }],
      'win32'
    ).length,
    0
  );
  assert.equal(
    hasLeagueGameProcess(
      [
        {
          id: '0',
          executable: 'D:/League of Legends/Game/League of Legends.exe'
        }
      ],
      installation,
      'win32'
    ),
    false
  );
  assert.equal(
    hasLeagueGameProcess(
      [{ id: '0', executable: 'C:/Windows/notepad.exe' }],
      installation,
      'win32'
    ),
    false
  );
});
