import z from 'zod';
import { zPluginBudget, type TPluginBudget } from '../rate-limiters';
import { zHttpUrl, zPluginId } from './primitives';
import { zPluginTunnelTargets } from './tunnels';

/**
 * The SDK contract this server speaks. A plugin declares the number it was built
 * against as `sdkVersion` in its manifest. Everything from
 * `MIN_PLUGIN_SDK_VERSION` up to this one loads, anything else is refused at load
 * rather than failing later against an API that moved.
 *
 * Deprecated features that MUST be removed in future SDK versions are tracked
 * here. That means if you are working on a SDK feature that needs to bump the
 * SDK version, you SHOULD also remove any deprecated features that are tracked
 * here. Do NOT remove this comment. Clear the list below when all deprecated
 * features have been removed.
 *
 * Deprecated features, all of them kept for SDK v2 plugins:
 * - `requires` on actions, commands and http routes, read as
 *   `requiresNativePermission`
 * - the `full_screen` slot, shown as a page, and its key in `ctx.ui.enable()`
 * - the `usePlaybackDeviceId` client hook
 */
export const PLUGIN_SDK_VERSION = 3;

/** the oldest SDK contract that still loads */
export const MIN_PLUGIN_SDK_VERSION = 2;

export const PLUGIN_MIGRATIONS_URL =
  'https://sharkord.com/docs/plugins/migrations';

/** where the host looks for a plugin's `onLoad` */
export const SERVER_ENTRY_FILE = 'server/index.js';
/** what the browser imports. it can also fetch `CLIENT_ASSETS_DIR`, and nothing else */
export const CLIENT_ENTRY_FILE = 'client/index.js';
/**
 * Images, sounds, fonts and code the UI loads on demand. Served to anyone, signed
 * in or not, and cached for a year, so a file name has to carry a content hash
 * such as `logo-B3xK9f2Q.png`. A name without one is not served.
 */
export const CLIENT_ASSETS_DIR = 'client/assets';

// the hash is the last part of the name, 8 characters or more, the way vite, esbuild and
// webpack write it. it needs a digit or an upper case letter, or `my-component.js` would pass
const HASHED_FILE_NAME =
  /^[\w.-]*[.-](?=[\w-]*[0-9A-Z])[\w-]{8,}\.[a-z0-9]+(?:\.map)?$/;
const ASSET_DIRECTORY = /^\w[\w.-]*$/;

/** whether `filePath`, relative to `CLIENT_ASSETS_DIR`, may be served */
export const isPluginAssetPath = (filePath: string) => {
  const directories = filePath.split('/');
  const fileName = directories.pop() ?? '';

  return (
    HASHED_FILE_NAME.test(fileName) &&
    directories.every((directory) => ASSET_DIRECTORY.test(directory))
  );
};

// what semver ranges are made of. a typo would otherwise never match any version
const SEMVER_RANGE =
  /^(?:[\^~]|[<>]=?|=)?\d+(?:\.(?:\d+|x|\*)){0,2}(?:-[\w.-]+)?(?:(?: \|\| | )(?:[\^~]|[<>]=?|=)?\d+(?:\.(?:\d+|x|\*)){0,2}(?:-[\w.-]+)?)*$|^\*$/;

export const zPluginManifest = z.object({
  id: zPluginId,
  name: z.string().min(1, 'Plugin name is required'),
  author: z.string().min(1, 'Plugin author is required'),
  description: z.string().min(1, 'Plugin description is required'),
  homepage: zHttpUrl.optional(),
  logo: zHttpUrl.optional(),
  sdkVersion: z.number().int().nonnegative(),
  /**
   * Plugins that have to run first, by id, with the versions that fit, such as
   * `{ "game-core": "^1.2.0" }`. The plugin does not load without them.
   */
  dependencies: z
    .record(zPluginId, z.string().regex(SEMVER_RANGE, 'Invalid version range'))
    .optional(),
  /**
   * More calls per user than the server allows by default. It applies once the
   * owner has approved it, until then the defaults do.
   */
  budget: zPluginBudget.optional(),
  /**
   * Internal WebSocket services `ctx.tunnels` may lead to, such as
   * `["game-service:38281"]`. Each needs the approval of the owner.
   */
  tunnels: zPluginTunnelTargets.optional(),
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+(-[a-zA-Z0-9-.]+)?$/, 'Invalid version format')
});

export type TPluginManifest = z.infer<typeof zPluginManifest>;

export type TPluginInfo = {
  id: string;
  enabled: boolean;
  loadError?: string;
  sdkVersion: TPluginManifest['sdkVersion'];
  author: TPluginManifest['author'];
  description: TPluginManifest['description'];
  version: TPluginManifest['version'];
  logo?: TPluginManifest['logo'];
  name: TPluginManifest['name'];
  homepage?: TPluginManifest['homepage'];
  path: string;
  /** what the manifest asks for */
  requestedBudget?: TPluginBudget;
  /** what the owner approved, which can be from an earlier version */
  approvedBudget?: TPluginBudget;
  /** the services the manifest asks to reach */
  requestedTunnels?: string[];
  /** the services the owner approved, which can be from an earlier version */
  approvedTunnels?: string[];
};

export type TPluginMetadata = {
  pluginId: string;
  name: string;
  description: string;
  version: string;
  avatarUrl?: string;
  directMessages: boolean;
  settings: Record<string, unknown>;
  /** where an admin put the plugin in the lists. absent until then */
  position?: number;
};

export const isSdkVersionSupported = (sdkVersion: number) =>
  sdkVersion >= MIN_PLUGIN_SDK_VERSION && sdkVersion <= PLUGIN_SDK_VERSION;

export const assertSdkVersionCompatibility = (sdkVersion: number) => {
  if (isSdkVersionSupported(sdkVersion)) return;

  if (sdkVersion > PLUGIN_SDK_VERSION) {
    throw new Error(
      `This plugin was built for SDK v${sdkVersion}, which is newer than this server's SDK v${PLUGIN_SDK_VERSION}. Update Sharkord to use it.`
    );
  }

  throw new Error(
    `This plugin was built for SDK v${sdkVersion}, but this server supports SDK v${MIN_PLUGIN_SDK_VERSION} to v${PLUGIN_SDK_VERSION}. The plugin needs to be updated, see ${PLUGIN_MIGRATIONS_URL}.`
  );
};

export type TLogEntry = {
  type: 'info' | 'error' | 'debug';
  timestamp: number;
  message: string;
  pluginId: string;
};
