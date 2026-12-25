import {
  CLIENT_ASSETS_DIR,
  CLIENT_ENTRY_FILE,
  isPluginAssetPath
} from '@sharkord/shared';
import http from 'http';
import path from 'path';
import { getSettings } from '../db/queries/server';
import { isPathInside } from '../helpers/is-path-inside';
import { PLUGINS_PATH } from '../helpers/paths';
import { pluginManager } from '../plugins';
import { sendFile, sendJsonError } from './helpers';

// the name of an asset changes with its content, so it never has to be asked for again
const ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const isAsset = (subPath: string) =>
  subPath.startsWith(`${CLIENT_ASSETS_DIR}/`) &&
  isPluginAssetPath(subPath.slice(CLIENT_ASSETS_DIR.length + 1));

const pluginBundleRouteHandler = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  { url }: { url: URL }
) => {
  const { enablePlugins } = await getSettings();

  if (!enablePlugins) {
    sendJsonError(res, 403, 'Plugins are disabled on this server');

    return;
  }

  let decodedPathname: string;

  try {
    decodedPathname = decodeURIComponent(url.pathname);
  } catch {
    sendJsonError(res, 400, 'Invalid URL encoding');

    return;
  }

  const [, route, pluginId, ...filePathParts] = decodedPathname.split('/');

  if (route !== 'plugin-bundle') {
    sendJsonError(res, 404, 'Not found');

    return;
  }

  if (!pluginId || filePathParts.length === 0) {
    sendJsonError(res, 400, 'Plugin ID and file path are required in the URL');

    return;
  }

  const requestedSubPath = filePathParts.join('/');

  const isAssetRequest = isAsset(requestedSubPath);

  // this route is fetched unauthenticated by every browser, so it exposes the
  // file the client imports, its assets, and nothing else in the plugin folder
  if (requestedSubPath !== CLIENT_ENTRY_FILE && !isAssetRequest) {
    sendJsonError(res, 404, 'Not found');

    return;
  }

  if (!pluginManager.isEnabled(pluginId)) {
    sendJsonError(res, 404, 'Not found');

    return;
  }

  const pluginPath = path.resolve(PLUGINS_PATH, pluginId);

  if (!isPathInside(PLUGINS_PATH, pluginPath)) {
    sendJsonError(res, 403, 'Forbidden');

    return;
  }

  // the sub path is a fixed constant or a checked asset path, so it cannot escape pluginPath
  const requestedPath = path.resolve(pluginPath, requestedSubPath);

  const fileName = path.basename(requestedPath);

  await sendFile(req, res, requestedPath, {
    cacheControl: isAssetRequest ? ASSET_CACHE_CONTROL : 'no-cache',
    contentDisposition: `attachment; filename="${fileName}"`,
    notFoundMessage: 'File not found on disk'
  });

  return res;
};

export { pluginBundleRouteHandler };
