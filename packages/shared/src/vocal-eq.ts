// Microphone-only EQ data. Importers never execute commands or change other DSP.
export const EQ_FREQUENCIES = [
  31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000
] as const;
export const EQ_TYPES = [
  'peaking',
  'highpass',
  'lowpass',
  'lowshelf',
  'highshelf',
  'notch'
] as const;
export type TEqType = (typeof EQ_TYPES)[number];
export type TEqBand = {
  type: TEqType;
  frequency: number;
  gain: number;
  q: number;
};
export type TEqProfile = {
  name: string;
  bands: TEqBand[];
  preampDb: number;
  autoHeadroom: boolean;
};
export const EQ_PROFILE_LIMIT = 128 * 1024;
export const flatBands = (): TEqBand[] =>
  EQ_FREQUENCIES.map((frequency) => ({
    type: 'peaking',
    frequency,
    gain: 0,
    q: 1
  }));
const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw new Error('Invalid EQ object.');
  return v as Record<string, unknown>;
};
const bounded = (v: unknown, min: number, max: number, label: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    throw new Error(`${label}: expected ${min} to ${max}.`);
  return v;
};
export const isEqType = (v: unknown): v is TEqType =>
  EQ_TYPES.some((type) => type === v);
export const hasGain = (type: TEqType) =>
  type === 'peaking' || type === 'lowshelf' || type === 'highshelf';
export const hasQ = (type: TEqType) =>
  type !== 'lowshelf' && type !== 'highshelf';
export const webAudioQ = (band: TEqBand) =>
  band.type === 'highpass' || band.type === 'lowpass'
    ? 20 * Math.log10(band.q)
    : band.q;
const validateBand = (value: unknown): TEqBand => {
  const b = record(value);
  if (!isEqType(b.type)) throw new Error('Unsupported filter type.');
  return {
    type: b.type,
    frequency: bounded(b.frequency, 20, 20000, 'Frequency'),
    gain: hasGain(b.type) ? bounded(b.gain, -12, 12, 'Gain') : 0,
    q: hasQ(b.type) ? bounded(b.q, 0.1, 10, 'Q') : 1
  };
};
export const validateProfile = (value: unknown): TEqProfile => {
  const p = record(value);
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80)
    throw new Error('Invalid profile name (1–80 characters).');
  if (!Array.isArray(p.bands) || p.bands.length > 10)
    throw new Error('A maximum of 10 filters is supported.');
  if (typeof p.autoHeadroom !== 'boolean')
    throw new Error('Invalid auto-headroom setting.');
  const bands = p.bands.map(validateBand);
  return {
    name: p.name.trim(),
    preampDb: bounded(p.preampDb, -60, 12, 'Preamp'),
    autoHeadroom: p.autoHeadroom,
    bands: [...bands, ...flatBands().slice(bands.length)]
  };
};
const peak = (frequency: number, gain: number, q = 1): TEqBand => ({
  type: 'peaking',
  frequency,
  gain,
  q
});
const hp = (frequency: number): TEqBand => ({
  type: 'highpass',
  frequency,
  gain: 0,
  q: Math.SQRT1_2
});
const preset = (name: string, bands: TEqBand[]) =>
  validateProfile({ name, bands, preampDb: 0, autoHeadroom: true });
// Original starting points, not device measurements or external preset copies.
export const VOCAL_PRESETS = [
  preset('Natural', [hp(65), peak(250, -1.5), peak(3000, 1.5)]),
  preset('Broadcast', [hp(60), peak(130, 2), peak(300, -2), peak(3500, 2)]),
  preset('Studio', [hp(75), peak(250, -2), peak(3000, 2), peak(9500, 1.5)]),
  preset('Deep Voice', [hp(55), peak(125, 3), peak(350, -2), peak(2500, 1)]),
  preset('Gaming', [
    hp(90),
    peak(250, -3),
    peak(1800, 2),
    peak(3500, 3),
    peak(7500, -1)
  ]),
  preset('Podcast', [
    hp(70),
    peak(150, 1),
    peak(400, -1.5),
    peak(2800, 1.5),
    peak(7500, -1.5)
  ]),
  preset('Anti-Muddy', [hp(70), peak(220, -3), peak(450, -2), peak(3000, 1.5)]),
  preset('Anti-Harsh', [
    hp(65),
    peak(3200, -2),
    peak(6500, -3),
    peak(10000, -1)
  ]),
  preset('Flat', [])
];
const numberPattern = '([-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][-+]?\\d+)?)';
const apoTypes: Record<string, TEqType> = {
  PK: 'peaking',
  HP: 'highpass',
  HPQ: 'highpass',
  LP: 'lowpass',
  LPQ: 'lowpass',
  LS: 'lowshelf',
  HS: 'highshelf',
  NO: 'notch'
};
export const parseApo = (text: string, name: string): TEqProfile => {
  const bands: TEqBand[] = [];
  let preampDb = 0;
  let recognized = false;
  for (const [i, raw] of text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .entries()) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const pre = line.match(
      new RegExp(`^Preamp:\\s*${numberPattern}\\s*dB$`, 'i')
    );
    if (pre) {
      recognized = true;
      preampDb += Number(pre[1]);
      continue;
    }
    if (/^Filter(?:\s+\d+)?:\s*OFF(?:\s|$)/i.test(line)) continue;
    const filter = line.match(
      new RegExp(
        `^Filter(?:\\s+\\d+)?:\\s*ON\\s+(PK|HPQ?|LPQ?|LS|HS|NO)\\s+Fc\\s+${numberPattern}\\s*Hz(?:\\s+Gain\\s+${numberPattern}\\s*dB)?(?:\\s+Q\\s+${numberPattern})?$`,
        'i'
      )
    );
    if (!filter)
      throw new Error(`Line ${i + 1}: unsupported APO command or filter.`);
    const code = filter[1]!.toUpperCase();
    const type = apoTypes[code]!;
    if (
      (hasGain(type) && filter[3] === undefined) ||
      (!hasGain(type) && filter[3] !== undefined) ||
      ((code === 'PK' || code === 'HPQ' || code === 'LPQ') &&
        filter[4] === undefined) ||
      (!hasQ(type) && filter[4] !== undefined)
    )
      throw new Error(
        `Line ${i + 1}: missing or unsupported filter parameter.`
      );
    recognized = true;
    bands.push(
      validateBand({
        type,
        frequency: Number(filter[2]),
        gain: Number(filter[3] ?? 0),
        q: Number(filter[4] ?? Math.SQRT1_2)
      })
    );
  }
  if (!recognized) throw new Error('No enabled EQ filters or preamp found.');
  return validateProfile({ name, bands, preampDb, autoHeadroom: true });
};
const easyTypes: Record<string, TEqType> = {
  Bell: 'peaking',
  'High-pass': 'highpass',
  'Hi-pass': 'highpass',
  'Low-pass': 'lowpass',
  'Lo-pass': 'lowpass',
  'Low-shelf': 'lowshelf',
  'Lo-shelf': 'lowshelf',
  'High-shelf': 'highshelf',
  'Hi-shelf': 'highshelf',
  Notch: 'notch'
};
export const parseEasyEffects = (value: unknown, name: string): TEqProfile => {
  const root = record(value);
  if (!root.input)
    throw new Error(
      'Only EasyEffects microphone (input) presets are supported.'
    );
  const input = record(root.input);
  const keys = Object.keys(input).filter((key) =>
    /^equalizer(?:#\d+)?$/.test(key)
  );
  if (keys.length !== 1)
    throw new Error('Exactly one input equalizer is required.');
  const eq = record(input[keys[0]!]);
  if (
    eq.bypass === true ||
    eq['split-channels'] === true ||
    (eq.mode !== undefined && eq.mode !== 'IIR')
  )
    throw new Error(
      'Bypassed, split-channel or non-IIR equalizers are not supported.'
    );
  for (const key of ['balance', 'pitch-left', 'pitch-right'])
    if (eq[key] !== undefined && eq[key] !== 0)
      throw new Error('Balance and pitch changes are not supported.');
  const left = record(eq.left);
  const right = eq.right === undefined ? undefined : record(eq.right);
  const count = bounded(eq['num-bands'], 1, 32, 'Band count');
  if (!Number.isInteger(count)) throw new Error('Invalid band count.');
  const bands: TEqBand[] = [];
  for (let i = 0; i < count; i++) {
    const key = `band${i}`;
    const b = record(left[key]);
    if (right) {
      const r = record(right[key]);
      for (const field of [
        'type',
        'mode',
        'slope',
        'solo',
        'mute',
        'gain',
        'frequency',
        'q'
      ])
        if (r[field] !== b[field])
          throw new Error('Different left/right filters are not supported.');
    }
    if (b.solo === true) throw new Error('Solo filters are not supported.');
    if (b.mute === true || b.type === 'Off') continue;
    const type =
      typeof b.type === 'string' && Object.hasOwn(easyTypes, b.type)
        ? easyTypes[b.type]
        : undefined;
    if (
      !type ||
      (b.mode !== 'APO (DR)' && b.mode !== 'RLC (BT)') ||
      (b.slope !== undefined && b.slope !== 'x1')
    )
      throw new Error(
        `Band ${i + 1}: unsupported EasyEffects filter, mode or slope.`
      );
    // EasyEffects filter implementations need not match Web Audio exactly.
    bands.push(
      validateBand({
        type,
        frequency: b.frequency,
        gain: b.gain ?? 0,
        q: b.q ?? Math.SQRT1_2
      })
    );
  }
  const preampDb =
    bounded(eq['input-gain'] ?? 0, -60, 12, 'Input gain') +
    bounded(eq['output-gain'] ?? 0, -60, 12, 'Output gain');
  return validateProfile({ name, bands, preampDb, autoHeadroom: true });
};
export const parseEqFile = (
  text: string,
  filename: string
): { profile: TEqProfile; note: string } => {
  if (text.length > EQ_PROFILE_LIMIT)
    throw new Error('Profile file is too large.');
  const name = filename.replace(/\.[^.]+$/, '').slice(0, 80) || 'Imported EQ';
  if (!text.trimStart().startsWith('{'))
    return {
      profile: parseApo(text, name),
      note: 'APO filters imported. Auto-headroom is enabled.'
    };
  const v = record(JSON.parse(text));
  if (v.format === 'vibekord-vocal-eq-v1')
    return {
      profile: validateProfile(v.profile),
      note: 'Vibekord profile imported.'
    };
  return {
    profile: parseEasyEffects(v, name),
    note: 'Only microphone EQ imported. EasyEffects filter responses may differ slightly; other effects were ignored.'
  };
};
export const exportNative = (p: TEqProfile) =>
  JSON.stringify(
    { format: 'vibekord-vocal-eq-v1', profile: validateProfile(p) },
    null,
    2
  );
const activeBands = (p: TEqProfile) =>
  p.bands.filter((b) => !hasGain(b.type) || b.gain !== 0);
const apoCode: Record<TEqType, string> = {
  peaking: 'PK',
  highpass: 'HPQ',
  lowpass: 'LPQ',
  lowshelf: 'LS',
  highshelf: 'HS',
  notch: 'NO'
};
export const exportApo = (p: TEqProfile) => {
  p = validateProfile(p);
  if (effectivePreamp(p) < -60)
    throw new Error(
      'Effective preamp is below the supported external export range (-60 dB). Use Vibekord JSON.'
    );
  return (
    [
      `# Vibekord microphone EQ — ${p.name.replace(/[\r\n]/g, ' ')}`,
      `Preamp: ${effectivePreamp(p).toFixed(4)} dB`,
      ...activeBands(p).map(
        (b, i) =>
          `Filter ${i + 1}: ON ${apoCode[b.type]} Fc ${b.frequency} Hz${hasGain(b.type) ? ` Gain ${b.gain} dB` : ''}${hasQ(b.type) ? ` Q ${b.q}` : ''}`
      )
    ].join('\n') + '\n'
  );
};
export const exportEasyEffects = (p: TEqProfile) => {
  p = validateProfile(p);
  if (effectivePreamp(p) < -60)
    throw new Error(
      'Effective preamp is below the supported external export range (-60 dB). Use Vibekord JSON.'
    );
  const labels: Record<TEqType, string> = {
    peaking: 'Bell',
    highpass: 'Hi-pass',
    lowpass: 'Lo-pass',
    lowshelf: 'Lo-shelf',
    highshelf: 'Hi-shelf',
    notch: 'Notch'
  };
  const bands = Object.fromEntries(
    p.bands.map((b, i) => [
      `band${i}`,
      {
        type: labels[b.type],
        mode: 'APO (DR)',
        slope: 'x1',
        solo: false,
        mute: false,
        gain: b.gain,
        frequency: b.frequency,
        q: hasQ(b.type) ? b.q : Math.SQRT1_2,
        width: 4
      }
    ])
  );
  return JSON.stringify(
    {
      input: {
        plugins_order: ['equalizer#0'],
        'equalizer#0': {
          bypass: false,
          'input-gain': effectivePreamp(p),
          'output-gain': 0,
          mode: 'IIR',
          'split-channels': false,
          balance: 0,
          'pitch-left': 0,
          'pitch-right': 0,
          'num-bands': p.bands.length,
          left: bands,
          right: bands
        }
      }
    },
    null,
    2
  );
};
// RBJ biquad transfer functions at the fixed 48 kHz processing rate.
const coefficients = (b: TEqBand) => {
  const w = (2 * Math.PI * b.frequency) / 48000,
    c = Math.cos(w),
    s = Math.sin(w),
    a = s / (2 * b.q),
    A = 10 ** (b.gain / 40);
  switch (b.type) {
    case 'peaking':
      return [1 + a * A, -2 * c, 1 - a * A, 1 + a / A, -2 * c, 1 - a / A];
    case 'highpass':
      return [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a];
    case 'lowpass':
      return [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a];
    case 'notch':
      return [1, -2 * c, 1, 1 + a, -2 * c, 1 - a];
    case 'lowshelf': {
      const k = Math.sqrt(2 * A) * s;
      return [
        A * (A + 1 - (A - 1) * c + k),
        2 * A * (A - 1 - (A + 1) * c),
        A * (A + 1 - (A - 1) * c - k),
        A + 1 + (A - 1) * c + k,
        -2 * (A - 1 + (A + 1) * c),
        A + 1 + (A - 1) * c - k
      ];
    }
    case 'highshelf': {
      const k = Math.sqrt(2 * A) * s;
      return [
        A * (A + 1 + (A - 1) * c + k),
        -2 * A * (A - 1 + (A + 1) * c),
        A * (A + 1 + (A - 1) * c - k),
        A + 1 - (A - 1) * c + k,
        2 * (A - 1 - (A + 1) * c),
        A + 1 - (A - 1) * c - k
      ];
    }
  }
};
export const eqCurve = (bands: TEqBand[], frequencies: number[]) => {
  const cs = bands.map(coefficients);
  return frequencies.map((f) => {
    const w = (2 * Math.PI * f) / 48000,
      c = Math.cos(w),
      s = Math.sin(w),
      c2 = Math.cos(2 * w),
      s2 = Math.sin(2 * w);
    return cs.reduce((sum, v) => {
      const [b0, b1, b2, a0, a1, a2] = v as [
        number,
        number,
        number,
        number,
        number,
        number
      ];
      const numerator = Math.hypot(b0 + b1 * c + b2 * c2, b1 * s + b2 * s2),
        denominator = Math.hypot(a0 + a1 * c + a2 * c2, a1 * s + a2 * s2);
      return (
        sum +
        20 *
          Math.log10(Math.max(1e-12, numerator / Math.max(1e-12, denominator)))
      );
    }, 0);
  });
};
export const logFrequencies = (count: number) =>
  Array.from({ length: count }, (_, i) => 20 * 1000 ** (i / (count - 1)));
// Conservative frequency-domain bound (not a time-domain clipping guarantee).
export const effectivePreamp = (
  p: Pick<TEqProfile, 'bands' | 'preampDb' | 'autoHeadroom'>
) => {
  if (!p.autoHeadroom) return p.preampDb;
  const boost = p.bands.reduce((sum, b) => {
    if (hasGain(b.type)) return sum + Math.max(0, b.gain);
    if ((b.type === 'highpass' || b.type === 'lowpass') && b.q > Math.SQRT1_2)
      return sum + 20 * Math.log10(b.q / Math.sqrt(1 - 1 / (4 * b.q * b.q)));
    return sum;
  }, 0);
  return Math.min(p.preampDb, boost > 0 ? -boost - 0.5 : 0);
};
