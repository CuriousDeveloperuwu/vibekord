// The saved bitrate is always an integer in kbit/s. A zero server cap means unlimited.
export const STREAM_MAX_BITRATE_KBPS = 100000;
export const STREAM_MAX_FPS = 240;
export const streamBitrateBounds = (
  serverBitsPerSecond?: number | null,
  native = false
) => {
  const cap =
    Number.isFinite(serverBitsPerSecond) && (serverBitsPerSecond ?? 0) > 0
      ? Math.max(1, Math.floor(serverBitsPerSecond! / 1000))
      : STREAM_MAX_BITRATE_KBPS;
  const rawMax = Math.min(STREAM_MAX_BITRATE_KBPS, cap);
  const max = rawMax < 100 ? rawMax : Math.floor(rawMax / 100) * 100;
  const min = native ? 500 : 100;
  return { min: Math.min(min, max), max, supported: !native || max >= min };
};
export const clampStreamBitrate = (
  value: number,
  serverBitsPerSecond?: number | null,
  native = false
) => {
  const { min, max } = streamBitrateBounds(serverBitsPerSecond, native);
  return snapStreamNumber(Number.isFinite(value) ? value : 6000, min, max, 100);
};

// Parse human-entered values independently of the OS/browser locale. Do not treat
// punctuation as a thousands separator, accept exponent notation or parse a prefix.
export const parseStreamNumber = (
  raw: string,
  decimal: boolean
): number | undefined => {
  const text = raw.trim();
  const valid = decimal
    ? /^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text)
    : /^\d+$/.test(text);
  if (!valid) return undefined;
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : undefined;
};
export const snapStreamNumber = (
  value: number,
  min: number,
  max: number,
  step: number
) => Math.min(max, Math.max(min, Math.round(value / step) * step));
