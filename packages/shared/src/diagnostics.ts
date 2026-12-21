import {
  isNativeCaptureProfile,
  isNativeCaptureSettingsProfile
} from './native-capture';

export const diagnosticLevels = ['debug', 'info', 'warn', 'error'] as const;
export type TDiagnosticLevel = (typeof diagnosticLevels)[number];
export type TDiagnosticSource = 'browser' | 'desktop' | 'obs' | 'server';
type TDiagnosticValue = string | number | boolean;
export type TDiagnosticEvent = {
  v: 1;
  at: number;
  source: TDiagnosticSource;
  level: TDiagnosticLevel;
  event: string;
  data: Record<string, TDiagnosticValue>;
};

export const diagnosticPrefix = '[vibekord-diagnostic-v1] ';
export const maxDiagnosticMessageLength = 4096;

// only fixed event names and individually allowlisted values cross the report
// boundary. never serialize exceptions, SDP, track labels, URLs or raw objects.
const events = {
  browser: new Set([
    'consumer transport: closed',
    'consumer transport: connection state changed',
    'consumer transport: create failed',
    'consumer transport: created',
    'consumer transport: creating',
    'consumer transport: dtls connect failed',
    'consumer transport: dtls connect requested',
    'consumer transport: ice candidate error',
    'consumer transport: ice failed, closing',
    'consumer: cleanup event',
    'consumer: consume failed',
    'consumer: consuming',
    'consumer: created',
    'consumer: incompatible receive capabilities',
    'consumer: parameters received',
    'consumer: paused change failed',
    'consumer: paused changed',
    'consumer: quality change failed',
    'consumer: quality changed',
    'consumer: replacing existing consumer',
    'consumer: skipped, consume already in progress',
    'consumer: skipped, no consumer transport',
    'consumer: visibility change failed',
    'events: clearing streams for user failed',
    'events: consuming new producer failed',
    'events: external stream removed',
    'events: external stream subscription error',
    'events: ignoring own new producer',
    'events: new producer',
    'events: new producer ignored, no rtp capabilities',
    'events: new producer subscription error',
    'events: not subscribed, no voice channel',
    'events: not subscribed, server disconnected',
    'events: not subscribed, voice session not established yet',
    'events: producer closed',
    'events: producer closed subscription error',
    'events: removing external stream failed',
    'events: removing stream for closed producer failed',
    'events: unsubscribing',
    'events: user leave subscription error',
    'events: user left voice',
    'mic: 48 kHz noise suppression pipeline created',
    'mic: audio track obtained',
    'mic: closing producer on the server failed',
    'mic: noise gate produced no track, using ungated stream',
    'mic: noise gate unavailable, using ungated stream',
    'mic: noise gate worklet failed, using ungated stream',
    'mic: producer closed',
    'mic: producer created',
    'mic: releasing capture resources',
    'mic: requesting stream',
    'mic: start failed',
    'mic: starting',
    'mic: stream obtained',
    'mic: toggle failed, rolled back',
    'mic: toggle requested',
    'mic: track ended, cleaning up',
    'microphone DSP state',
    'page unhandled error',
    'page unhandled rejection',
    'producer transport: closed',
    'producer transport: connection state changed',
    'producer transport: create failed',
    'producer transport: created',
    'producer transport: creating',
    'producer transport: dtls connect failed',
    'producer transport: dtls connect requested',
    'producer transport: ice candidate error',
    'producer transport: ice failed, closing',
    'producer transport: ice recovery',
    'voice packet health',
    'producer transport: produce denied',
    'producer transport: produce failed',
    'producer transport: producing track',
    'producer transport: track produced',
    'screen audio: audio track obtained',
    'screen audio: closing producer on the server failed',
    'screen audio: producer closed',
    'screen audio: producer created',
    'screen receiver sample',
    'screen receiver stats failed',
    'screen sender sample',
    'screen sender stats failed',
    'screen: League follow unavailable',
    'screen: League source changed',
    'screen: League source recovery failed',
    'screen: adaptive CPU quality',
    'screen: adaptive quality unavailable',
    'screen: capture audio scope',
    'screen: capture limits',
    'screen: closing producer on the server failed',
    'screen: ending League follow failed',
    'screen: motion framerate preference',
    'screen: motion framerate preference unavailable',
    'screen: picker dismissed',
    'screen: producer closed',
    'screen: producer closed by the server',
    'screen: producer created',
    'screen: requested codec unavailable, using fallback',
    'screen: requesting display media',
    'screen: source recovery expired',
    'screen: start failed',
    'screen: starting',
    'screen: stopping',
    'screen: stopping track',
    'screen: stream obtained',
    'screen: switch failed',
    'screen: switch finished',
    'screen: switch requested',
    'screen: switched without an audio track',
    'screen: switched without audio',
    'screen: toggle failed, rolled back',
    'screen: toggle requested',
    'screen: updating state after source loss failed',
    'screen: using preferred codec',
    'session: cleaning up transports',
    'session: cleanup',
    'session: connection status changed',
    'session: consuming existing producers',
    'session: consuming existing producers failed',
    'session: existing producers received',
    'session: init failed',
    'session: initializing',
    'session: left voice channel, releasing resources',
    'session: provider unmounting',
    'session: rejoining after reconnect',
    'session: transports cleanup complete',
    'sound: toggle failed, rolled back',
    'sound: toggle requested',
    'stats: collection failed',
    'stats: current',
    'stats: monitoring stopped',
    'stats: reset',
    'stream enhancement fallback',
    'stream enhancement started',
    'stream enhancement stopped',
    'stream presentation changed',
    'webcam: closing producer on the server failed',
    'webcam: producer closed',
    'webcam: producer closed by the server',
    'webcam: producer created',
    'webcam: requesting stream',
    'webcam: start failed',
    'webcam: starting',
    'webcam: stopping',
    'webcam: stopping track',
    'webcam: stream obtained',
    'webcam: toggle failed, rolled back',
    'webcam: toggle requested',
    'webcam: track ended, cleaning up',
    'webcam: video track obtained',
    'websocket closed',
    'websocket error',
    'websocket open'
  ]),
  obs: new Set([
    'Native OBS Game Capture is ready',
    'Native OBS Game Capture unavailable; using approved WGC',
    'Native OBS committed a League source with video',
    'Native OBS diagnostic pipe failed',
    'Native OBS received audio samples',
    'Native WHIP upstream response',
    'Native upload budget changed',
    'Native upload budget requested',
    'Native Windows process audio initialized',
    'Native Windows process audio peak',
    'Native Windows process audio unavailable; no system fallback',
    'Native capture cancellation failed',
    'Native capture failed',
    'Native capture helper launched',
    'Native capture is negotiating WHIP',
    'Native capture is opening the selected source',
    'Native capture is waiting for source selection',
    'Native capture source picker closed',
    'Native capture source picker was created',
    'Native capture source switch command failed',
    'Native capture source switch finished',
    'Native capture source switch requested',
    'Native capture source switch stage',
    'Native capture source switch timed out',
    'Native capture start timed out',
    'Native capture stop request failed; waiting for forced cleanup',
    'Native capture stop requested',
    'Native capture timeout cleanup failed',
    'OBS encoder probe completed',
    'OBS encoder probe started',
    'OBS module check',
    'OBS reported a native error code',
    'Screen receiver stats',
    'WHIP resource cleanup failed; server transport timeout will apply',
    'native audio cleanup failed',
    'native capture geometry',
    'native capture progress',
    'native helper exited without a confirmed clean shutdown',
    'native helper is streaming',
    'native helper process error',
    'native helper stop timed out; terminating',
    'native helper stopped cleanly',
    'native stream totals',
    'screen receiver stats failed'
  ]),
  desktop: new Set([
    'audio route authorized',
    'capture dismissed',
    'capture picker failed',
    'capture selected',
    'certificate error',
    'child process gone',
    'diagnostic export failed',
    'diagnostic level changed',
    'media permission result',
    'page console error',
    'page console warning',
    'page failed to load',
    'page is responsive again',
    'page is unresponsive',
    'page loaded',
    'page process gone',
    'preload failed',
    'resource sample',
    'shell process gone',
    'starting'
  ]),
  server: new Set([
    'consumer closed',
    'consumer created',
    'media packet drops',
    'media UDP queue pressure',
    'media worker died',
    'media worker core pressure',
    'native packet health',
    'native share attached',
    'native share closed',
    'native share geometry',
    'producer closed',
    'producer created',
    'resource sample',
    'transport closed',
    'transport created',
    'transport dtls state',
    'transport ice state',
    'whip delete',
    'whip response'
  ])
};

const numericFields = [
  'bitrate',
  'bitrateKbps',
  'sentKbps',
  'width',
  'height',
  'h264Fps',
  'av1Fps',
  'frameWidth',
  'frameHeight',
  'fps',
  'frameRate',
  'framesPerSecond',
  'encodedFps',
  'decodedFps',
  'capturedFps',
  'sentFps',
  'framesEncoded',
  'framesDecoded',
  'framesReceived',
  'framesDropped',
  'framesSent',
  'bytesSent',
  'bytesReceived',
  'packetsReceived',
  'packetsLost',
  'packetsSent',
  'lossRatio',
  'nackRatio',
  'nackPackets',
  'packetsDiscarded',
  'socketDrops',
  'txQueueBytes',
  'rxQueueBytes',
  'retransmittedPacketsSent',
  'jitterMs',
  'jitterBufferMs',
  'concealmentRatio',
  'availableKbps',
  'workerCorePercent',
  'attempt',
  'probeMs',
  'idleProbeMs',
  'encodedFrames',
  'sentBytes',
  'attemptedFrames',
  'laggedFrames',
  'outputFramesTotal',
  'mediaBytes',
  'elapsedMs',
  'afterFirstPacketMs',
  'exitCode',
  'errorCode',
  'code',
  'qualityLayers',
  'sampleRate',
  'inputSampleRate',
  'channelCount',
  'dbfs',
  'freezeCount',
  'totalFreezesDuration',
  'jitter',
  'rttMs',
  'encodeMsPerFrame',
  'decodeMsPerFrame',
  'iceCandidates',
  'spatialLayer',
  'temporalLayer',
  'overloadLoad',
  'p95Load',
  'slowFrames',
  'frames',
  'rssMb',
  'heapUsedMb',
  'cpuPercent',
  'processCount',
  'memoryMb',
  'view',
  'switchId',
  'layer',
  'sharpness',
  'targetFps',
  'encodings'
] as const;
const booleanFields = [
  'queueGrowing',
  'queueSustained',
  'audio',
  'changed',
  'enabled',
  'paused',
  'muted',
  'micMuted',
  'soundMuted',
  'sharing',
  'quick',
  'gameCapture',
  'hasAudio',
  'hasVideo',
  'wasClean',
  'isNavigatingAway',
  'isCleaningUp',
  'echoCancellationRequested',
  'strongCleanup',
  'clipping',
  'powerEfficient',
  'autoGainControl',
  'echoCancellation',
  'noiseSuppression',
  'packaged',
  'committed',
  'requestedAudio',
  'audioAvailable'
] as const;
const enumFields: Record<string, readonly string[]> = {
  state: [
    'new',
    'connecting',
    'checking',
    'connected',
    'completed',
    'disconnected',
    'failed',
    'closed',
    'idle',
    'loading',
    'ready'
  ],
  phase: [
    'idle',
    'starting',
    'switching',
    'active',
    'failed',
    'paused',
    'helper startup',
    'source selection',
    'source picker created',
    'graphics initialization',
    'loading capture modules',
    'starting selected source',
    'source confirmed',
    'source picker timed out',
    'source picker stopped by desktop',
    'WHIP negotiation',
    'streaming',
    'source picker cancelled',
    'source picker closed',
    'source opening',
    'open approved source',
    'source picker selected',
    'source picker dismissed',
    'closed'
  ],
  sourceKind: ['screen', 'window', 'game', 'portal', 'tab', 'unknown'],
  kind: [
    'audio',
    'video',
    'screen',
    'screen_audio',
    'external_video',
    'external_audio',
    'source-size',
    'output-size'
  ],
  consumerKind: [
    'audio',
    'video',
    'screen',
    'screen_audio',
    'external_video',
    'external_audio'
  ],
  consumerType: ['simple', 'simulcast', 'svc', 'pipe'],
  displaySurface: ['monitor', 'window', 'browser'],
  audioMode: [
    'system',
    'application',
    'off',
    'auto',
    'silent',
    'venmic',
    'wasapi',
    'wasapi-app',
    'wasapi-silent',
    'browser',
    'loopback'
  ],
  engine: ['deep', 'rnnoise', 'browser', 'none', 'obs', 'chromium'],
  requestedEngine: ['deep', 'rnnoise', 'browser', 'none'],
  backend: ['auto', 'nvenc', 'qsv', 'vaapi', 'amf'],
  codec: [
    'h264',
    'av1',
    'auto',
    'all',
    'video/H264',
    'video/AV1',
    'video/VP8',
    'video/VP9',
    'audio/opus',
    'video/h264',
    'video/av1',
    'video/vp8',
    'video/vp9',
    'video/H265',
    'video/h265'
  ],
  mode: ['off', 'nis', 'fsr', 'cas'],
  ratio: ['original', '16:9', '21:9', '4:3', '1:1'],
  contentRatio: ['original', '16:9', '21:9', '4:3', '1:1'],
  role: ['producer', 'consumer', 'native', 'auto', 'client', 'server'],
  media: ['audio', 'video'],
  direction: ['send', 'recv', 'sender', 'receiver'],
  stage: [
    'no-live-capture',
    'target-invalid',
    'retry',
    'open-failed',
    'no-frame',
    'not-ready',
    'cancelled',
    'ready'
  ],
  reason: [
    'startup',
    'loss',
    'delay',
    'ramp',
    'source-inactive',
    'encoder-inactive',
    'whip-stopped',
    'video-stalled',
    'send-stalled',
    'wgc-open-failed',
    'graphics-initialization-failed',
    'clean-exit',
    'abnormal-exit',
    'killed',
    'crashed',
    'oom',
    'launch-failed',
    'integrity-failure',
    'memory-eviction'
  ],
  failureReason: [
    'source-inactive',
    'encoder-inactive',
    'whip-stopped',
    'video-stalled',
    'send-stalled',
    'wgc-open-failed',
    'graphics-initialization-failed'
  ],
  fallbackReason: ['overload', 'initialization', 'processor'],
  limitation: ['none', 'cpu', 'bandwidth', 'other'],
  status: [
    'loaded',
    'missing',
    'open-failed',
    'init-failed',
    'ready',
    'busy',
    'usable',
    'unavailable',
    'failed'
  ],
  module: [
    'win-capture',
    'win-wasapi',
    'linux-pipewire',
    'linux-capture',
    'obs-ffmpeg',
    'obs-qsv11',
    'obs-nvenc',
    'obs-x264',
    'obs-outputs',
    'obs-filters',
    'obs-vst',
    'rtmp-services',
    'linux-pulseaudio'
  ],
  method: ['POST', 'DELETE'],
  readyState: ['live', 'ended'],
  event: ['transportclose', 'trackended', '@close', 'close'],
  signal: ['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGABRT'],
  type: [
    'GPU',
    'Utility',
    'Tab',
    'Renderer',
    'Browser',
    'Zygote',
    'Pepper Plugin',
    'Pepper Plugin Broker',
    'Unknown'
  ],
  errorName: [
    'Error',
    'TypeError',
    'RangeError',
    'NotAllowedError',
    'NotFoundError',
    'NotReadableError',
    'OverconstrainedError',
    'AbortError',
    'InvalidStateError',
    'NotSupportedError',
    'OperationError',
    'SecurityError',
    'TimeoutError',
    'NetworkError',
    'TRPCClientError'
  ],
  code: [
    'UNAUTHORIZED',
    'FORBIDDEN',
    'BAD_REQUEST',
    'NOT_FOUND',
    'CONFLICT',
    'TIMEOUT',
    'INTERNAL_SERVER_ERROR',
    'TOO_MANY_REQUESTS',
    'PRECONDITION_FAILED',
    'ENOENT',
    'EACCES',
    'EPERM',
    'ECONNRESET',
    'ETIMEDOUT',
    'EPIPE'
  ],
  level: diagnosticLevels
};
const refs = ['transport', 'producer', 'consumer', 'capture', 'whip'] as const;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const refPattern = /^[a-f0-9]{16}$/;

// a non-secret cross-log correlation label for random media object UUIDs.
// this is not an authentication hash or an anonymizer for enumerable user IDs.
export const diagnosticRef = (value: unknown) => {
  if (typeof value !== 'string' || !uuid.test(value)) return undefined;
  let hash = 0xcbf29ce484222325n;
  for (const char of value.toLowerCase()) {
    hash ^= BigInt(char.charCodeAt(0));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
};

const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const number = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  Math.abs(value) <= 1e15;

const cleanData = (value: unknown) => {
  const input = object(value);
  // track settings and diagnostics may contain sensitive sibling keys; only
  // read individual safe scalars, never serialize the nested objects.
  const settings = object(input.settings);
  const data: Record<string, TDiagnosticValue> = {};
  for (const key of numericFields) {
    const field = input[key] ?? settings[key];
    if (number(field)) data[key] = field;
  }
  for (const key of booleanFields) {
    const field = input[key] ?? settings[key];
    if (typeof field === 'boolean') data[key] = field;
  }
  for (const [key, choices] of Object.entries(enumFields)) {
    const field = input[key] ?? settings[key];
    if (typeof field === 'string' && choices.includes(field)) data[key] = field;
  }
  if (typeof input.code === 'string' && /^0x[0-9a-f]{8}$/i.test(input.code))
    data.code = input.code.toLowerCase();
  if (
    number(input.status) &&
    Number.isInteger(input.status) &&
    input.status >= 100 &&
    input.status <= 599
  )
    data.status = input.status;
  if (
    isNativeCaptureProfile(input.profile) ||
    isNativeCaptureSettingsProfile(input.profile)
  )
    data.profile = input.profile;
  for (const key of refs) {
    const field = input[`${key}Ref`];
    const ref = diagnosticRef(input[`${key}Id`]);
    if (ref) data[`${key}Ref`] = ref;
    else if (typeof field === 'string' && refPattern.test(field))
      data[`${key}Ref`] = field;
  }
  return data;
};

export const isDiagnosticLevel = (value: unknown): value is TDiagnosticLevel =>
  diagnosticLevels.some((level) => level === value);

export const diagnosticLevelEnabled = (
  level: TDiagnosticLevel,
  minimum: TDiagnosticLevel
) => diagnosticLevels.indexOf(level) >= diagnosticLevels.indexOf(minimum);

export const createDiagnosticEvent = (
  source: TDiagnosticSource,
  level: TDiagnosticLevel,
  event: string,
  data?: unknown,
  at = Date.now()
): TDiagnosticEvent | undefined => {
  if (
    !Object.hasOwn(events, source) ||
    !isDiagnosticLevel(level) ||
    !events[source].has(event) ||
    !number(at) ||
    at < 0
  )
    return undefined;
  return { v: 1, at, source, level, event, data: cleanData(data) };
};

export const parseDiagnosticEvent = (input: unknown) => {
  const value = object(input);
  if (
    value.v !== 1 ||
    typeof value.source !== 'string' ||
    !Object.hasOwn(events, value.source) ||
    !isDiagnosticLevel(value.level) ||
    typeof value.event !== 'string' ||
    !number(value.at)
  )
    return undefined;
  return createDiagnosticEvent(
    value.source as TDiagnosticSource,
    value.level,
    value.event,
    value.data,
    value.at
  );
};

export const parseBrowserDiagnostic = (message: string) => {
  if (
    !message.startsWith(diagnosticPrefix) ||
    message.length > maxDiagnosticMessageLength
  )
    return undefined;
  try {
    const payload: unknown = JSON.parse(message.slice(diagnosticPrefix.length));
    const event = parseDiagnosticEvent(payload);
    if (event?.source !== 'browser') return undefined;
    return event;
  } catch {
    return undefined;
  }
};
