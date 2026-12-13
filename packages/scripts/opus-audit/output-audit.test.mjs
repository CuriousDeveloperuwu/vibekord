import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeOutput, createFixture, readPcm16 } from './output-audit.mjs';

const pcm = mode => Buffer.from(createFixture(mode));
const modify = (mode, map) => {
  const b = pcm(mode), info = readPcm16(b);
  // makeWav has a canonical 44-byte PCM16 header.
  for (let frame = 0; frame < info.frames; frame++) {
    const samples = Array.from({ length: info.channels }, (_, c) =>
      b.readInt16LE(44 + (frame * info.channels + c) * 2));
    map(samples, frame).forEach((value, c) =>
      b.writeInt16LE(value, 44 + (frame * info.channels + c) * 2));
  }
  return b;
};

test('canonical generated fixtures pass their channel expectations', () => {
  assert.equal(analyzeOutput(pcm('mono'), 'mono').result, 'pass');
  assert.equal(analyzeOutput(pcm('stereo'), 'stereo').result, 'pass');
});
test('alternate mono tone identifies the new capture source', () => {
  const result = analyzeOutput(pcm('mono-1000'), 'mono-1000');
  assert.equal(result.result, 'pass');
  assert.ok(result.levels.left1000 > result.levels.left500 + 15);
  assert.equal(analyzeOutput(pcm('mono-1000'), 'mono').result, 'fail');
  assert.equal(analyzeOutput(pcm('mono'), 'mono-1000').result, 'fail');
});
test('mono recording is inconclusive for stereo', () => {
  assert.equal(analyzeOutput(pcm('mono'), 'stereo').result, 'inconclusive');
});
test('folded, reversed and one-sided stereo fail', () => {
  for (const map of [([l, r]) => [(l+r)>>1, (l+r)>>1], ([l, r]) => [r,l], ([l]) => [l,0]]) {
    assert.equal(analyzeOutput(modify('stereo', map), 'stereo').result, 'fail');
  }
});
test('silence passes, tone and non-fixture leakage fail', () => {
  assert.equal(analyzeOutput(modify('mono', () => [0]), 'silence').result, 'pass');
  assert.equal(analyzeOutput(pcm('mono'), 'silence').result, 'fail');
  const leak = modify('mono', (_, i) => [Math.round(1000 * Math.sin(2*Math.PI*1800*i/48000))]);
  assert.equal(analyzeOutput(leak, 'silence').result, 'fail');
});
test('isolated mute-phase transient fails peak gate', () => {
  const leak = modify('mono', (_, i) => [i === 96000 ? 2000 : 0]);
  assert.equal(analyzeOutput(leak, 'silence').result, 'fail');
});
test('incomplete and non-PCM files rejected', () => {
  const b = pcm('mono');
  assert.throws(() => readPcm16(b.subarray(0, -2)), /RIFF/);
  b.writeUInt16LE(3, 20);
  assert.throws(() => readPcm16(b), /PCM16/);
});
test('short valid recording is inconclusive', () => {
  const b = pcm('mono').subarray(0, 44 + 48000*2);
  b.writeUInt32LE(b.length - 8, 4); b.writeUInt32LE(b.length - 44, 40);
  assert.equal(analyzeOutput(b, 'mono').result, 'inconclusive');
});
test('RIFF metadata chunks with odd padding are supported', () => {
  const b = pcm('mono');
  const chunk = Buffer.from([74,85,78,75,1,0,0,0,42,0]);
  const decorated = Buffer.concat([b.subarray(0,36),chunk,b.subarray(36)]);
  decorated.writeUInt32LE(decorated.length-8,4);
  assert.equal(readPcm16(decorated).frames, readPcm16(b).frames);
});
