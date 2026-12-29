import {
  isDiagnosticLevel,
  parseClientPreferences,
  parseGlobalMediaPreferences,
  PLUGIN_TUNNEL_MAX_PORT,
  PLUGIN_TUNNEL_MIN_PORT,
  zSharedServiceOffer,
  zSharedServicePorts
} from '@sharkord/shared';
import { readFileSync } from 'fs';
import { z } from 'zod';
import {
  DEFAULT_SETTINGS,
  type TDesktopSettings
} from '../../shared/desktop-settings';
import { isNativeEncoderSelection } from '../../shared/native-encoder';
import type {
  TAllowedLinkScheme,
  TSavedService,
  TServer
} from '../../shared/types';
import { ADDRESSES } from '../shared-services/addresses';
import type { TServiceKey } from '../shared-services/shared-services';
import { writePrivateFile } from './write-private-file';

const STORE_FILE_NAME = 'servers.json';

type TSharedServiceAddress = TServiceKey & { address: string };

type TStoredService = TSavedService & { serverId: string };

type TTunnelPort = {
  serverId: string;
  pluginId: string;
  tunnelId: string;
  port: number;
};

type TStore = {
  servers: TServer[];
  railHidden: boolean;
  selectedId: string | null;
  settings: TDesktopSettings;
  mediaAllowedIds: string[];
  allowedLinkSchemes: TAllowedLinkScheme[];
  tunnelAllowedIds: string[];
  tunnelPorts: TTunnelPort[];
  sharedServicesAllowedIds: string[];
  directConnectionsAllowedIds: string[];
  sharedServiceAddresses: TSharedServiceAddress[];
  savedServices: TStoredService[];
  unreadableGlobalMedia?: unknown;
};

const serverSchema: z.ZodType<TServer> = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  iconUrl: z.string().nullable()
});

const allowedLinkSchemeSchema: z.ZodType<TAllowedLinkScheme> = z.object({
  serverId: z.string(),
  protocol: z.string()
});

const tunnelPortSchema: z.ZodType<TTunnelPort> = z.object({
  serverId: z.string(),
  pluginId: z.string(),
  tunnelId: z.string(),
  port: z.number().int().min(PLUGIN_TUNNEL_MIN_PORT).max(PLUGIN_TUNNEL_MAX_PORT)
});

const sharedServiceAddressSchema: z.ZodType<TSharedServiceAddress> = z.object({
  serverId: z.string(),
  userId: z.number().int(),
  name: z.string(),
  ports: zSharedServicePorts,
  // never anything but this computer, also when the file was changed
  address: z.enum(ADDRESSES)
});

const storedServiceSchema: z.ZodType<TStoredService> =
  zSharedServiceOffer.extend({
    serverId: z.string(),
    id: z.string(),
    process: z.string().optional(),
    isDirectAllowed: z.boolean().optional()
  });

const createEmptyStore = (): TStore => ({
  servers: [],
  railHidden: false,
  selectedId: null,
  settings: DEFAULT_SETTINGS,
  mediaAllowedIds: [],
  allowedLinkSchemes: [],
  tunnelAllowedIds: [],
  tunnelPorts: [],
  sharedServicesAllowedIds: [],
  directConnectionsAllowedIds: [],
  sharedServiceAddresses: [],
  savedServices: []
});

// one invalid value only resets that setting, not every other one with it
const parseSettings = (value: unknown): TDesktopSettings => {
  const candidate =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : {};

  const settings = { ...DEFAULT_SETTINGS };

  type TBooleanKey = Exclude<
    keyof TDesktopSettings,
    | 'globalMedia'
    | 'globalMediaServerIds'
    | 'clientPreferences'
    | 'clientPreferencesSeeded'
    | 'nativeEncoderBackend'
    | 'screenShareEngine'
    | 'diagnosticLogLevel'
    | 'receiveReleaseCandidates'
  >;
  for (const key of Object.keys(DEFAULT_SETTINGS) as TBooleanKey[]) {
    const stored = candidate[key];

    if (typeof stored === 'boolean') {
      settings[key] = stored;
    }
  }

  if (typeof candidate.receiveReleaseCandidates === 'boolean') {
    settings.receiveReleaseCandidates = candidate.receiveReleaseCandidates;
  }

  if (typeof candidate.nvidiaDecoding === 'boolean') {
    settings.nvidiaDecoding = candidate.nvidiaDecoding;
  }

  if (
    candidate.screenShareEngine === 'obs' ||
    candidate.screenShareEngine === 'chromium'
  ) {
    settings.screenShareEngine = candidate.screenShareEngine;
  }
  if (isDiagnosticLevel(candidate.diagnosticLogLevel)) {
    settings.diagnosticLogLevel = candidate.diagnosticLogLevel;
  }
  if (isNativeEncoderSelection(candidate.nativeEncoderBackend)) {
    settings.nativeEncoderBackend = candidate.nativeEncoderBackend;
  }
  if (candidate.clientPreferences !== undefined) {
    settings.clientPreferences = parseClientPreferences(
      candidate.clientPreferences
    );
    settings.clientPreferencesSeeded =
      candidate.clientPreferencesSeeded === true;
  }
  const globalMedia = parseGlobalMediaPreferences(candidate.globalMedia);
  if (globalMedia) settings.globalMedia = globalMedia;
  if (Array.isArray(candidate.globalMediaServerIds)) {
    settings.globalMediaServerIds = [
      ...new Set(
        candidate.globalMediaServerIds
          .filter(
            (id): id is string =>
              typeof id === 'string' && id.length > 0 && id.length <= 200
          )
          .slice(0, 1000)
      )
    ];
  }
  return settings;
};

const keepValid = <T>(value: unknown, schema: z.ZodType<T>): T[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((item) => {
    const parsed = schema.safeParse(item);

    return parsed.success ? [parsed.data] : [];
  });
};

const readStore = (filePath: string): TStore => {
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed: unknown = JSON.parse(raw);

    if (typeof parsed !== 'object' || parsed === null) {
      return createEmptyStore();
    }

    const {
      servers,
      railHidden,
      selectedId,
      settings,
      mediaAllowedIds,
      allowedLinkSchemes,
      tunnelAllowedIds,
      tunnelPorts,
      sharedServicesAllowedIds,
      directConnectionsAllowedIds,
      sharedServiceAddresses,
      savedServices
    } = parsed as Record<string, unknown>;

    const parsedSettings = parseSettings(settings);
    const storedGlobalMedia = z
      .object({ globalMedia: z.unknown().optional() })
      .safeParse(settings);
    const unreadableGlobalMedia =
      storedGlobalMedia.success && !parsedSettings.globalMedia
        ? storedGlobalMedia.data.globalMedia
        : undefined;
    return {
      servers: keepValid(servers, serverSchema),
      railHidden: railHidden === true,
      selectedId: typeof selectedId === 'string' ? selectedId : null,
      settings: parsedSettings,
      mediaAllowedIds: keepValid(mediaAllowedIds, z.string()),
      allowedLinkSchemes: keepValid(
        allowedLinkSchemes,
        allowedLinkSchemeSchema
      ),
      tunnelAllowedIds: keepValid(tunnelAllowedIds, z.string()),
      tunnelPorts: keepValid(tunnelPorts, tunnelPortSchema),
      sharedServicesAllowedIds: keepValid(sharedServicesAllowedIds, z.string()),
      directConnectionsAllowedIds: keepValid(
        directConnectionsAllowedIds,
        z.string()
      ),
      sharedServiceAddresses: keepValid(
        sharedServiceAddresses,
        sharedServiceAddressSchema
      ),
      savedServices: keepValid(savedServices, storedServiceSchema),
      ...(unreadableGlobalMedia !== undefined ? { unreadableGlobalMedia } : {})
    };
  } catch {
    // a missing or corrupt file just means a fresh start
    return createEmptyStore();
  }
};

const writeStore = (filePath: string, store: TStore) => {
  const { unreadableGlobalMedia, settings, ...rest } = store;
  const globalMedia = settings.globalMedia ?? unreadableGlobalMedia;
  writePrivateFile(
    filePath,
    JSON.stringify({ ...rest, settings: { ...settings, globalMedia } }, null, 2)
  );
};

export { DEFAULT_SETTINGS, readStore, STORE_FILE_NAME, writeStore };
export type { TTunnelPort };
