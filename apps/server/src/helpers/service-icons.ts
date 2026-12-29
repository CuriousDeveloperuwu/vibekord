import { getErrorMessage } from '@sharkord/shared';
import { randomUUID } from 'crypto';
import z from 'zod';
import { logger } from '../logger';
import { fetchPublicUrl } from './fetch-public-url';
import { normalizeGameName } from './game-names';
import { getSteamGridDbKey } from './shared-services-settings';

const SERVICE_ICON_PATH = '/service-icon';
const STEAM_SEARCH_URL = 'https://steamcommunity.com/actions/SearchApps';
const STEAM_GRID_DB_URL = 'https://www.steamgriddb.com/api/v2';
const TIMEOUT_MS = 8_000;
const MAX_ICON_BYTES = 512 * 1_024;

type TServiceIcon = { id: string; data: Buffer; contentType: string };

const steamAppsSchema = z.array(z.object({ name: z.string(), icon: z.url() }));
const gridGamesSchema = z.object({
  data: z.array(z.object({ id: z.number().int(), name: z.string() }))
});
const gridIconsSchema = z.object({
  data: z.array(z.object({ url: z.url(), thumb: z.url().optional() }))
});

// by game, null when nobody has an icon for it
const icons = new Map<string, TServiceIcon | null>();
// steamgriddb was unreachable, so the next share asks it again
const unsettled = new Set<string>();
// counts the changes of the key, so an answer from before one is dropped
let generation = 0;

const fetchJson = async (url: string, key?: string): Promise<unknown> => {
  const response = await fetch(url, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });

  if (!response.ok) throw new Error(`Icon search failed: ${response.status}`);

  return response.json();
};

// svg is left out, it can run scripts
const getImageType = (data: Buffer) => {
  if (data.subarray(0, 4).toString('hex') === '89504e47') return 'image/png';
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (
    data.subarray(0, 4).toString() === 'RIFF' &&
    data.subarray(8, 12).toString() === 'WEBP'
  ) {
    return 'image/webp';
  }

  return undefined;
};

const downloadIcon = async (url: string): Promise<TServiceIcon | undefined> => {
  const response = await fetchPublicUrl(url, {
    maxRedirects: 2,
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });

  if (!response) return undefined;

  const { body } = response;
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of body) {
    size += chunk.length;

    if (size > MAX_ICON_BYTES) {
      body.destroy();

      return undefined;
    }

    chunks.push(chunk);
  }

  const data = Buffer.concat(chunks);
  const contentType = getImageType(data);

  return contentType && { id: randomUUID(), data, contentType };
};

const findOnSteamGridDb = async (game: string, key: string) => {
  const search = `${STEAM_GRID_DB_URL}/search/autocomplete/${encodeURIComponent(game)}`;
  const { data: games } = gridGamesSchema.parse(await fetchJson(search, key));
  const wanted = normalizeGameName(game);
  const match =
    games.find(({ name }) => normalizeGameName(name) === wanted) ?? games[0];

  if (!match) return undefined;

  const { data: found } = gridIconsSchema.parse(
    await fetchJson(
      `${STEAM_GRID_DB_URL}/icons/game/${match.id}?types=static&nsfw=false&humor=false`,
      key
    )
  );
  const [icon] = found;

  return icon && downloadIcon(icon.thumb ?? icon.url);
};

const findOnSteam = async (game: string) => {
  const apps = steamAppsSchema.parse(
    await fetchJson(`${STEAM_SEARCH_URL}/${encodeURIComponent(game)}`)
  );
  const wanted = normalizeGameName(game);
  // only the game itself, not its sequel or an add-on
  const app = apps.find(({ name }) => normalizeGameName(name) === wanted);

  return app && downloadIcon(app.icon);
};

// steamgriddb always comes first once the owner has a key for it
const findIcon = async (game: string) => {
  const key = getSteamGridDbKey();

  if (key) {
    try {
      const icon = await findOnSteamGridDb(game, key);

      if (icon) return icon;
    } catch (error) {
      unsettled.add(game);
      logger.warn(
        '[Shared services] SteamGridDB did not answer: %s',
        getErrorMessage(error)
      );
    }
  }

  return findOnSteam(game);
};

/** true when there is a new icon to show */
const loadServiceIcon = async (game: string) => {
  if (icons.has(game) && !unsettled.delete(game)) return false;

  const current = generation;

  // the previous one stays until there is a better one
  icons.set(game, icons.get(game) ?? null);

  try {
    const icon = await findIcon(game);

    if (current !== generation || !icon) return false;

    icons.set(game, icon);

    return true;
  } catch (error) {
    // offline for now, the next share tries again
    if (current === generation) icons.delete(game);

    logger.debug(
      '[Shared services] No icon for %s: %s',
      game,
      getErrorMessage(error)
    );

    return false;
  }
};

const getServiceIconPath = (game: string) => {
  const icon = icons.get(game);

  return icon ? `${SERVICE_ICON_PATH}/${icon.id}` : undefined;
};

const findServiceIcon = (id: string) =>
  [...icons.values()].find((icon) => icon?.id === id) ?? undefined;

const forgetServiceIcons = () => {
  generation++;
  icons.clear();
  unsettled.clear();
};

const isSteamGridDbKeyValid = async (key: string) => {
  try {
    await fetchJson(`${STEAM_GRID_DB_URL}/search/autocomplete/Factorio`, key);

    return true;
  } catch {
    return false;
  }
};

export {
  findServiceIcon,
  forgetServiceIcons,
  getServiceIconPath,
  isSteamGridDbKeyValid,
  loadServiceIcon,
  SERVICE_ICON_PATH
};
