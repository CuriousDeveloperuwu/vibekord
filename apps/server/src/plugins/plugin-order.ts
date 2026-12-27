import { getErrorMessage, zPluginId } from '@sharkord/shared';
import z from 'zod';
import { setPluginStorageValue } from '../db/mutations/plugin-storage';
import { getPluginStorageValue } from '../db/queries/plugin-storage';
import { logger } from '../logger';

// not a valid plugin id, so no plugin can reach this row through its own storage
const OWNER = '@vibekord';
const KEY = 'plugin-order';

const zPluginOrder = z.array(zPluginId);

// what an admin arranged. empty means by name
let order: string[] = [];

const loadPluginOrder = async () => {
  try {
    const stored = await getPluginStorageValue(OWNER, KEY);

    order = zPluginOrder.parse(stored ?? []);
  } catch (error) {
    logger.error('Failed to load the plugin order: %s', getErrorMessage(error));

    order = [];
  }
};

const getPluginOrder = () => order;

const setPluginOrder = async (pluginIds: string[]) => {
  const value = [...new Set(pluginIds)];

  await setPluginStorageValue(OWNER, KEY, value);

  order = value;
};

// a plugin nobody arranged yet, such as a new one, has no position and comes last
const getPluginPosition = (pluginId: string) => {
  const index = order.indexOf(pluginId);

  return index === -1 ? undefined : index;
};

export { getPluginOrder, getPluginPosition, loadPluginOrder, setPluginOrder };
