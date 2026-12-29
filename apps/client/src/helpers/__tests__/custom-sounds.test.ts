import { describe, expect, test } from 'bun:test';
import {
  customSoundGain,
  soundVolume,
  validSoundDuration,
  validSoundSize
} from '../custom-sounds';

describe('custom notification sounds', () => {
  test('bounds file size and rejects empty files', () => {
    expect(validSoundSize(0)).toBe(false);
    expect(validSoundSize(2 * 1024 * 1024)).toBe(true);
    expect(validSoundSize(2 * 1024 * 1024 + 1)).toBe(false);
  });

  test('bounds duration and rejects indefinite or invalid media', () => {
    expect(validSoundDuration(Infinity)).toBe(false);
    expect(validSoundDuration(NaN)).toBe(false);
    expect(validSoundDuration(0)).toBe(false);
    expect(validSoundDuration(10)).toBe(true);
    expect(validSoundDuration(10.01)).toBe(false);
  });

  test('keeps the volume in range and plays older sounds as before', () => {
    expect(soundVolume(undefined)).toBe(100);
    expect(soundVolume(NaN)).toBe(100);
    expect(soundVolume(0)).toBe(0);
    expect(soundVolume(35)).toBe(35);
    expect(soundVolume(500)).toBe(200);
    expect(soundVolume(-1)).toBe(0);
  });

  test('limits peak across both channels without amplifying quiet sounds', () => {
    const buffer = (...channels: number[][]) => ({
      numberOfChannels: channels.length,
      getChannelData: (index: number) => Float32Array.from(channels[index])
    });
    expect(customSoundGain(buffer([0.1], [-1]))).toBe(0.3);
    expect(customSoundGain(buffer([0.1], [-0.2]))).toBe(1);
  });
});
