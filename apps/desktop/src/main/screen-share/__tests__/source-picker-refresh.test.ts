import { test } from 'bun:test';
import type { DesktopCapturerSource } from 'electron';
import assert from 'node:assert/strict';
import { createSourcePickerRefresh } from '../source-picker-refresh';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const source = (id: string, name: string, thumbnail: object) =>
  ({ id, name, display_id: '', thumbnail }) as unknown as DesktopCapturerSource;

test('window discovery stays live while native scans and thumbnails are throttled', async () => {
  let now = 0;
  let calls = 0;
  const full: boolean[] = [];
  const preview = {};
  const empty = {};
  let names = ['Old'];
  let resolveNative!: (value: string[]) => void;
  const refresh = createSourcePickerRefresh(
    async (withThumbnails) => {
      full.push(withThumbnails);
      return names.map((name, i) =>
        source('window:' + i, name, withThumbnails ? preview : empty)
      );
    },
    () => {
      calls++;
      return new Promise<string[]>((resolve) => {
        resolveNative = resolve;
      });
    },
    () => now,
    6000
  );
  assert.equal((await refresh()).sources[0].thumbnail, preview);
  now = 1500;
  names = ['Old', 'New'];
  const second = await refresh();
  assert.equal(second.sources.length, 2);
  assert.equal(second.sources[0].thumbnail, preview);
  assert.equal(second.sources[1].thumbnail, empty);
  assert.equal(calls, 1);
  // A slow native scan does not delay source changes or overlap.
  now = 7500;
  await refresh();
  assert.equal(calls, 1);
  resolveNative(['League']);
  await tick();
  now = 9000;
  names = ['Renamed'];
  const fourth = await refresh();
  assert.equal(fourth.sources[0].thumbnail, empty);
  assert.deepEqual(fourth.native, ['League']);
  now = 10500;
  names = ['Renamed', 'New'];
  assert.equal((await refresh()).sources[1].thumbnail, empty);
  now = 13500;
  assert.equal((await refresh()).sources[1].thumbnail, preview);
  await tick();
  assert.equal(calls, 2);
  resolveNative([]);
  assert.deepEqual(full, [true, false, true, false, false, true]);
});
