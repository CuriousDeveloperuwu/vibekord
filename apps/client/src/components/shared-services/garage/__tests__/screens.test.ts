import { describe, expect, test } from 'bun:test';
import { getScreenMatrix, SCREENS } from '../screens';

const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
] as const;

describe('getScreenMatrix', () => {
  test('should map the corners of every screen to those of the game', () => {
    for (const screen of SCREENS) {
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0] =
        getScreenMatrix(screen);

      screen.corners.forEach(([x, y], index) => {
        const divisor = g * x + h * y + i;
        const [u, v] = CORNERS[index] ?? [];

        expect((a * x + b * y + c) / divisor).toBeCloseTo(u ?? NaN, 5);
        expect((d * x + e * y + f) / divisor).toBeCloseTo(v ?? NaN, 5);
      });
    }
  });
});
