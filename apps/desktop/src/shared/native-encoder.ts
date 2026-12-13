// Local desktop settings only: never include this inventory in a server handshake.
const NATIVE_ENCODER_BACKENDS = ['nvenc', 'qsv', 'vaapi', 'amf'] as const;
const NATIVE_ENCODER_SELECTIONS = ['auto', ...NATIVE_ENCODER_BACKENDS] as const;
type TNativeEncoderBackend = (typeof NATIVE_ENCODER_BACKENDS)[number];
type TNativeEncoderSelection = (typeof NATIVE_ENCODER_SELECTIONS)[number];
type TNativeEncoderCodec = 'h264' | 'av1';
type TNativeEncoderStatus = 'usable' | 'unavailable' | 'failed';
type TNativeEncoderResults = Record<
  TNativeEncoderBackend,
  TNativeEncoderStatus
>;
type TNativeEncoderReport = {
  status: 'ready' | 'busy' | 'unavailable' | 'failed';
  h264: TNativeEncoderResults | null;
  av1: TNativeEncoderResults | null;
  activeBackend: TNativeEncoderBackend | null;
};

const isNativeEncoderBackend = (
  value: unknown
): value is TNativeEncoderBackend =>
  NATIVE_ENCODER_BACKENDS.some((backend) => backend === value);

const isNativeEncoderSelection = (
  value: unknown
): value is TNativeEncoderSelection =>
  value === 'auto' || isNativeEncoderBackend(value);

const matchesNativeEncoder = (
  selection: TNativeEncoderSelection,
  reported: unknown
): reported is TNativeEncoderBackend =>
  isNativeEncoderBackend(reported) &&
  (selection === 'auto' || selection === reported);

// A complete, successful probe is required. Registration, partial output,
// unrecognized fields or a failed helper are never reported as usable hardware.
const parseNativeEncoderProbe = (
  stdout: string,
  codec: TNativeEncoderCodec
): TNativeEncoderResults | null => {
  const statuses = new Map<TNativeEncoderBackend, TNativeEncoderStatus>();
  let shutdown = false;
  let complete = false;
  for (const line of stdout.split(/\r?\n/)) {
    if (line === 'shutdown\tok') {
      if (
        shutdown ||
        complete ||
        statuses.size !== NATIVE_ENCODER_BACKENDS.length
      )
        return null;
      shutdown = true;
      continue;
    }
    if (line === 'hardware-probe\tok') {
      if (!shutdown || complete) return null;
      complete = true;
      continue;
    }
    if (!line.startsWith('hardware-probe\t')) continue;
    const [prefix, reportedCodec, backend, status, ...extra] = line.split('\t');
    if (
      prefix !== 'hardware-probe' ||
      shutdown ||
      complete ||
      reportedCodec !== codec ||
      !isNativeEncoderBackend(backend) ||
      statuses.has(backend) ||
      extra.length !== 0 ||
      (status !== 'usable' && status !== 'unavailable' && status !== 'failed')
    )
      return null;
    statuses.set(backend, status);
  }
  if (!complete) return null;
  return {
    nvenc: statuses.get('nvenc')!,
    qsv: statuses.get('qsv')!,
    vaapi: statuses.get('vaapi')!,
    amf: statuses.get('amf')!
  };
};

export {
  NATIVE_ENCODER_BACKENDS,
  NATIVE_ENCODER_SELECTIONS,
  isNativeEncoderBackend,
  isNativeEncoderSelection,
  matchesNativeEncoder,
  parseNativeEncoderProbe
};
export type {
  TNativeEncoderBackend,
  TNativeEncoderCodec,
  TNativeEncoderReport,
  TNativeEncoderResults,
  TNativeEncoderSelection,
  TNativeEncoderStatus
};
