import { expect, test } from 'bun:test';
import {
  clipFilename,
  initialTrim,
  moveTrim,
  normalizeClipTitle
} from '../clip-editor-model';
import { createReplaySlots, MAX_ACTIVE_HIGHLIGHTS } from '../replay-slots';

test('initial clip is the last 30 seconds or the available history', () => {
  expect(initialTrim(300_000)).toEqual({ startMs: 270_000, endMs: 300_000 });
  expect(initialTrim(10_000)).toEqual({ startMs: 0, endMs: 10_000 });
});

test('dragging either boundary keeps the selection within one minute and history', () => {
  const trim = initialTrim(300_000);
  expect(moveTrim(trim, 'start', 10_000, 300_000)).toEqual({
    startMs: 10_000,
    endMs: 70_000
  });
  expect(
    moveTrim({ startMs: 0, endMs: 10_000 }, 'end', 260_000, 300_000)
  ).toEqual({ startMs: 200_000, endMs: 260_000 });
  expect(moveTrim(trim, 'start', 500_000, 300_000)).toEqual({
    startMs: 299_000,
    endMs: 300_000
  });
  expect(moveTrim(trim, 'end', -100, 300_000)).toEqual({
    startMs: 0,
    endMs: 1000
  });
  expect(moveTrim(trim, 'start', NaN, 300_000)).toEqual(trim);
});

test('clip titles become safe filenames while preserving Unicode', () => {
  expect(clipFilename(' 世界 / Path:of Exile ', 42)).toBe(
    'Vibekord-世界 _ Path_of Exile.webm'
  );
  expect(clipFilename('', 42)).toBe('Vibekord-highlight-42.webm');
  expect(clipFilename('..', 42)).toBe('Vibekord-highlight-42.webm');
  expect(normalizeClipTitle('a'.repeat(200)).length).toBe(80);
});

test('five recorders may hold slots and a sixth waits for a release', () => {
  const slots = createReplaySlots();
  const releases = Array.from({ length: MAX_ACTIVE_HIGHLIGHTS }, () =>
    slots.acquire()
  );
  for (const release of releases) expect(release).toBeDefined();
  expect(slots.hasCapacity()).toBe(false);
  expect(slots.acquire()).toBeUndefined();
  releases[2]!();
  const replacement = slots.acquire();
  expect(replacement).toBeDefined();
  releases[2]!();
  expect(slots.hasCapacity()).toBe(false);
  replacement!();
  expect(slots.hasCapacity()).toBe(true);
});
