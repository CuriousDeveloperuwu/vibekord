import {
  DESKTOP_BRIDGE_VERSION,
  LEGACY_DESKTOP_BRIDGE_VERSION,
  MEDIA_DESKTOP_BRIDGE_VERSION,
  PREVIEW_DESKTOP_BRIDGE_VERSION,
  QUICK_DESKTOP_BRIDGE_VERSION,
  SETTINGS_DESKTOP_BRIDGE_VERSION,
  SOURCE_LOSS_DESKTOP_BRIDGE_VERSION
} from '@sharkord/shared';

const connectDesktop = () => {
  const entry = window.sharkordDesktop;

  if (!entry) {
    return undefined;
  }

  const version =
    entry.version === LEGACY_DESKTOP_BRIDGE_VERSION ||
    entry.version === MEDIA_DESKTOP_BRIDGE_VERSION ||
    entry.version === PREVIEW_DESKTOP_BRIDGE_VERSION ||
    entry.version === QUICK_DESKTOP_BRIDGE_VERSION ||
    entry.version === SETTINGS_DESKTOP_BRIDGE_VERSION ||
    entry.version === SOURCE_LOSS_DESKTOP_BRIDGE_VERSION
      ? entry.version
      : DESKTOP_BRIDGE_VERSION;
  return entry.connect(version);
};

// keep this at the module level
const desktopApi = connectDesktop();

const getDesktopApi = () => desktopApi;

export { getDesktopApi };
