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
import { createLogger } from '../logs/logger';
import {
  hasLeagueGameProcess,
  isLeagueWindowTitle,
  matchLeagueWindows,
  matchNativeLeagueWindows,
  pickLeagueWindow,
  type TWindowOwner
} from './league-window';

const exec = promisify(execFile);
const logger = createLogger('league-capture');
const PREPARE_MS = 30_000;
const IDENTITY_REFRESH_MS = 8_000;

// Fixed scripts, no renderer-controlled arguments or shell interpolation.
const WINDOWS_OWNERS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class VibekordLeagueWindows {
  private delegate bool Visitor(IntPtr hwnd, IntPtr context);
  [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] private static extern bool EnumWindows(Visitor visitor, IntPtr context);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr hwnd, uint command);
  [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  public static long[] List(uint target) {
    var windows = new List<long>();
    EnumWindows((hwnd, context) => {
      uint pid;
      GetWindowThreadProcessId(hwnd, out pid);
      Rect rect;
      if (pid == target && IsWindowVisible(hwnd) && GetWindow(hwnd, 4) == IntPtr.Zero
          && GetWindowRect(hwnd, out rect) && rect.Right - rect.Left >= 320 && rect.Bottom - rect.Top >= 180)
        windows.Add(hwnd.ToInt64());
      return true;
    }, IntPtr.Zero);
    return windows.ToArray();
  }
}
'@
$rows = @(Get-Process -Name 'LeagueClientUx','League of Legends' -ErrorAction SilentlyContinue | ForEach-Object {
  $process = $_
  if ($process.Path) {
    $handles = @([VibekordLeagueWindows]::List([uint32]$process.Id))
    if (!$handles.Count) { $handles = @(0) }
    foreach ($handle in $handles) {
      @{ id = $handle.ToString(); executable = $process.Path }
    }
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
  const options = {
    timeout: process.platform === 'win32' ? 6000 : 3500,
    windowsHide: true,
    maxBuffer: 1024 * 1024
  };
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
      (process.platform !== 'win32' && !isLeagueWindowTitle(source.name))
    )
      return;
    try {
      const verified = matchLeagueWindows(
        [source],
        await readOwners(),
        process.platform
      )[0];
      if (!verified)
        logger.info('Selected window has no verified League owner');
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
      logger.info('League follow consent answered', {
        accepted: response === 0 && !signal?.aborted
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
      logger.warn('League owner lookup or approval failed');
    }
  };

  const resolveTarget = async (
    currentSourceId?: string,
    nativeWindows = false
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
      const sources = nativeWindows
        ? []
        : (
            await desktopCapturer.getSources({
              types: ['window'],
              thumbnailSize: { width: 0, height: 0 },
              fetchWindowIcons: false
            })
          ).filter(
            (source) =>
              process.platform === 'win32' || isLeagueWindowTitle(source.name)
          );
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
        Date.now() - cache.at >= (nativeWindows ? 3000 : IDENTITY_REFRESH_MS) ||
        (nativeWindows
          ? currentSourceId === cache.target && active.last !== currentSourceId
          : cache.target !== currentSourceId || active.last !== currentSourceId)
      ) {
        const owners = await readOwners();
        const windows = nativeWindows
          ? matchNativeLeagueWindows(owners)
          : matchLeagueWindows(sources, owners, process.platform);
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
        if (nativeWindows && cache?.target !== target) {
          logger.info('Verified native League target changed', {
            role:
              windows.find(({ sourceId }) => sourceId === target)?.role ??
              'none',
            candidates: windows.filter(({ root }) => root === active.root)
              .length
          });
        }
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

  const getTarget = (currentSourceId?: string, nativeWindows = false) => {
    if (!lease) return Promise.resolve(null);
    if (pending) return pending;
    const request = resolveTarget(currentSourceId, nativeWindows);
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
