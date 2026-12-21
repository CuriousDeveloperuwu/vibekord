export const presentationModes = ['off', 'nis', 'fsr', 'cas'] as const;
export const cropRatios = [
  'original',
  '16:9',
  '9:16',
  '21:9',
  '4:3',
  '1:1'
] as const;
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
  '9:16': 9 / 16,
  '21:9': 21 / 9,
  '4:3': 4 / 3,
  '1:1': 1
};

const validSize = (size: TSize | null | undefined): size is TSize =>
  !!size &&
  Number.isSafeInteger(size.width) &&
  Number.isSafeInteger(size.height) &&
  size.width > 0 &&
  size.height > 0 &&
  size.width <= 32768 &&
  size.height <= 32768;

const cropAspect = (
  { width, height }: TSize,
  aspect: number,
  x: number,
  y: number
): TCrop => {
  const cropWidth = Math.max(1, Math.min(width, Math.round(height * aspect)));
  const cropHeight = Math.max(1, Math.min(height, Math.round(width / aspect)));

  return {
    width: cropWidth,
    height: cropHeight,
    left: Math.round(((width - cropWidth) * x) / 100),
    top: Math.round(((height - cropHeight) * y) / 100)
  };
};

const fullFrame = ({ width, height }: TSize): TCrop => ({
  width,
  height,
  left: 0,
  top: 0
});

// The source measures the original content, not the fixed encoder canvas.
// Metadata beats a legacy manual black-bar override. Removing encoder padding
// is not an opt-in crop: it restores the original content without losing pixels.
export const getContentFrame = (
  source: TSize,
  prefs: TPresentationPreferences,
  contentSize?: TSize | null
): TCrop | null => {
  if (!validSize(source)) return null;
  if (validSize(contentSize))
    return cropAspect(source, contentSize.width / contentSize.height, 50, 50);
  if (prefs.contentRatio !== 'original')
    return cropAspect(source, aspects[prefs.contentRatio], 50, 50);
  return fullFrame(source);
};

// Common ultrawide sizes (3440x1440, 2560x1080) differ slightly from the
// nominal 21:9 ratio. Do not shave pixels off an already matching source.
const needsTargetCrop = (content: TSize, ratio: TCropRatio) =>
  ratio !== 'original' &&
  Math.abs(content.width / content.height / aspects[ratio] - 1) > 0.03;

export const isTargetCropActive = (
  source: TSize,
  prefs: TPresentationPreferences,
  contentSize?: TSize | null
) => {
  const content = getContentFrame(source, prefs, contentSize);
  return !!content && needsTargetCrop(content, prefs.ratio);
};

export const getCrop = (
  source: TSize,
  prefs: TPresentationPreferences,
  contentSize?: TSize | null
): TCrop | null => {
  const content = getContentFrame(source, prefs, contentSize);
  if (!content) return null;
  // Only derive active cropping. Never rewrite the saved target when a
  // source happens to match it, or enable cropping after a manual reset.
  if (prefs.ratio === 'original' || !needsTargetCrop(content, prefs.ratio))
    return content;
  const crop = cropAspect(content, aspects[prefs.ratio], prefs.x, prefs.y);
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
  maxTextureSize: number,
  pixelBudget = 3840 * 2160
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
    Math.sqrt(pixelBudget / (desired.width * desired.height))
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
