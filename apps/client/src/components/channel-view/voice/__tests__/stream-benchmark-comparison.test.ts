import { describe, expect, test } from 'bun:test';
import { engineName, fmt, median } from '../stream-benchmark-comparison';

describe('stream benchmark comparison', () => {
  test('ignores unknown measurements without mutating the inputs', () => {
    const values = [8, null, 2, 4];

    expect(median(values)).toBe(4);
    expect(values).toEqual([8, null, 2, 4]);
    expect(median([null, 8, 2])).toBe(5);
    expect(median([null])).toBeNull();
    expect(median([])).toBeNull();
    expect(median([0])).toBe(0);
  });

  test('preserves unknown measurement and engine display labels', () => {
    expect(fmt(null)).toBe('—');
    expect(fmt(0)).toBe('0.0');
    expect(fmt(1.234, 2)).toBe('1.23');
    expect(engineName('obs')).toBe('Native OBS');
    expect(engineName('chromium')).toBe('Chromium');
  });
});
