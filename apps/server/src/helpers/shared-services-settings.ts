import {
  getErrorMessage,
  zSharedServicesSettings,
  type TSharedServicesSettings
} from '@sharkord/shared';
import { setPluginStorageValue } from '../db/mutations/plugin-storage';
import { getPluginStorageValue } from '../db/queries/plugin-storage';
import { logger } from '../logger';

// not a valid plugin id, so no plugin can reach this row through its own storage
const OWNER = '@vibekord';
const KEY = 'shared-services';

const DEFAULT_SETTINGS: TSharedServicesSettings = {
  enabled: false,
  maxMbitPerUser: 50
};

let settings = DEFAULT_SETTINGS;

const loadSharedServicesSettings = async () => {
  try {
    const stored = await getPluginStorageValue(OWNER, KEY);

    settings = zSharedServicesSettings.parse(stored ?? DEFAULT_SETTINGS);
  } catch (error) {
    logger.error(
      'Failed to load the shared services settings: %s',
      getErrorMessage(error)
    );

    settings = DEFAULT_SETTINGS;
  }
};

const getSharedServicesSettings = () => settings;

const setSharedServicesSettings = async (next: TSharedServicesSettings) => {
  await setPluginStorageValue(OWNER, KEY, next);

  settings = next;
};

export {
  getSharedServicesSettings,
  loadSharedServicesSettings,
  setSharedServicesSettings
};
