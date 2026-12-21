import { app } from 'electron';
import { createRequire } from 'module';
import path from 'path';
import { createLogger } from '../logs/logger';
import { createAudioLease } from './audio-lease';
import {
  getAudioProcesses,
  getProcessAudioRule,
  sameAudioProcess,
  type TChromiumAudioSelection,
  type TPipeWireNode
} from './chromium-audio-processes';
import {
  matchKdeAudioProcess,
  matchSteamAudioProcess,
  resolveKdeWindowAppId
} from './kde-portal-audio';

// venmic is installed only on Linux, so keep its used surface available for all builds.
type TPatchBay = {
  list: (properties: string[]) => TPipeWireNode[];
  link: (options: {
    include: TPipeWireNode[];
    exclude: TPipeWireNode[];
    only_speakers: boolean;
    only_default_speakers: boolean;
    ignore_devices: boolean;
    mute: boolean;
  }) => boolean;
  unlink: () => void;
};

type TVenmic = {
  PatchBay: {
    new (): TPatchBay;
    hasPipeWire: () => boolean;
  };
};

// Chromium on Linux uses a PipeWire virtual microphone with explicit audio scope.
let patchBay: TPatchBay | null | undefined;
// the addon is commonjs without named exports, an es import would not see PatchBay
const requireNative = createRequire(__filename);
const PATCH_BAY_RETRY_MS = 5000;
let retryPatchBayAt = 0;

const logger = createLogger('system-audio');
const audioLease = createAudioLease(() =>
  logger.warn(
    'PipeWire audio cleanup failed; keeping the previous route reserved'
  )
);

const loadPatchBay = () => {
  if (process.platform !== 'linux') return null;
  if (patchBay) return patchBay;
  if (Date.now() < retryPatchBayAt) return null;

  // PipeWire or the native addon may not be ready when the app first starts.
  // Retry failed initialization on demand, not in a background polling loop.
  retryPatchBayAt = Date.now() + PATCH_BAY_RETRY_MS;
  patchBay = null;

  try {
    const venmic = requireNative('@vencord/venmic') as TVenmic;

    const hasPipeWire = venmic.PatchBay.hasPipeWire();

    logger.info('loaded venmic', { hasPipeWire });

    if (hasPipeWire) {
      patchBay = new venmic.PatchBay();
    }
  } catch (error) {
    logger.error('system audio capture is unavailable', error);
  }

  return patchBay;
};

const getOwnAudioNodes = (): TPipeWireNode[] => {
  // pulse and pipewire name the client after the executable, which also covers the audio service
  const nodes: TPipeWireNode[] = [
    { 'application.process.binary': path.basename(process.execPath) }
  ];

  const metrics = app.getAppMetrics();
  const audioService = metrics.find(({ name }) => name === 'Audio Service');

  if (audioService) {
    nodes.push({ 'application.process.id': String(audioService.pid) });
  }

  return nodes;
};

// apps that play into a virtual output (easyeffects, a filter chain) never reach a speaker
// themselves, so the default rules skip them and the share is silent
const ALL_OUTPUTS_RULES = {
  // venmic reads a missing property as empty, so this skips loopback and filter chain nodes:
  // their output already carries the apps feeding them, our own voices included
  include: [{ 'media.class': 'Stream/Output/Audio', 'node.link-group': '' }],
  only_speakers: false,
  only_default_speakers: false
};

const DEFAULT_SPEAKER_RULES = {
  include: [],
  only_speakers: true,
  only_default_speakers: true
};

const listChromiumAudioProcesses = () => {
  const bay = loadPatchBay();
  if (!bay) return [];

  // venmic requires every requested property to be non-empty. Some Wine
  // streams have no application.name, so list them separately as well.
  const properties = [
    'application.process.binary',
    'application.process.id',
    'media.class'
  ];
  return getAudioProcesses(
    [...bay.list(properties), ...bay.list([...properties, 'application.name'])],
    getOwnAudioNodes()
  );
};

const startSystemAudio = (
  id: string,
  allOutputs: boolean,
  selection: TChromiumAudioSelection
) => {
  const bay = loadPatchBay();
  if (!bay) return false;

  // The chosen process may have disappeared while the picker was open.
  // Never broaden a missing application selection to system audio.
  if (
    selection !== 'system' &&
    !listChromiumAudioProcesses().some((node) =>
      sameAudioProcess(node, selection)
    )
  ) {
    return false;
  }

  const rules =
    selection === 'system'
      ? allOutputs
        ? ALL_OUTPUTS_RULES
        : DEFAULT_SPEAKER_RULES
      : { ...ALL_OUTPUTS_RULES, include: [getProcessAudioRule(selection)] };

  const linked = audioLease.acquire(
    id,
    () =>
      bay.link({
        ...rules,
        exclude: [
          ...getOwnAudioNodes(),
          { 'media.class': 'Stream/Input/Audio' }
        ],
        ignore_devices: true,
        mute: false
      }),
    () => bay.unlink()
  );
  logger.info('linked Chromium share audio', {
    serverId: id,
    scope: selection === 'system' ? 'system' : 'application',
    linked
  });
  return linked;
};

// only the server that started the capture may end it
const stopSystemAudio = (id: string) => {
  if (audioLease.release(id)) {
    logger.info('unlinked system audio', { serverId: id });
  }
};

// Native shares use the same singleton patch bay as Chromium, but a distinct
// owner lease. Never create an unfiltered monitor or fall back to a microphone.
const listNativeAudioApplications = (): string[] => {
  const bay = loadPatchBay();
  if (!bay) return [];
  const ownBinary = path.basename(process.execPath);
  return [
    ...new Set(
      bay
        .list(['application.process.binary', 'media.class'])
        .filter((node) => node['media.class'] === 'Stream/Output/Audio')
        .map((node) => node['application.process.binary'])
        .filter(
          (binary) =>
            typeof binary === 'string' &&
            binary.length > 0 &&
            binary.length <= 256 &&
            // eslint-disable-next-line no-control-regex -- reject control characters in application names
            !/[\x00-\x1f\x7f]/.test(binary) &&
            binary !== ownBinary
        )
    )
  ]
    .sort()
    .slice(0, 100);
};

// a backend that explicitly identifies the selected application can avoid a second picker.
const listPortalAudioProcesses = (appId: string) => {
  const bay = loadPatchBay();
  if (!bay || !appId) return [];
  const nodes = bay.list([
    'application.id',
    'application.process.binary',
    'application.process.id',
    'media.class'
  ]);
  return getAudioProcesses(
    nodes.filter((node) => node['application.id'] === appId),
    getOwnAudioNodes()
  );
};

// A second, KDE-specific identity source for portals without app_id.
const listKdePortalAudioProcesses = async (
  nodeId: number,
  signal: AbortSignal
) => {
  const appId = await resolveKdeWindowAppId(nodeId, signal);
  const bay = loadPatchBay();
  if (!appId || !bay || signal.aborted) return [];
  const required = [
    'application.process.binary',
    'application.process.id',
    'media.class'
  ];
  const nodes = [
    ...bay.list(required),
    ...bay.list([...required, 'application.id'])
  ];
  const exact = matchKdeAudioProcess(appId, nodes, getOwnAudioNodes());
  if (exact.length) return exact;
  return matchSteamAudioProcess(appId, listChromiumAudioProcesses(), signal);
};

const startNativeAudio = (id: string, selection: string) => {
  const bay = loadPatchBay();
  if (!bay) return false;

  const binary = selection.startsWith('app:') ? selection.slice(4) : undefined;
  if (
    selection !== 'system' &&
    (!binary || !listNativeAudioApplications().includes(binary))
  ) {
    return false;
  }
  const include = binary
    ? [
        {
          ...ALL_OUTPUTS_RULES.include[0],
          'application.process.binary': binary
        }
      ]
    : ALL_OUTPUTS_RULES.include;
  return audioLease.acquire(
    id,
    () =>
      bay.link({
        ...ALL_OUTPUTS_RULES,
        include,
        exclude: [
          ...getOwnAudioNodes(),
          { 'media.class': 'Stream/Input/Audio' }
        ],
        ignore_devices: true,
        mute: false
      }),
    () => bay.unlink()
  );
};

export {
  listChromiumAudioProcesses,
  listKdePortalAudioProcesses,
  listNativeAudioApplications,
  listPortalAudioProcesses,
  startNativeAudio,
  startSystemAudio,
  stopSystemAudio
};
