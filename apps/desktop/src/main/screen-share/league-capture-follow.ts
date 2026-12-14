import type { TLeagueCaptureTarget } from '@sharkord/shared';
import {
  desktopCapturer,
  dialog,
  type BrowserWindow,
  type DesktopCapturerSource
} from 'electron';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  hasLeagueGameProcess,
  isLeagueWindowTitle,
  matchLeagueWindows,
  pickLeagueWindow,
  type TWindowOwner
} from './league-window';

const exec = promisify(execFile);
const PREPARE_MS = 30_000;
const IDENTITY_REFRESH_MS = 8_000;

// Fixed scripts, no renderer-controlled arguments or shell interpolation.
const WINDOWS_OWNERS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$rows = @(Get-Process -Name 'LeagueClientUx','League of Legends' -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.Path) {
    @{ id = $_.MainWindowHandle.ToInt64().ToString(); executable = $_.Path }
  }
})
ConvertTo-Json -InputObject $rows -Compress
`;

const MAC_OWNERS = `
ObjC.import('CoreGraphics');
ObjC.import('AppKit');
var rows = [];
var list = $.CGWindowListCopyWindowInfo(0, 0);
if (list) {
  var count = $.CFArrayGetCount(list);
  for (var i = 0; i < count; i++) {
    try {
      var win = ObjC.castRefToObject($.CFArrayGetValueAtIndex(list, i));
      var pid = Number(ObjC.unwrap(win.objectForKey('kCGWindowOwnerPID')));
      var id = String(ObjC.unwrap(win.objectForKey('kCGWindowNumber')));
      var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
      var path = ObjC.unwrap(app.executableURL.path);
      if (typeof path === 'string') rows.push({ id: id, executable: path });
    } catch (e) { /* cannot verify this window */ }
  }
}
JSON.stringify(rows);
`;

const readOwners = async (): Promise<TWindowOwner[]> => {
  const options = { timeout: 3500, windowsHide: true, maxBuffer: 1024 * 1024 };
  const { stdout } =
    process.platform === 'win32'
      ? await exec(
          path.join(
            process.env.SystemRoot ?? 'C:\\Windows',
            'System32',
            'WindowsPowerShell',
            'v1.0',
            'powershell.exe'
          ),
          ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_OWNERS],
          options
        )
      : await exec(
          '/usr/bin/osascript',
          ['-l', 'JavaScript', '-e', MAC_OWNERS],
          options
        );
  const parsed: unknown = JSON.parse(stdout);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (row): row is TWindowOwner =>
      typeof row?.id === 'string' && typeof row?.executable === 'string'
  );
};

// One instance per server view. A remote page cannot request arbitrary window IDs;
// only a locally confirmed League installation is eligible, until stop/navigation.
export const createLeagueCaptureFollow = (win: BrowserWindow) => {
  let generation = 0;
  let preparedUntil = 0;
  let lease:
    | {
        id: number;
        root: string;
        initial: string;
        last: string;
        lastRole: 'client' | 'game';
      }
    | undefined;
  let cache:
    | {
        signature: string;
        at: number;
        target: string | null;
        sourceIds: string[];
      }
    | undefined;
  let pending: Promise<TLeagueCaptureTarget | null> | undefined;

  const cancel = () => {
    generation++;
    preparedUntil = 0;
    lease = undefined;
    cache = undefined;
    pending = undefined;
  };

  const prepare = () => {
    cancel();
    if (process.platform !== 'win32' && process.platform !== 'darwin')
      return false;
    preparedUntil = Date.now() + PREPARE_MS;
    return true;
  };

  const begin = () => {
    const requested = preparedUntil > Date.now();
    cancel();
    return { requested, generation };
  };

  const confirm = async (
    source: DesktopCapturerSource,
    request: ReturnType<typeof begin>,
    signal?: AbortSignal
  ) => {
    if (
      signal?.aborted ||
      !request.requested ||
      request.generation !== generation ||
      !isLeagueWindowTitle(source.name)
    )
      return;
    try {
      const verified = matchLeagueWindows(
        [source],
        await readOwners(),
        process.platform
      )[0];
      if (
        signal?.aborted ||
        !verified ||
        request.generation !== generation ||
        win.isDestroyed()
      )
        return;
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'League of Legends screen share',
        message:
          'Automatically follow League of Legends into the game and back to the lobby?',
        detail:
          'Only verified League windows from this installation will be selected. Stop sharing to revoke this permission.',
        buttons: ['Follow League', 'Share selected window only'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        signal
      });
      if (
        signal?.aborted ||
        response !== 0 ||
        request.generation !== generation
      )
        return;
      // The user may spend time in the consent dialog. Verify the owner again
      // rather than granting a lease to an HWND that has since been reused.
      const confirmed = matchLeagueWindows(
        [source],
        await readOwners(),
        process.platform
      )[0];
      if (
        signal?.aborted ||
        !confirmed ||
        confirmed.root !== verified.root ||
        confirmed.role !== verified.role ||
        request.generation !== generation ||
        win.isDestroyed()
      )
        return;
      lease = {
        id: generation,
        root: verified.root,
        initial: source.id,
        last: source.id,
        lastRole: verified.role
      };
    } catch {
      // Identity discovery is optional: ordinary capture must still work.
    }
  };

  const resolveTarget = async (
    currentSourceId?: string
  ): Promise<TLeagueCaptureTarget | null> => {
    const active = lease;
    if (!active) return null;
    const snapshot = (
      sourceId: string | null,
      sourceIds: string[],
      verified: boolean
    ): TLeagueCaptureTarget => ({
      captureId: active.id,
      initialSourceId: active.initial,
      sourceId,
      sourceIds,
      verified
    });
    try {
      const sources = (
        await desktopCapturer.getSources({
          types: ['window'],
          thumbnailSize: { width: 0, height: 0 },
          fetchWindowIcons: false
        })
      ).filter((source) => isLeagueWindowTitle(source.name));
      if (lease !== active) return null;
      const signature = sources
        .map((source) => `${source.id}:${source.name}`)
        .sort()
        .join('|');
      // Re-query native owners when the window set changes or the cache expires.
      // No process spawning on every poll while the game is stable.
      if (
        !cache ||
        cache.signature !== signature ||
        Date.now() - cache.at >= IDENTITY_REFRESH_MS ||
        cache.target !== currentSourceId ||
        active.last !== currentSourceId
      ) {
        const owners = await readOwners();
        const windows = matchLeagueWindows(sources, owners, process.platform);
        if (lease !== active) return null;
        // A candidate is not the active source until replaceTrack succeeds.
        // Only accept the renderer's reported ID if it was previously offered
        // and still belongs to the locally approved installation.
        if (
          currentSourceId === active.last ||
          currentSourceId === cache?.target
        ) {
          const current = windows.find(
            (window) =>
              window.sourceId === currentSourceId && window.root === active.root
          );
          if (current) {
            active.last = current.sourceId;
            active.lastRole = current.role;
          }
        }
        // Windows reports the game process even between window recreation and
        // teardown. Do not bounce to the lobby just because its HWND vanished.
        // This is a process-lifecycle hint, not the Riot client gameflow API.
        const holdGame =
          process.platform === 'win32' &&
          active.lastRole === 'game' &&
          hasLeagueGameProcess(owners, active.root, process.platform);
        const target = pickLeagueWindow(
          windows,
          active.root,
          active.last,
          holdGame
        );
        cache = {
          signature,
          at: Date.now(),
          target,
          sourceIds: windows
            .filter((window) => window.root === active.root)
            .map((window) => window.sourceId)
        };
      }
      return snapshot(cache.target, cache.sourceIds, true);
    } catch {
      // Failed enumeration is not evidence that the source disappeared.
      return lease === active ? snapshot(null, [], false) : null;
    }
  };

  const getTarget = (currentSourceId?: string) => {
    if (!lease) return Promise.resolve(null);
    if (pending) return pending;
    const request = resolveTarget(currentSourceId);
    pending = request;
    void request.finally(() => {
      if (pending === request) pending = undefined;
    });
    return request;
  };

  return {
    prepare,
    begin,
    confirm,
    getTarget,
    cancel,
    isCurrent: (id: number) => id === generation
  };
};
