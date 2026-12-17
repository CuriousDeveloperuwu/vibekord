import { app, Notification, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { receivesReleaseCandidates } from '../../shared/desktop-settings';
import type { TUpdateState } from '../../shared/types';
import { showConfirmDialog } from '../dialogs/show-confirm-dialog';
import { i18n } from '../i18n';
import { createLogger } from '../logs/logger';
import {
  checkDesktopRelease,
  desktopReleaseUrl,
  supportsDesktopRelease,
  type TDesktopRelease
} from './desktop-release';

const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours in milliseconds
const STALE_CHECK_MS = 10 * 60 * 1000;
const BUSY_STATUSES = new Set<TUpdateState['status']>([
  'checking',
  'downloading',
  'ready'
]);

const currentVersion = app.getVersion();
const canUpdate = () =>
  app.isPackaged && supportsDesktopRelease(currentVersion);

// in-app installation requires a verified and signed update pipeline
const updatesManually: boolean = true;

const logger = createLogger('updater');

const listeners = new Set<(state: TUpdateState) => void>();

let promptedVersion: string | undefined;
let availableRelease: TDesktopRelease | null = null;
let notifiedVersion: string | undefined;
// kept so it is not garbage collected before it is clicked
let availableNotification: Notification | undefined;
let openUpdates: () => void = () => {};
let enabled = true;
let lastCheckAt = 0;
let started = false;
let includeCandidates = receivesReleaseCandidates(currentVersion, undefined);
let pendingCheck: AbortController | undefined;
let state: TUpdateState = {
  currentVersion,
  status: canUpdate() ? 'idle' : 'unsupported',
  latestVersion: null,
  percent: 0,
  manual: updatesManually
};

const setState = (patch: Partial<TUpdateState>) => {
  state = { ...state, ...patch };

  for (const listener of listeners) {
    listener(state);
  }
};

const getUpdateState = () => state;

const onUpdateStateChange = (listener: (state: TUpdateState) => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

const checkForUpdates = (channelChanged = false) => {
  if (!canUpdate() || (!channelChanged && BUSY_STATUSES.has(state.status))) {
    return;
  }

  lastCheckAt = Date.now();

  if (updatesManually) {
    pendingCheck?.abort();
    const check = new AbortController();
    pendingCheck = check;
    availableRelease = null;
    setState({ status: 'checking', latestVersion: null });
    checkDesktopRelease(currentVersion, includeCandidates, check.signal)
      .then((release) => {
        if (check.signal.aborted) return;
        availableRelease = release;
        if (release === null) {
          setState({ status: 'up-to-date' });
          return;
        }

        setState({ status: 'available', latestVersion: release.version });
        notifyAvailable(release.version);
      })
      .catch((error) => {
        if (check.signal.aborted) return;
        logger.error('update check failed', error);
        setState({ status: 'error' });
      });

    return;
  }

  autoUpdater.checkForUpdates().catch((error) => {
    logger.error('update check failed', error);

    setState({ status: 'error' });
  });
};

const checkForUpdatesIfStale = () => {
  if (Date.now() - lastCheckAt < STALE_CHECK_MS) {
    return;
  }

  checkForUpdates();
};

const downloadUpdate = () => {
  if (state.status !== 'available' || state.latestVersion === null) {
    return;
  }

  if (updatesManually) {
    if (!availableRelease || availableRelease.version !== state.latestVersion)
      return;
    shell
      .openExternal(
        desktopReleaseUrl(availableRelease.version, availableRelease.tag)
      )
      .catch((error) => {
        logger.error('failed to open the release page', error);
      });

    return;
  }

  autoUpdater.downloadUpdate().catch((error) => {
    logger.error('update download failed', error);
    setState({ status: 'error' });
  });
};

const installUpdate = () => {
  if (updatesManually || state.status !== 'ready') {
    return;
  }

  autoUpdater.quitAndInstall();
};

type TUpdatePrompt = {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
};

const promptUpdate = async (
  version: string,
  { title, message, confirmLabel, onConfirm }: TUpdatePrompt
) => {
  // a check can report the same version again, ask only once
  if (!enabled || promptedVersion === version) {
    return;
  }

  promptedVersion = version;

  // no parent window, it may be hidden in the tray and the prompt would not show
  const { isConfirmed } = await showConfirmDialog(undefined, {
    type: 'info',
    message: title,
    detail: message,
    confirmLabel,
    cancelLabel: i18n.t('updateDialog.later'),
    focusConfirm: true
  });

  if (isConfirmed) {
    onConfirm();
  }
};

const notifyAvailable = (version: string) => {
  if (
    (!updatesManually && enabled) ||
    notifiedVersion === version ||
    !Notification.isSupported()
  ) {
    return;
  }

  notifiedVersion = version;

  const notification = new Notification({
    title: i18n.t('updateNotification.title'),
    body: i18n.t('updateNotification.body', { version })
  });

  notification.on('click', () => {
    openUpdates();
  });

  availableNotification = notification;
  availableNotification.show();
};

type TStartAutoUpdaterOptions = {
  onOpenUpdates: () => void;
};

const startAutoUpdater = ({ onOpenUpdates }: TStartAutoUpdaterOptions) => {
  if (!canUpdate()) {
    return;
  }

  started = true;
  openUpdates = onOpenUpdates;
  if (updatesManually) {
    checkForUpdates();
    setInterval(() => checkForUpdates(), CHECK_INTERVAL_MS);
    return;
  }

  autoUpdater.logger = logger;

  autoUpdater.on('checking-for-update', () => {
    setState({ status: 'checking' });
  });

  autoUpdater.on('update-not-available', () => {
    setState({ status: 'up-to-date', latestVersion: null });
  });

  autoUpdater.on('update-available', ({ version }) => {
    setState({ status: 'available', latestVersion: version, percent: 0 });
    notifyAvailable(version);
  });

  autoUpdater.on('download-progress', ({ percent }) => {
    setState({ status: 'downloading', percent: Math.round(percent) });
  });

  autoUpdater.on('update-downloaded', ({ version }) => {
    setState({ status: 'ready', latestVersion: version, percent: 100 });
    promptUpdate(version, {
      title: i18n.t('updateDialog.title'),
      message: i18n.t('updateDialog.message', { version }),
      confirmLabel: i18n.t('updateDialog.restart'),
      onConfirm: installUpdate
    }).catch((error) => {
      logger.error('failed to show the update prompt', error);
    });
  });

  autoUpdater.on('error', (error) => {
    logger.error('updater error', error);

    setState({ status: 'error' });
  });

  checkForUpdates();

  setInterval(() => checkForUpdates(), CHECK_INTERVAL_MS);
};

const setReceiveReleaseCandidates = (preference: boolean | undefined) => {
  const next = receivesReleaseCandidates(currentVersion, preference);

  if (next === includeCandidates) return;

  includeCandidates = next;
  if (started && updatesManually) {
    checkForUpdates(true);
  }
};

const setAutoUpdateEnabled = (value: boolean) => {
  const wasEnabled = enabled;

  enabled = value;
  // turned off, a check only reports what is out and the user downloads it from the settings
  autoUpdater.autoDownload = value && !updatesManually;
  // an update downloaded before turning it off must not install on quit either
  autoUpdater.autoInstallOnAppQuit = value && !updatesManually;

  // a check with downloads on also fetches an update found while they were off
  if (value && !wasEnabled) {
    checkForUpdates();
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
