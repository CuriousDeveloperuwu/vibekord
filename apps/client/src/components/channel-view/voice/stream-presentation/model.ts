export const presentationModes = ['off', 'nis', 'fsr', 'cas'] as const;
export const cropRatios = ['original', '16:9', '21:9', '4:3', '1:1'] as const;
export type TPresentationMode = (typeof presentationModes)[number];
export type TCropRatio = (typeof cropRatios)[number];

export type TPresentationPreferences = {
  mode: TPresentationMode;
  sharpness: number;
  ratio: TCropRatio;
  contentRatio: TCropRatio;
  x: number;
  y: number;
};

export type TSize = { width: number; height: number };
export type TCrop = TSize & { left: number; top: number };

export const defaultPresentation: TPresentationPreferences = {
  mode: 'off',
  sharpness: 30,
  ratio: 'original',
  contentRatio: 'original',
  x: 50,
  y: 50
};

const percent = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, Math.round(value)))
    : fallback;

export const normalizePresentation = (
  value: unknown
): TPresentationPreferences => {
  if (!value || typeof value !== 'object') return { ...defaultPresentation };
  const entry = value as Partial<TPresentationPreferences>;
  return {
    mode:
      entry.mode && presentationModes.includes(entry.mode) ? entry.mode : 'off',
    sharpness: percent(entry.sharpness, 30),
    ratio:
      entry.ratio && cropRatios.includes(entry.ratio)
        ? entry.ratio
        : 'original',
    contentRatio:
      entry.contentRatio && cropRatios.includes(entry.contentRatio)
        ? entry.contentRatio
        : 'original',
    x: percent(entry.x, 50),
    y: percent(entry.y, 50)
  };
};

const aspects: Record<Exclude<TCropRatio, 'original'>, number> = {
  '16:9': 16 / 9,
  '21:9': 21 / 9,
  '4:3': 4 / 3,
  '1:1': 1
};

const cropInside = (
  { width, height }: TSize,
  ratio: TCropRatio,
  x: number,
  y: number
): TCrop => {
  if (ratio === 'original') return { width, height, left: 0, top: 0 };

  const aspect = aspects[ratio];
  const cropWidth = Math.max(1, Math.min(width, Math.round(height * aspect)));
  const cropHeight = Math.max(1, Math.min(height, Math.round(width / aspect)));

  return {
    width: cropWidth,
    height: cropHeight,
    left: Math.round(((width - cropWidth) * x) / 100),
    top: Math.round(((height - cropHeight) * y) / 100)
  };
};

export const getCrop = (
  source: TSize,
  prefs: TPresentationPreferences
): TCrop | null => {
  const { width, height } = source;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    return null;
  }

  // native OBS may already have fitted the content into a fixed encoder frame.
  // remove known centered bars before applying the viewer's output crop.
  const content = cropInside(source, prefs.contentRatio, 50, 50);
  const crop = cropInside(content, prefs.ratio, prefs.x, prefs.y);
  return {
    ...crop,
    left: content.left + crop.left,
    top: content.top + crop.top
  };
};

export const fitInside = (source: TSize, bounds: TSize): TSize => {
  const scale = Math.min(
    bounds.width / source.width,
    bounds.height / source.height
  );
  return { width: source.width * scale, height: source.height * scale };
};

// scale the full decoded frame uniformly, then clip it to the crop viewport.
export const getCropLayout = (
  source: TSize,
  crop: TCrop,
  bounds: TSize
): { frame: TSize; video: TCrop } => {
  const scale = Math.min(
    bounds.width / crop.width,
    bounds.height / crop.height
  );
  return {
    frame: { width: crop.width * scale, height: crop.height * scale },
    video: {
      width: source.width * scale,
      height: source.height * scale,
      left: 0 - crop.left * scale,
      top: 0 - crop.top * scale
    }
  };
};

// cap processing at 2x the crop and 4K-class pixel count, never allocate
// zoom-sized unbounded framebuffers. CSS handles any remaining magnification.
export const getRenderSize = (
  crop: TSize,
  display: TSize,
  dpr: number,
  zoom: number,
  maxTextureSize: number
): TSize => {
  const desired = fitInside(crop, {
    width: display.width * dpr * zoom,
    height: display.height * dpr * zoom
  });
  const scale = Math.min(
    1,
    (2 * crop.width) / desired.width,
    (2 * crop.height) / desired.height,
    maxTextureSize / desired.width,
    maxTextureSize / desired.height,
    Math.sqrt((3840 * 2160) / (desired.width * desired.height))
  );
  return {
    width: Math.max(1, Math.floor(desired.width * scale)),
    height: Math.max(1, Math.floor(desired.height * scale))
  };
};

export const needsUpscale = (source: TSize, target: TSize) =>
  target.width >= source.width &&
  target.height >= source.height &&
  (target.width > source.width || target.height > source.height);

export type TPresentationPass = 'bilinear' | 'nis' | 'easu' | 'rcas' | 'cas';

export const getPassPlan = (
  crop: TSize,
  target: TSize,
  prefs: TPresentationPreferences
): TPresentationPass[] => {
  const upscale = needsUpscale(crop, target);
  const sameSize = crop.width === target.width && crop.height === target.height;
  if (prefs.mode === 'nis' && (upscale || sameSize)) return ['nis'];

  const first = prefs.mode === 'fsr' && upscale ? 'easu' : 'bilinear';
  if (!prefs.sharpness || prefs.mode === 'off') return [first];
  if (prefs.mode === 'fsr') return sameSize ? ['rcas'] : [first, 'rcas'];
  if (prefs.mode === 'nis') return [first, 'nis'];
  return sameSize ? ['cas'] : [first, 'cas'];
};
