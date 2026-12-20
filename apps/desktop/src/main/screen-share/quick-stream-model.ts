import type { TQuickStreamProfile } from '@sharkord/shared';
import { createHash } from 'node:crypto';

const resolutions = [
  '2160p',
  '1440p',
  '1080p',
  '720p',
  '480p',
  '360p',
  '240p',
  '144p'
] as const satisfies readonly TQuickStreamProfile['screenResolution'][];
const codecs = [
  'auto',
  'video/VP8',
  'video/VP9',
  'video/H264',
  'video/H264-high',
  'video/AV1'
] as const satisfies readonly TQuickStreamProfile['screenCodec'][];

export const parseQuickStreamProfile = (
  value: unknown
): TQuickStreamProfile | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const p = value as Record<string, unknown>;
  const screenResolution = resolutions.find(
    (item) => item === p.screenResolution
  );
  const screenCodec = codecs.find((item) => item === p.screenCodec);
  if (
    screenResolution === undefined ||
    screenCodec === undefined ||
    typeof p.screenFramerate !== 'number' ||
    !Number.isInteger(p.screenFramerate) ||
    p.screenFramerate < 1 ||
    p.screenFramerate > 240 ||
    typeof p.screenBitrate !== 'number' ||
    !Number.isInteger(p.screenBitrate) ||
    p.screenBitrate < 1 ||
    p.screenBitrate > 100000 ||
    (p.screenContentHint !== 'detail' && p.screenContentHint !== 'motion')
  )
    return;
  // Copy only the supported quality settings, never device IDs or audio scope.
  return {
    screenResolution,
    screenCodec,
    screenFramerate: p.screenFramerate,
    screenBitrate: p.screenBitrate,
    screenContentHint: p.screenContentHint
  };
};

export type TGameWindowIdentity = {
  sourceId: string;
  pid: number;
  started: string;
  executable: string;
  // Wine loaders are shared by games; only a resolved game executable can key a profile.
  gameExecutable?: string;
};

export const isWindowSource = (id: string) =>
  /^window:[1-9]\d{0,15}:0$/.test(id) &&
  Number.isSafeInteger(Number(id.split(':')[1]));

export const quickShortcutFingerprint = (combos: readonly string[]) =>
  createHash('sha256')
    .update(JSON.stringify([...new Set(combos)].sort()))
    .digest('hex');

// The identity comes from the OS, not the server. Missing or ambiguous
// enumeration must never fall back to another window or a monitor.
export const findFocusedSource = <T extends { id: string }>(
  identity: TGameWindowIdentity | undefined,
  sources: readonly T[],
  ownPids: readonly number[]
): T | undefined => {
  if (
    !identity ||
    ownPids.includes(identity.pid) ||
    !isWindowSource(identity.sourceId)
  )
    return;
  const matches = sources.filter(({ id }) => id === identity.sourceId);
  if (matches.length === 1) return matches[0];
};

export const gameProfileKey = (
  identity: TGameWindowIdentity,
  platform: NodeJS.Platform
) => {
  const executable = identity.gameExecutable;
  if (!executable) return;
  const canonical =
    platform === 'win32'
      ? executable.toLowerCase().replaceAll('\\', '/')
      : executable;
  return createHash('sha256').update(`${platform}\0${canonical}`).digest('hex');
};

export const isSteamGame = (
  identity: Pick<TGameWindowIdentity, 'gameExecutable'>
) =>
  /(?:^|[\\/])steamapps[\\/]common[\\/]/i.test(identity.gameExecutable ?? '') &&
  !/(?:^|[\\/])(?:Proton[^\\/]*|SteamLinuxRuntime[^\\/]*)(?:[\\/]|$)/i.test(
    identity.gameExecutable ?? ''
  );

export const sameGameWindow = (
  a: TGameWindowIdentity,
  b: TGameWindowIdentity | undefined
) =>
  !!b &&
  a.sourceId === b.sourceId &&
  a.pid === b.pid &&
  a.started === b.started &&
  a.executable === b.executable &&
  a.gameExecutable === b.gameExecutable;

// Press-only platforms may emit repeat events. Require a quiet interval, not
// merely a rate limit on successful presses (which would toggle a held key).
export const createQuickPressGate = (quietMs = 900) => {
  let previous = -Infinity;
  return (now: number) => {
    const accept = now - previous >= quietMs;
    previous = now;
    return accept;
  };
};

export const readProfileMap = (raw: string) => {
  const profiles = new Map<string, TQuickStreamProfile>();
  if (raw.length > 65536) return profiles;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return profiles;
    for (const [key, profile] of Object.entries(value).slice(0, 100)) {
      const parsed = parseQuickStreamProfile(profile);
      if (/^[a-f0-9]{64}$/.test(key) && parsed) profiles.set(key, parsed);
    }
  } catch {
    /* malformed preferences never authorize capture */
  }
  return profiles;
};

export const parseX11Focus = (text: string): string | undefined => {
  const value =
    /^_NET_ACTIVE_WINDOW\(WINDOW\): window id # (0x[0-9a-f]{1,8})\s*$/i.exec(
      text.trim()
    )?.[1];
  if (!value || Number(value) === 0) return;
  return `window:${Number(value)}:0`;
};
export const parseX11Pid = (text: string): number | undefined => {
  const value = /^_NET_WM_PID\(CARDINAL\) = ([1-9]\d{0,9})\s*$/.exec(
    text.trim()
  )?.[1];
  if (value && Number(value) <= 0x7fffffff) return Number(value);
};
export const parseProcStart = (text: string): string | undefined => {
  const end = text.lastIndexOf(')');
  if (end < 0) return;
  const value = text
    .slice(end + 1)
    .trim()
    .split(/\s+/)[19];
  if (value && /^\d+$/.test(value)) return value;
};

// A picker grant is not a window identity or permission to replay a portal token.
// Consume exactly once, only while the intended view remains eligible.
export type TQuickPickerGrant = {
  ticket: string;
  until: number;
  mode: 'picker';
};
export const canClaimQuickPicker = (
  grant: TQuickPickerGrant | undefined,
  ticket: unknown,
  now: number,
  allowed: boolean
) =>
  !!grant &&
  allowed &&
  typeof ticket === 'string' &&
  ticket === grant.ticket &&
  now <= grant.until;

export const matchesNativeCapture = (
  capture: { owner: number; id: string } | undefined,
  owner: number,
  expectedId?: string
) =>
  !!capture &&
  capture.owner === owner &&
  (expectedId === undefined || capture.id === expectedId);

export const shouldUseQuickPortal = (
  platform: NodeJS.Platform,
  sessionType: string | undefined,
  optIn: unknown
) => platform === 'linux' && sessionType === 'wayland' && optIn === true;
