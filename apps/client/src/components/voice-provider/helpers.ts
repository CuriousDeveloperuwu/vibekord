import {
  getLocalStorageItemAsJSON,
  LocalStorageKey,
  setLocalStorageItemAsJSON
} from '@/helpers/storage';
import { normalizeStreamVolume } from '@/helpers/stream-volume';
import { VideoCodec, type TStreamQuality } from '@/types';
import {
  PAUSABLE_STREAM_KINDS,
  StreamKind,
  type ConsumerType,
  type TExternalStreamsMap,
  type TPausableStreamKind,
  type TStreamQualityLayer
} from '@sharkord/shared';
import type {
  RtpCapabilities,
  RtpCodecCapability
} from 'mediasoup-client/types';
import {
  SIMULCAST_HIGH_LAYER_SCALE,
  SIMULCAST_LOW_LAYER_BITRATE_RATIO,
  SIMULCAST_LOW_LAYER_MAX_BITRATE,
  SIMULCAST_LOW_LAYER_MAX_FRAMERATE,
  SIMULCAST_LOW_LAYER_SCALE,
  SIMULCAST_MID_LAYER_BITRATE_RATIO,
  SIMULCAST_MID_LAYER_MAX_BITRATE,
  SIMULCAST_MID_LAYER_MAX_FRAMERATE,
  SIMULCAST_MID_LAYER_SCALE,
  SIMULCAST_MIN_MAX_BITRATE,
  SIMULCAST_SCREEN_LOW_LAYER_BITRATE_RATIO,
  SIMULCAST_SCREEN_LOW_LAYER_MAX_BITRATE,
  SIMULCAST_SCREEN_LOW_LAYER_MAX_FRAMERATE,
  SIMULCAST_SCREEN_MID_LAYER_BITRATE_RATIO,
  SIMULCAST_SCREEN_MID_LAYER_MAX_BITRATE,
  SIMULCAST_SCREEN_MID_LAYER_MAX_FRAMERATE
} from './statics';

type TStreamQualitySettings = Record<string, TStreamQuality>;
type TPausedStreamSettings = Record<string, boolean>;
type TRemoteConsumerTypes = Record<string, ConsumerType | undefined>;
type TRemoteQualityLayers = Record<string, TStreamQualityLayer[] | undefined>;

const loadStreamQualitiesFromStorage = (): TStreamQualitySettings => {
  try {
    return (
      getLocalStorageItemAsJSON<TStreamQualitySettings>(
        LocalStorageKey.STREAM_QUALITY_SETTINGS
      ) ?? {}
    );
  } catch {
    return {};
  }
};

const saveStreamQualitiesToStorage = (qualities: TStreamQualitySettings) => {
  try {
    setLocalStorageItemAsJSON(
      LocalStorageKey.STREAM_QUALITY_SETTINGS,
      qualities
    );
  } catch {
    // ignore
  }
};

const getStreamQualityStorageKey = (remoteId: number, kind: StreamKind) => {
  switch (kind) {
    case StreamKind.EXTERNAL_VIDEO:
      return `external-video-${remoteId}`;
    case StreamKind.SCREEN:
      return `user-screen-${remoteId}`;
    case StreamKind.VIDEO:
      return `user-video-${remoteId}`;
    default:
      return `${remoteId}-${kind}`;
  }
};

const isPausableStreamKind = (kind: StreamKind): kind is TPausableStreamKind =>
  PAUSABLE_STREAM_KINDS.some((pausableKind) => pausableKind === kind);

const VISIBILITY_PAUSED_KINDS: StreamKind[] = [
  StreamKind.VIDEO,
  StreamKind.SCREEN,
  StreamKind.EXTERNAL_VIDEO
];

const isVisibilityPausedKind = (kind: StreamKind) =>
  VISIBILITY_PAUSED_KINDS.includes(kind);

const getPausedStreamStorageKey = (remoteId: number, kind: StreamKind) =>
  getStreamQualityStorageKey(
    remoteId,
    kind === StreamKind.SCREEN_AUDIO ? StreamKind.SCREEN : kind
  );

const loadPausedStreamsFromStorage = (): TPausedStreamSettings =>
  getLocalStorageItemAsJSON<TPausedStreamSettings>(
    LocalStorageKey.PAUSED_STREAMS
  ) ?? {};

const savePausedStreamToStorage = (
  remoteId: number,
  kind: StreamKind,
  paused: boolean
) => {
  setLocalStorageItemAsJSON(LocalStorageKey.PAUSED_STREAMS, {
    ...loadPausedStreamsFromStorage(),
    [getPausedStreamStorageKey(remoteId, kind)]: paused
  });
};

const getInitialStreamPaused = (
  remoteId: number,
  kind: StreamKind,
  pauseByDefault: boolean
) => {
  if (!isPausableStreamKind(kind)) return false;

  const pausedStreams = loadPausedStreamsFromStorage();

  return (
    pausedStreams[getPausedStreamStorageKey(remoteId, kind)] ?? pauseByDefault
  );
};

const getRemoteConsumerTypeKey = (remoteId: number, kind: StreamKind) => {
  return `${remoteId}-${kind}`;
};

const normalizeStreamQuality = (
  quality: TStreamQuality | undefined,
  layers: TStreamQualityLayer[]
): TStreamQuality => {
  if (!quality) return { mode: 'auto' };

  if (
    quality.mode === 'layer' &&
    layers.length > 0 &&
    !layers.some((layer) => layer.spatialLayer === quality.spatialLayer)
  ) {
    return { mode: 'auto' };
  }

  return quality;
};

const getStreamQualityDropdownValue = (quality: TStreamQuality) => {
  return quality.mode === 'auto' ? 'auto' : `layer-${quality.spatialLayer}`;
};

const parseStreamQualityDropdownValue = (value: string): TStreamQuality => {
  if (value === 'auto') return { mode: 'auto' };

  return {
    mode: 'layer',
    spatialLayer: Number(value.replace('layer-', ''))
  };
};

const getStoredStreamQuality = (
  remoteId: number,
  kind: StreamKind,
  layers: TStreamQualityLayer[]
): TStreamQuality => {
  const qualities = loadStreamQualitiesFromStorage();

  return normalizeStreamQuality(
    qualities[getStreamQualityStorageKey(remoteId, kind)],
    layers
  );
};

const getSimulcastEncodings = (
  maxBitrate: number
): RTCRtpEncodingParameters[] => {
  const safeMaxBitrate = Math.max(SIMULCAST_MIN_MAX_BITRATE, maxBitrate);

  return [
    {
      maxBitrate: Math.min(
        SIMULCAST_LOW_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_LOW_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: SIMULCAST_LOW_LAYER_MAX_FRAMERATE,
      scaleResolutionDownBy: SIMULCAST_LOW_LAYER_SCALE
    },
    {
      maxBitrate: Math.min(
        SIMULCAST_MID_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_MID_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: SIMULCAST_MID_LAYER_MAX_FRAMERATE,
      scaleResolutionDownBy: SIMULCAST_MID_LAYER_SCALE
    },
    {
      maxBitrate: safeMaxBitrate,
      scaleResolutionDownBy: SIMULCAST_HIGH_LAYER_SCALE
    }
  ];
};

const getScreenShareSimulcastEncodings = (
  maxBitrate: number
): RTCRtpEncodingParameters[] => {
  const safeMaxBitrate = Math.max(SIMULCAST_MIN_MAX_BITRATE, maxBitrate);

  return [
    {
      maxBitrate: Math.min(
        SIMULCAST_SCREEN_LOW_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_SCREEN_LOW_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: SIMULCAST_SCREEN_LOW_LAYER_MAX_FRAMERATE,
      scaleResolutionDownBy: SIMULCAST_LOW_LAYER_SCALE
    },
    {
      maxBitrate: Math.min(
        SIMULCAST_SCREEN_MID_LAYER_MAX_BITRATE,
        Math.round(safeMaxBitrate * SIMULCAST_SCREEN_MID_LAYER_BITRATE_RATIO)
      ),
      maxFramerate: SIMULCAST_SCREEN_MID_LAYER_MAX_FRAMERATE,
      scaleResolutionDownBy: SIMULCAST_MID_LAYER_SCALE
    },
    {
      maxBitrate: safeMaxBitrate,
      scaleResolutionDownBy: SIMULCAST_HIGH_LAYER_SCALE
    }
  ];
};

const getSimulcastQualityLayers = (
  encodings: RTCRtpEncodingParameters[]
): TStreamQualityLayer[] => {
  return encodings.map((_, index) => {
    return {
      spatialLayer: index,
      label:
        index === 0 ? 'Low' : index === encodings.length - 1 ? 'High' : 'Medium'
    };
  });
};

const EXTERNAL_STREAM_KINDS: StreamKind[] = [
  StreamKind.EXTERNAL_AUDIO,
  StreamKind.EXTERNAL_VIDEO
];

const isOwnProducerEvent = (
  remoteId: number,
  ownUserId: number | undefined,
  kind: StreamKind
): boolean => {
  if (EXTERNAL_STREAM_KINDS.includes(kind)) return false;

  return ownUserId !== undefined && remoteId === ownUserId;
};

const getSimulcastCodec = (
  rtpCapabilities: RtpCapabilities | null
): RtpCodecCapability | undefined =>
  rtpCapabilities?.codecs?.find(
    (c) => c.mimeType.toLowerCase() === VideoCodec.VP8.toLowerCase()
  );

const getH264ProfileLevelId = (codec: RtpCodecCapability) =>
  String(codec.parameters?.['profile-level-id'] ?? '').toLowerCase();

// Match the constrained-baseline profile patterns used in H.264 RTP negotiation.
const isConstrainedBaseline = (codec: RtpCodecCapability) => {
  const profile = getH264ProfileLevelId(codec);
  if (!/^[\da-f]{6}$/.test(profile)) return false;

  const profileIdc = parseInt(profile.slice(0, 2), 16);
  const constraints = parseInt(profile.slice(2, 4), 16);

  return (
    (profileIdc === 0x42 && (constraints & 0x4f) === 0x40) ||
    (profileIdc === 0x4d && (constraints & 0x8f) === 0x80) ||
    (profileIdc === 0x58 && (constraints & 0xcf) === 0xc0)
  );
};

const getPreferredScreenCodec = (
  sendRtpCapabilities: RtpCapabilities | null,
  screenCodec: VideoCodec
): RtpCodecCapability | undefined => {
  if (screenCodec === VideoCodec.AUTO) return undefined;

  const codecs = sendRtpCapabilities?.codecs ?? [];

  if (screenCodec !== VideoCodec.H264 && screenCodec !== VideoCodec.H264_HIGH) {
    return codecs.find(
      (c) => c.mimeType.toLowerCase() === screenCodec.toLowerCase()
    );
  }

  const h264Codecs = codecs.filter(
    (c) => c.mimeType.toLowerCase() === VideoCodec.H264.toLowerCase()
  );

  const baseline = h264Codecs.find(isConstrainedBaseline);
  if (screenCodec === VideoCodec.H264) return baseline ?? h264Codecs[0];

  return (
    h264Codecs.find((codec) =>
      getH264ProfileLevelId(codec).startsWith('640c')
    ) ??
    h264Codecs.find((codec) => getH264ProfileLevelId(codec).startsWith('64')) ??
    h264Codecs.find(
      (codec) =>
        getH264ProfileLevelId(codec).startsWith('4d') &&
        !isConstrainedBaseline(codec)
    ) ??
    baseline ??
    h264Codecs[0]
  );
};

const setRecordFlag = (
  record: Record<string, boolean>,
  key: string,
  value: boolean
): Record<string, boolean> => {
  if (value) return { ...record, [key]: true };

  if (!record[key]) return record;

  const next = { ...record };

  delete next[key];

  return next;
};

const getExternalVolumeKey = (pluginId: string, key: string) =>
  `external-${pluginId}-${key}`;

const USER_SCREEN_VOLUME_KEY_PREFIX = 'userscreen-';

const getUserScreenVolumeKey = (userId: number) =>
  `${USER_SCREEN_VOLUME_KEY_PREFIX}${userId}`;

const getOwnedExternalVolumeKeys = (
  externalStreamsMap: TExternalStreamsMap,
  ownUserId: number | undefined
) => {
  const keys = new Set<string>();

  if (ownUserId === undefined) return keys;

  for (const streams of Object.values(externalStreamsMap)) {
    for (const stream of Object.values(streams)) {
      if (stream.ownerUserId !== ownUserId) continue;

      keys.add(getExternalVolumeKey(stream.pluginId, stream.key));
    }
  }

  return keys;
};

const resolveVolume = (
  volumes: Record<string, number>,
  key: string,
  ownedKeys: Set<string>,
  muteStreamAudioByDefault = false
) => {
  const stored = volumes[key];

  if (stored !== undefined) return normalizeStreamVolume(stored);

  if (ownedKeys.has(key)) return 0;

  if (
    muteStreamAudioByDefault &&
    key.startsWith(USER_SCREEN_VOLUME_KEY_PREFIX)
  ) {
    return 0;
  }

  return 100;
};

export {
  getExternalVolumeKey,
  getInitialStreamPaused,
  getOwnedExternalVolumeKeys,
  getPreferredScreenCodec,
  getRemoteConsumerTypeKey,
  getScreenShareSimulcastEncodings,
  getSimulcastCodec,
  getSimulcastEncodings,
  getSimulcastQualityLayers,
  getStoredStreamQuality,
  getStreamQualityDropdownValue,
  getStreamQualityStorageKey,
  getUserScreenVolumeKey,
  isOwnProducerEvent,
  isPausableStreamKind,
  isVisibilityPausedKind,
  loadStreamQualitiesFromStorage,
  normalizeStreamQuality,
  parseStreamQualityDropdownValue,
  resolveVolume,
  savePausedStreamToStorage,
  saveStreamQualitiesToStorage,
  setRecordFlag
};

export type {
  TRemoteConsumerTypes,
  TRemoteQualityLayers,
  TStreamQualitySettings
};
