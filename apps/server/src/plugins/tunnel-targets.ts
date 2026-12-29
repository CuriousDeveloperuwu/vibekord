import {
  getErrorMessage,
  zPluginId,
  zPluginTunnelTargets
} from '@sharkord/shared';
import z from 'zod';
import { setPluginStorageValue } from '../db/mutations/plugin-storage';
import { getPluginStorageValue } from '../db/queries/plugin-storage';
import { logger } from '../logger';

// not a valid plugin id, so no plugin can reach this row through its own storage
const OWNER = '@vibekord';
const KEY = 'plugin-tunnel-targets';

const zApprovedTargets = z.record(zPluginId, zPluginTunnelTargets);

type TApprovedTargets = z.infer<typeof zApprovedTargets>;

// what the owner approved for each plugin
let approved: TApprovedTargets = {};

const loadApprovedTunnelTargets = async () => {
  try {
    const stored = await getPluginStorageValue(OWNER, KEY);

    approved = zApprovedTargets.parse(stored ?? {});
  } catch (error) {
    logger.error(
      'Failed to load the approved tunnel targets: %s',
      getErrorMessage(error)
    );

    approved = {};
  }
};

const getApprovedTunnelTargets = (pluginId: string): string[] | undefined =>
  approved[pluginId];

const setApprovedTunnelTargets = async (
  pluginId: string,
  targets: string[] | undefined
) => {
  const next = { ...approved };

  if (targets) next[pluginId] = targets;
  else delete next[pluginId];

  await setPluginStorageValue(OWNER, KEY, next);

  approved = next;
};

export {
  getApprovedTunnelTargets,
  loadApprovedTunnelTargets,
  setApprovedTunnelTargets
};
