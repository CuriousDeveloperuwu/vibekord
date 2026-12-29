import { app, Notification, shell } from 'electron';
import { receivesReleaseCandidates } from '../../shared/desktop-settings';
import type { TUpdateState } from '../../shared/types';
import { showConfirmDialog } from '../dialogs/show-confirm-dialog';
import { i18n } from '../i18n';
import { createLogger } from '../logs/logger';
import { InstallDismissedError } from './arch-package';
import {
  checkDesktopRelease,
  desktopAssetUrl,
  desktopReleaseUrl,
  supportsDesktopRelease,
  type TDesktopRelease
} from './desktop-release';
import {
  cleanOldUpdates,
  createUpdateStage,
  discardUpdateStage,
  installVerifiedUpdate,
  isNativeArchInstall,
  supportsInAppInstall,
  type TStagedUpdate
} from './install-verified-update';
import { downloadVerifiedUpdate } from './verified-download';

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
const STALE_CHECK_MS = 10 * 60 * 1000;
const currentVersion = app.getVersion();
const canUpdate = () =>
  app.isPackaged && supportsDesktopRelease(currentVersion);
const logger = createLogger('updater');
const listeners = new Set<(state: TUpdateState) => void>();

let availableRelease: TDesktopRelease | null = null;
let staged: { release: TDesktopRelease; file: TStagedUpdate } | undefined;
let pendingCheck: AbortController | undefined;
let pendingDownload:
  { controller: AbortController; automatic: boolean } | undefined;
let pendingInstall: AbortController | undefined;
let promptedVersion: string | undefined;
let notifiedVersion: string | undefined;
let availableNotification: Notification | undefined;
let openUpdates: () => void = () => {};
let enabled = true;
let lastCheckAt = 0;
let started = false;
let includeCandidates = receivesReleaseCandidates(currentVersion, undefined);
let state: TUpdateState = {
  currentVersion,
  status: canUpdate() ? 'idle' : 'unsupported',
  latestVersion: null,
  percent: 0,
  manual: !supportsInAppInstall()
};

const setState = (patch: Partial<TUpdateState>) => {
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state);
};

const getUpdateState = () => state;
const onUpdateStateChange = (listener: (state: TUpdateState) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const removeStage = (file: TStagedUpdate) => {
  void discardUpdateStage(file).catch((error) =>
    logger.error('update cleanup failed', error)
  );
};

const clearSelection = () => {
  pendingCheck?.abort();
  pendingCheck = undefined;
  pendingDownload?.controller.abort();
  pendingDownload = undefined;
  availableRelease = null;
  if (staged) {
    removeStage(staged.file);
    staged = undefined;
  }
};

const notifyAvailable = (version: string) => {
  if (notifiedVersion === version || !Notification.isSupported()) return;
  notifiedVersion = version;
  const notification = new Notification({
    title: i18n.t('updateNotification.title'),
    body: i18n.t('updateNotification.body', { version })
  });
  notification.on('click', () => openUpdates());
  availableNotification = notification;
  availableNotification.show();
};

const installUpdate = async () => {
  const update = staged;
  if (
    pendingInstall ||
    !update ||
    update.release !== availableRelease ||
    state.status !== 'ready'
  )
    return;
  const controller = new AbortController();
  pendingInstall = controller;
  let committed = false;
  try {
    await installVerifiedUpdate(update.file, controller.signal);
    committed = true;
    staged = undefined;
    availableRelease = null;
    // The installer or atomic replacement owns the stage now. Do not remove
    // the running Windows installer or Linux rollback backup.
  } catch (error) {
    // the download stays ready for another try
    if (error instanceof InstallDismissedError) return;
    logger.error('update installation failed', error);
    if (staged === update) {
      staged = undefined;
      removeStage(update.file);
      if (availableRelease === update.release)
        setState({ status: 'available', manual: true, percent: 0 });
    }
  } finally {
    pendingInstall = undefined;
    if (!committed && controller.signal.aborted) checkForUpdates(true);
  }
};

const promptReady = async (update: NonNullable<typeof staged>) => {
  if (!enabled || promptedVersion === update.release.version) return;
  promptedVersion = update.release.version;
  try {
    const { isConfirmed } = await showConfirmDialog(undefined, {
      type: 'info',
      message: i18n.t('updateDialog.title'),
      detail: i18n.t('settings.updateStatus.ready.description', {
        version: update.release.version
      }),
      confirmLabel: i18n.t('updateDialog.restart'),
      cancelLabel: i18n.t('updateDialog.later'),
      focusConfirm: true
    });
    if (isConfirmed && enabled && staged === update) await installUpdate();
  } catch (error) {
    logger.error('update prompt failed', error);
  }
};

const downloadUpdate = async (automatic = false) => {
  const release = availableRelease;
  if (
    pendingDownload ||
    pendingInstall ||
    !release ||
    state.status !== 'available' ||
    release.version !== state.latestVersion
  )
    return;
  if (state.manual || !release.asset) {
    if (!automatic) {
      await shell
        .openExternal(desktopReleaseUrl(release.version, release.tag))
        .catch((error) => logger.error('failed to open release page', error));
    }
    return;
  }
  const task = { controller: new AbortController(), automatic };
  pendingDownload = task;
  const { signal } = task.controller;
  setState({ status: 'downloading', percent: 0 });
  let file: TStagedUpdate | undefined;
  let adopted = false;
  try {
    const url = desktopAssetUrl(
      release,
      process.platform,
      process.arch,
      isNativeArchInstall()
    );
    file = await createUpdateStage(release.asset);
    signal.throwIfAborted();
    await downloadVerifiedUpdate(
      url,
      file.path,
      file.asset,
      signal,
      (percent) => {
        if (pendingDownload === task) setState({ percent });
      }
    );
    if (
      pendingDownload !== task ||
      signal.aborted ||
      availableRelease !== release
    )
      return;
    staged = { release, file };
    adopted = true;
    setState({ status: 'ready', percent: 100 });
    if (automatic) void promptReady(staged);
  } catch (error) {
    if (pendingDownload !== task || signal.aborted) return;
    logger.error('verified update download failed', error);
    // A verified update is never executed after a failed download. The user
    // can retry from settings or download the release manually.
    setState({ status: 'error', percent: 0 });
  } finally {
    if (file && !adopted) removeStage(file);
    if (pendingDownload === task) pendingDownload = undefined;
  }
};

const checkForUpdates = (channelChanged = false) => {
  if (
    !canUpdate() ||
    pendingInstall ||
    (!channelChanged &&
      ['checking', 'downloading', 'ready'].includes(state.status))
  )
    return;
  clearSelection();
  lastCheckAt = Date.now();
  const controller = new AbortController();
  pendingCheck = controller;
  setState({
    status: 'checking',
    latestVersion: null,
    percent: 0,
    manual: !supportsInAppInstall()
  });
  void checkDesktopRelease(
    currentVersion,
    includeCandidates,
    controller.signal,
    isNativeArchInstall()
  )
    .then((release) => {
      if (pendingCheck !== controller || controller.signal.aborted) return;
      pendingCheck = undefined;
      availableRelease = release;
      if (!release) {
        setState({ status: 'up-to-date' });
        return;
      }
      const manual = !supportsInAppInstall() || !release.asset;
      setState({ status: 'available', latestVersion: release.version, manual });
      if (enabled && !manual) void downloadUpdate(true);
      else notifyAvailable(release.version);
    })
    .catch((error) => {
      if (pendingCheck !== controller || controller.signal.aborted) return;
      pendingCheck = undefined;
      logger.error('update check failed', error);
      setState({ status: 'error' });
    });
};

const checkForUpdatesIfStale = () => {
  if (Date.now() - lastCheckAt >= STALE_CHECK_MS) checkForUpdates();
};

const startAutoUpdater = ({ onOpenUpdates }: { onOpenUpdates: () => void }) => {
  if (!canUpdate() || started) return;
  started = true;
  openUpdates = onOpenUpdates;
  void cleanOldUpdates().catch((error) =>
    logger.error('old update cleanup failed', error)
  );
  checkForUpdates();
  setInterval(checkForUpdates, CHECK_INTERVAL_MS);
};

const setReceiveReleaseCandidates = (preference: boolean | undefined) => {
  const next = receivesReleaseCandidates(currentVersion, preference);
  if (next === includeCandidates) return;
  includeCandidates = next;
  if (pendingInstall) {
    // Cancel only before the irreversible install boundary. Never remove an
    // installer that is being executed or a backup used for rollback.
    pendingInstall.abort();
    return;
  }
  if (started) checkForUpdates(true);
};

const setAutoUpdateEnabled = (value: boolean) => {
  const wasEnabled = enabled;
  enabled = value;
  if (!value && pendingDownload?.automatic) {
    pendingDownload.controller.abort();
    pendingDownload = undefined;
    if (availableRelease) setState({ status: 'available', percent: 0 });
  }
  if (value && !wasEnabled && started) {
    if (staged) void promptReady(staged);
    else if (state.status === 'available' && !state.manual)
      void downloadUpdate(true);
    else checkForUpdates();
  }
};

export {
  checkForUpdates,
  checkForUpdatesIfStale,
  downloadUpdate,
  getUpdateState,
  installUpdate,
  onUpdateStateChange,
  setAutoUpdateEnabled,
  setReceiveReleaseCandidates,
  startAutoUpdater
};
