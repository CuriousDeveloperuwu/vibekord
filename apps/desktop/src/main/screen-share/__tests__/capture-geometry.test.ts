import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { parseCaptureGeometry } from '../capture-geometry';

test('parses only fixed native capture geometry markers', () => {
  assert.deepEqual(parseCaptureGeometry('source-size\t3840x2160'), {
    kind: 'source-size',
    width: 3840,
    height: 2160
  });
  assert.deepEqual(parseCaptureGeometry('output-size\t1920x1080'), {
    kind: 'output-size',
    width: 1920,
    height: 1080
  });
});

test('rejects malformed, arbitrary or oversized native output', () => {
  for (const line of [
    'source-size\t0x1080',
    'source-size\t-1x1080',
    'output-size\t100000x1080',
    'output-size\t1920x1080 trailing',
    'output-size\t1920x1080\nsecret',
    'source-name\tprivate window',
    'managed\tprogress\t1\t2\t3'
  ]) {
    assert.equal(parseCaptureGeometry(line), undefined);
  }
});
