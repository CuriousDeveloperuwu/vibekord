// desktopCapturer returns native HWNDs on Windows and CGWindowIDs on macOS.
// A window title alone must never authorize capturing a different application.
export type TWindowOwner = { id: string; executable: string };
export type TLeagueWindow = {
  sourceId: string;
  root: string;
  role: 'client' | 'game';
};
export type TWindowSource = { id: string; name: string };

export const isLeagueWindowTitle = (name: string) =>
  /^League of Legends(?: \(TM\) Client)?$/i.test(name.trim());

const getLeagueIdentity = (executable: string, platform: string) => {
  const path = executable.replace(/\\/g, '/');
  const patterns =
    platform === 'win32'
      ? [
          /^([a-z]:\/.+)\/LeagueClientUx\.exe$/i,
          /^([a-z]:\/.+)\/Game\/League of Legends\.exe$/i
        ]
      : platform === 'darwin'
        ? [
            /^(.*\/League of Legends\.app\/Contents\/LoL)\/LeagueClientUx\.app\/Contents\/MacOS\/LeagueClientUx$/i,
            /^(.*\/League of Legends\.app\/Contents\/LoL)\/Game\/LeagueofLegends\.app\/Contents\/MacOS\/LeagueofLegends$/i
          ]
        : [];

  for (const [index, pattern] of patterns.entries()) {
    const match = pattern.exec(path);
    if (match) {
      return {
        root: platform === 'win32' ? match[1].toLowerCase() : match[1],
        role: index === 0 ? ('client' as const) : ('game' as const)
      };
    }
  }
  return undefined;
};

export const matchLeagueWindows = (
  sources: TWindowSource[],
  owners: TWindowOwner[],
  platform: string
): TLeagueWindow[] => {
  const result: TLeagueWindow[] = [];
  for (const source of sources) {
    const handle = /^window:(\d+):0$/.exec(source.id)?.[1];
    if (
      !handle ||
      handle === '0' ||
      (platform !== 'win32' && !isLeagueWindowTitle(source.name))
    )
      continue;
    const matches = owners.filter((owner) => owner.id === handle);
    if (matches.length !== 1) continue;
    const identity = getLeagueIdentity(matches[0].executable, platform);
    if (identity) result.push({ sourceId: source.id, ...identity });
  }
  return result;
};

// OBS can open a verified native window even when Chromium omits it.
export const matchNativeLeagueWindows = (owners: TWindowOwner[]) => {
  const sources = [...new Set(owners.map(({ id }) => id))].map((id) => ({
    id: `window:${id}:0`,
    name: ''
  }));
  return matchLeagueWindows(sources, owners, 'win32');
};

export const findMissingLeagueWindows = (
  sources: readonly TWindowSource[],
  windows: readonly TLeagueWindow[]
) => {
  const offered = new Set(sources.map(({ id }) => id));
  return windows.filter(({ sourceId }) => !offered.has(sourceId));
};

// A process without a window (HWND 0) is useful only as a lifecycle hint,
// never as permission to capture. Only the locally verified installation counts.
export const hasLeagueGameProcess = (
  owners: TWindowOwner[],
  root: string,
  platform: string
) =>
  owners.some(({ executable }) => {
    const identity = getLeagueIdentity(executable, platform);
    return identity?.root === root && identity.role === 'game';
  });

// Prefer the game, then the lobby. Ambiguous new windows are not auto-selected.
export const pickLeagueWindow = (
  windows: TLeagueWindow[],
  root: string,
  previousId: string,
  holdGame = false
): string | null => {
  const eligible = windows.filter((window) => window.root === root);
  for (const role of ['game', 'client'] as const) {
    const matches = eligible.filter((window) => window.role === role);
    const previous = matches.find((window) => window.sourceId === previousId);
    if (previous) return previous.sourceId;
    if (matches.length === 1) return matches[0].sourceId;
    if (role === 'game' && holdGame) return null;
    if (matches.length > 1) {
      return (
        eligible.find((window) => window.sourceId === previousId)?.sourceId ??
        null
      );
    }
  }
  return null;
};

// Wait for the game window during startup. Once sharing the game, only its
// process exiting permits a return to the launcher.
export const pickWindowsLeagueWindow = (
  windows: TLeagueWindow[],
  root: string,
  previousId: string,
  previousRole: TLeagueWindow['role'],
  gameRunning: boolean
): string | null => {
  if (!gameRunning) {
    return pickLeagueWindow(
      windows.filter(({ role }) => role === 'client'),
      root,
      previousId
    );
  }
  return pickLeagueWindow(windows, root, previousId, previousRole === 'game');
};
