import { expect, test } from 'bun:test';
import { createMediaStatsReader } from '../media-stats-reader';

test('coalesces reads by media object and retries after a failed read', async () => {
  const media = {};
  let reads = 0;
  const read = createMediaStatsReader<object, number>(async () => {
    reads++;
    if (reads === 1) throw new Error('sample unavailable');
    return reads;
  });
  const first = read(media);
  expect(read(media)).toBe(first);
  await expect(first).rejects.toThrow('sample unavailable');
  const second = read(media);
  expect(read(media)).toBe(second);
  expect(await second).toBe(2);
  expect(read(media)).toBe(second);
  expect(await read({})).toBe(3);
});
