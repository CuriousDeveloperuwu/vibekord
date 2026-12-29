import {
  getErrorMessage,
  zSharedServicesSettings,
  zSteamGridDbKey,
  type TSharedServicesSettings
} from '@sharkord/shared';
import z from 'zod';
import { setPluginStorageValue } from '../db/mutations/plugin-storage';
import { getPluginStorageValue } from '../db/queries/plugin-storage';
import { logger } from '../logger';

// not a valid plugin id, so no plugin can reach this row through its own storage
const OWNER = '@vibekord';
const KEY = 'shared-services';
const STEAM_GRID_DB_KEY = 'steam-grid-db-key';

const DEFAULT_SETTINGS: TSharedServicesSettings = {
  enabled: false,
  maxMbitPerUser: 50,
  // both people have to allow it as well
  allowDirect: true,
  stunServer: ''
};

let settings = DEFAULT_SETTINGS;
let steamGridDbKey = '';

const loadSharedServicesSettings = async () => {
  try {
    const [stored, storedKey] = await Promise.all([
      getPluginStorageValue(OWNER, KEY),
      getPluginStorageValue(OWNER, STEAM_GRID_DB_KEY)
    ]);

    steamGridDbKey = zSteamGridDbKey.catch('').parse(storedKey);
    settings = zSharedServicesSettings.parse({
      ...DEFAULT_SETTINGS,
      ...z.record(z.string(), z.unknown()).catch({}).parse(stored)
    });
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

const getSteamGridDbKey = () => steamGridDbKey;

const setSteamGridDbKey = async (next: string) => {
  await setPluginStorageValue(OWNER, STEAM_GRID_DB_KEY, next);

  steamGridDbKey = next;
};

export {
  getSharedServicesSettings,
  getSteamGridDbKey,
  loadSharedServicesSettings,
  setSharedServicesSettings,
  setSteamGridDbKey
};
