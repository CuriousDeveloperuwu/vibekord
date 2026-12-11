import { describe, expect, test } from 'bun:test';
import {
  classifyVideoAcceleration,
  meanFrameTimeMs
} from '../video-acceleration';

describe('video acceleration reports', () => {
  test('recognizes explicit implementations', () => {
    expect(classifyVideoAcceleration('VaapiVideoDecoder', true)).toBe(
      'hardware-reported'
    );
    expect(classifyVideoAcceleration('OpenH264', false)).toBe(
      'software-reported'
    );
    expect(classifyVideoAcceleration('libvpx', undefined)).toBe(
      'software-reported'
    );
  });
  test('does not present generic wrappers or power hints as GPU proof', () => {
    expect(classifyVideoAcceleration('ExternalDecoder', true)).toBe('unknown');
    expect(classifyVideoAcceleration(undefined, true)).toBe('unknown');
    expect(
      classifyVideoAcceleration('VaapiVideoDecoder (FFmpeg fallback)', true)
    ).toBe('unknown');
    expect(classifyVideoAcceleration('VaapiVideoDecoder', false)).toBe(
      'unknown'
    );
    expect(classifyVideoAcceleration('OpenH264', true)).toBe('unknown');
  });
  test('computes a cumulative frame processing time only with valid counters', () => {
    expect(meanFrameTimeMs(1.2, 60)).toBe(20);
    expect(meanFrameTimeMs(0, 0)).toBeUndefined();
    expect(meanFrameTimeMs(undefined, 20)).toBeUndefined();
    expect(meanFrameTimeMs(Infinity, 20)).toBeUndefined();
  });
});
