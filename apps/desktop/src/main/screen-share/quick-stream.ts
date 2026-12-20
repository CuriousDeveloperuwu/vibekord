import type { TQuickStreamProfile, TQuickStreamTarget } from '@sharkord/shared';
import {
  app,
  desktopCapturer,
  dialog,
  type BrowserWindow,
  type DesktopCapturerSource
} from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createQuickNativeStart } from './quick-native-start';
import {
  canClaimQuickPicker,
  createQuickPressGate,
  findFocusedSource,
  isWindowSource,
  parseQuickStreamProfile,
  quickShortcutFingerprint,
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

// The server page can register shortcuts, but may not grant itself silent
// desktop sharing. Approve the exact shortcut set locally, once per origin.
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const approvalFile = (origin: string) =>
  path.join(
    app.getPath('userData'),
    `quick-stream-shortcut-${digest(origin)}.txt`
  );
const hasApproval = (origin: string, fingerprint: string) => {
  try {
    const file = approvalFile(origin);
    return (
      statSync(file).size === 64 && readFileSync(file, 'utf8') === fingerprint
    );
  } catch {
    return false;
  }
};
const saveApproval = (origin: string, fingerprint: string) => {
  const file = approvalFile(origin);
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, fingerprint, { mode: 0o600 });
  renameSync(temporary, file);
};

const windows = async () => {
  const sources = await desktopCapturer.getSources({
    types: ['window'],
    thumbnailSize: { width: 0, height: 0 },
    fetchWindowIcons: false
  });
  return sources.filter(({ id }) => isWindowSource(id));
};

export const createQuickStream = (
  win: BrowserWindow,
  origin: string,
  allowed: () => boolean,
  ensureMedia: () => Promise<boolean>,
  followLeague: (source: DesktopCapturerSource) => Promise<boolean>,
  applicationAudio: () => boolean,
  authorizeApplicationAudio: (identity: TGameWindowIdentity) => void,
  revokeApplicationAudio: () => void
) => {
  const quietPress = createQuickPressGate();
  let armedUntil = 0;
  let armedFocus: ReturnType<typeof readFocusedGameWindow> | undefined;
  let approvalPending = false;
  let generation = 0;
  let preparing = false;
  let lease:
    | {
        ticket: string;
        identity: TGameWindowIdentity;
        until: number;
        claimed: boolean;
        mode: 'window';
        applicationAudio: boolean;
      }
    | TQuickPickerGrant
    | undefined;
  let displayGrant: { epoch: number; until: number } | undefined;
  let displayInFlight = false;
  const nativeStart = createQuickNativeStart();
  const cancel = () => {
    generation++;
    armedUntil = 0;
    armedFocus = undefined;
    lease = undefined;
    displayGrant = undefined;
    displayInFlight = false;
    nativeStart.cancel();
    revokeApplicationAudio();
  };
  const issuePicker = (profile: TQuickStreamProfile): TQuickStreamTarget => {
    const ticket = randomUUID();
    lease = { mode: 'picker', ticket, until: Date.now() + 120000 };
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
  const arm = (combos: readonly string[], bindingCurrent: () => boolean) => {
    const quiet = quietPress(Date.now());
    if (
      !quiet ||
      preparing ||
      approvalPending ||
      !combos.length ||
      !bindingCurrent() ||
      displayInFlight ||
      nativeStart.busy() ||
      !allowed()
    )
      return false;
    if (displayGrant && displayGrant.until >= Date.now()) return false;
    displayGrant = undefined;
    if (lease && lease.until >= Date.now()) return false;
    lease = undefined;
    const fingerprint = quickShortcutFingerprint(combos);
    if (!hasApproval(origin, fingerprint)) {
      approvalPending = true;
      const epoch = generation;
      dialog
        .showMessageBox(win, {
          type: 'question',
          title: 'Quick Stream',
          message: 'Allow Quick Stream for this server?',
          detail: `${origin}\n\n${combos.join(', ')}\n\nThis shortcut shares your focused window using your saved streaming settings and audio preference. Press it again after allowing to start sharing.`,
          buttons: ['Allow shortcut', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          noLink: true
        })
        .then(({ response }) => {
          if (
            response === 0 &&
            generation === epoch &&
            allowed() &&
            bindingCurrent()
          )
            saveApproval(origin, fingerprint);
        })
        .catch(() => undefined)
        .finally(() => {
          approvalPending = false;
        });
      return false;
    }
    // Begin the OS lookup before notifying the page. Never focus the shell or
    // use a different window when the original cannot be verified.
    armedFocus = supportsQuickStream() ? readFocusedGameWindow() : undefined;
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
    const focused = armedFocus;
    armedUntil = 0;
    armedFocus = undefined;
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
        return current() ? issuePicker(defaults) : null;
      }
      if (!focused || !supportsQuickStream()) return null;
      const identity = await focused;
      if (!identity || !current()) return null;
      const metrics = app.getAppMetrics();
      const ownPids = [process.pid, ...metrics.map(({ pid }) => pid)];
      if (ownPids.includes(identity.pid)) return null;
      const candidates = await windows();
      const source = findFocusedSource(identity, candidates, ownPids);
      if (!source || !current()) return null;
      if (
        !sameGameWindow(identity, await readFocusedGameWindow()) ||
        !current()
      )
        return null;
      if (!(await ensureMedia()) || !current()) return null;
      const follow = await followLeague(source);
      if (
        !current() ||
        !sameGameWindow(identity, await readGameWindow(source.id)) ||
        !current()
      )
        return null;
      const shareApplicationAudio = applicationAudio();
      const ticket = randomUUID();
      lease = {
        mode: 'window',
        ticket,
        identity,
        until: Date.now() + 15000,
        claimed: false,
        applicationAudio: shareApplicationAudio
      };
      return {
        sourceId: source.id,
        profile: defaults,
        ticket,
        followLeague: follow,
        applicationAudio: shareApplicationAudio,
        nativeCapture: process.platform === 'win32'
      };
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
    const verified =
      valid &&
      epoch === generation &&
      allowed() &&
      active.until >= Date.now() &&
      (phase === 'after' ? lease === undefined : lease === active);
    if (verified && phase === 'after' && active.applicationAudio) {
      try {
        authorizeApplicationAudio(active.identity);
      } catch {
        // Missing application audio does not invalidate a verified video source.
      }
    }
    return verified;
  };
  const claimNative = (ticket: unknown) => {
    if (nativeStart.busy()) return undefined;
    const active = lease;
    if (
      !active ||
      active.ticket !== ticket ||
      active.until < Date.now() ||
      !allowed()
    )
      return undefined;
    const identity = active.mode === 'window' ? active.identity : undefined;
    if (active.mode === 'window') {
      if (active.claimed || process.platform !== 'win32') return undefined;
      lease = undefined;
    } else if (!claimPicker(ticket)) return undefined;
    const attempt = nativeStart.begin();
    if (!attempt) return undefined;
    const epoch = generation;
    const current = () =>
      generation === epoch && !attempt.signal.aborted && allowed();
    return {
      ...attempt,
      identity,
      verifyWindow: async () => {
        if (!identity || !current() || active.until < Date.now()) return false;
        const actual = await readGameWindow(identity.sourceId);
        return (
          sameGameWindow(identity, actual) &&
          current() &&
          active.until >= Date.now()
        );
      }
    };
  };
  return { arm, prepare, verify, claimNative, beginDisplay, cancel };
};
