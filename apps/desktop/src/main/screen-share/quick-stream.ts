import type { TQuickStreamProfile, TQuickStreamTarget } from '@sharkord/shared';
import {
  app,
  desktopCapturer,
  dialog,
  type BrowserWindow,
  type DesktopCapturerSource
} from 'electron';
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createQuickNativeStart } from './quick-native-start';
import {
  canClaimQuickPicker,
  createQuickPressGate,
  gameProfileKey,
  isSteamGame,
  isWindowSource,
  parseQuickStreamProfile,
  readProfileMap,
  sameGameWindow,
  shouldUseQuickPortal,
  type TGameWindowIdentity,
  type TQuickPickerGrant
} from './quick-stream-model';
import {
  readFocusedGameWindow,
  readGameWindow,
  supportsQuickStream
} from './quick-stream-platform';

const profileFile = () =>
  path.join(app.getPath('userData'), 'quick-stream-profiles-v1.json');
const loadProfiles = () => {
  try {
    const file = profileFile();
    if (statSync(file).size > 65536)
      return new Map<string, TQuickStreamProfile>();
    return readProfileMap(readFileSync(file, 'utf8'));
  } catch {
    return new Map<string, TQuickStreamProfile>();
  }
};
const saveProfile = (key: string, value: TQuickStreamProfile | undefined) => {
  const profiles = loadProfiles();
  profiles.delete(key);
  if (value) profiles.set(key, value);
  while (profiles.size > 100) profiles.delete(profiles.keys().next().value!);
  const file = profileFile();
  const temporary = `${file}.tmp`;
  writeFileSync(
    temporary,
    JSON.stringify(Object.fromEntries(profiles), null, 2),
    { mode: 0o600 }
  );
  renameSync(temporary, file);
};

const windows = async (thumbnails = false) =>
  (
    await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize: thumbnails
        ? { width: 320, height: 180 }
        : { width: 0, height: 0 },
      fetchWindowIcons: false
    })
  ).filter(({ id }) => isWindowSource(id));

export const createQuickStream = (
  win: BrowserWindow,
  pickSource: (sources: DesktopCapturerSource[]) => Promise<string | null>,
  allowed: () => boolean,
  ensureMedia: () => Promise<boolean>,
  followLeague: (source: DesktopCapturerSource) => Promise<boolean>
) => {
  const quietPress = createQuickPressGate();
  let armedUntil = 0;
  let generation = 0;
  let preparing = false;
  let lease:
    | {
        ticket: string;
        identity: TGameWindowIdentity;
        until: number;
        claimed: boolean;
        mode: 'window';
      }
    | TQuickPickerGrant
    | undefined;
  let displayGrant: { epoch: number; until: number } | undefined;
  let displayInFlight = false;
  const nativeStart = createQuickNativeStart();
  const cancel = () => {
    generation++;
    armedUntil = 0;
    lease = undefined;
    displayGrant = undefined;
    displayInFlight = false;
    nativeStart.cancel();
  };
  const issuePicker = (profile: TQuickStreamProfile): TQuickStreamTarget => {
    const ticket = randomUUID();
    lease = { mode: 'picker', ticket, until: Date.now() + 120000 };
    win.show();
    win.focus();
    return { mode: 'picker', profile, ticket };
  };
  const claimPicker = (ticket: unknown, display = false) => {
    if (
      !canClaimQuickPicker(
        lease?.mode === 'picker' ? lease : undefined,
        ticket,
        Date.now(),
        allowed()
      )
    )
      return false;
    lease = undefined;
    if (display)
      displayGrant = { epoch: generation, until: Date.now() + 15000 };
    return true;
  };
  const beginDisplay = () => {
    if (displayInFlight) return () => false;
    const grant = displayGrant;
    displayGrant = undefined;
    if (!grant) return undefined;
    displayInFlight = true;
    const timely = Date.now() <= grant.until;
    return () => timely && generation === grant.epoch && allowed();
  };
  const arm = () => {
    const quiet = quietPress(Date.now());
    if (
      !quiet ||
      preparing ||
      displayInFlight ||
      nativeStart.busy() ||
      !allowed()
    )
      return false;
    if (displayGrant && displayGrant.until >= Date.now()) return false;
    displayGrant = undefined;
    if (lease && lease.until >= Date.now()) return false;
    lease = undefined;
    armedUntil = Date.now() + 5000;
    return true;
  };
  const prepare = async (
    raw: unknown,
    allowPicker: unknown
  ): Promise<TQuickStreamTarget | null> => {
    const defaults = parseQuickStreamProfile(raw);
    if (
      !defaults ||
      !allowed() ||
      preparing ||
      !armedUntil ||
      armedUntil < Date.now()
    )
      return null;
    armedUntil = 0;
    preparing = true;
    const epoch = ++generation;
    const current = () =>
      generation === epoch && allowed() && !win.isDestroyed();
    try {
      if (
        shouldUseQuickPortal(
          process.platform,
          process.env.XDG_SESSION_TYPE,
          allowPicker
        )
      ) {
        const { response } = await dialog.showMessageBox(win, {
          type: 'question',
          title: 'Quick Stream',
          message: 'Choose a game to share',
          detail:
            'Wayland requires you to select the source in the capture portal. Choose audio separately; no saved audio permission is reused.',
          buttons: ['Choose source and audio', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          noLink: true
        });
        return response === 0 && current() ? issuePicker(defaults) : null;
      }
      if (!supportsQuickStream()) {
        await dialog.showMessageBox(win, {
          type: 'info',
          message: 'Quick Stream requires Windows or an X11 session.',
          detail:
            'Use the normal screen-share picker on Wayland or other platforms.'
        });
        return null;
      }
      let identity = await readFocusedGameWindow();
      if (!current()) return null;
      const profiles = loadProfiles();
      const focusedKey = identity && gameProfileKey(identity, process.platform);
      let source: DesktopCapturerSource | undefined;
      if (
        identity &&
        (isSteamGame(identity) || (focusedKey && profiles.has(focusedKey)))
      ) {
        source = (await windows()).find(({ id }) => id === identity?.sourceId);
      }
      if (!current()) return null;
      if (!source) {
        // Focus is unknown/unregistered: never choose a window by title or
        // auto-select the sole available window. The trusted shell must pick it.
        const candidates = await windows(true);
        if (!current() || !candidates.length) return null;
        win.show();
        win.focus();
        const chosen = await pickSource(candidates);
        source = candidates.find(({ id }) => id === chosen);
        if (!source || !current()) return null;
        identity = await readGameWindow(source.id);
      }
      if (
        !identity ||
        !current() ||
        !sameGameWindow(identity, await readGameWindow(source.id))
      )
        return null;
      if (!current()) return null;
      const key = gameProfileKey(identity, process.platform);
      const saved = key ? profiles.get(key) : undefined;
      const buttons = ['Share with current settings'];
      const actions = ['current'];
      if (saved) {
        buttons.push('Share with saved profile');
        actions.push('saved');
      }
      if (key) {
        buttons.push('Save current settings and share');
        actions.push('save');
      }
      if (saved) {
        buttons.push('Forget profile and share');
        actions.push('forget');
      }
      buttons.push('Cancel');
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        title: 'Quick Stream',
        message: `Share ${source.name.slice(0, 150)}?`,
        detail:
          'Direct capture shares only this window. Saved profiles stay on this computer.',
        buttons,
        defaultId: saved ? 1 : 0,
        cancelId: buttons.length - 1,
        noLink: true
      });
      const action = actions[response];
      if (
        !action ||
        !current() ||
        !sameGameWindow(identity, await readGameWindow(source.id))
      )
        return null;
      const profile = action === 'saved' && saved ? saved : defaults;
      let picker = false;
      if (allowPicker === true) {
        const { response: choice } = await dialog.showMessageBox(win, {
          type: 'question',
          title: 'Quick Stream',
          message: 'Choose capture mode',
          detail:
            'Direct capture shares this window without audio. Capture options let you explicitly select a source again and approve audio.',
          buttons: [
            'Direct window (video only)',
            'Choose source and audio',
            'Cancel'
          ],
          defaultId: 0,
          cancelId: 2,
          noLink: true
        });
        if (choice !== 0 && choice !== 1) return null;
        picker = choice === 1;
      }
      if (
        !current() ||
        !sameGameWindow(identity, await readGameWindow(source.id)) ||
        !current()
      )
        return null;
      let follow = false;
      if (!picker) {
        if (!(await ensureMedia()) || !current()) return null;
        follow = await followLeague(source);
        if (
          !current() ||
          !sameGameWindow(identity, await readGameWindow(source.id)) ||
          !current()
        )
          return null;
      }
      if (key && (action === 'save' || action === 'forget')) {
        try {
          saveProfile(key, action === 'save' ? defaults : undefined);
        } catch {
          await dialog.showMessageBox(win, {
            type: 'warning',
            message: 'Could not save the game profile.'
          });
          return null;
        }
      }
      if (picker) return issuePicker(profile);
      const ticket = randomUUID();
      lease = {
        mode: 'window',
        ticket,
        identity,
        until: Date.now() + 15000,
        claimed: false
      };
      return { sourceId: source.id, profile, ticket, followLeague: follow };
    } catch {
      return null;
    } finally {
      preparing = false;
    }
  };
  const verify = async (ticket: unknown, phase: unknown) => {
    const active = lease;
    if (
      !active ||
      typeof ticket !== 'string' ||
      ticket !== active.ticket ||
      !allowed() ||
      active.until < Date.now()
    )
      return false;
    if (active.mode === 'picker')
      return phase === 'before' && claimPicker(ticket, true);
    if (phase === 'before' && !active.claimed) active.claimed = true;
    else if (phase === 'after' && active.claimed) lease = undefined;
    else return false;
    const epoch = generation;
    const valid = sameGameWindow(
      active.identity,
      await readGameWindow(active.identity.sourceId)
    );
    return (
      valid &&
      epoch === generation &&
      allowed() &&
      active.until >= Date.now() &&
      (phase === 'after' ? lease === undefined : lease === active)
    );
  };
  const claimNative = (ticket: unknown) => {
    if (nativeStart.busy() || !claimPicker(ticket)) return undefined;
    return nativeStart.begin();
  };
  return { arm, prepare, verify, claimNative, beginDisplay, cancel };
};
