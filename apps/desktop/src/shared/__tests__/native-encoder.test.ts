import { describe, expect, test } from 'bun:test';
import {
  isNativeEncoderSelection,
  matchesNativeEncoder,
  NATIVE_ENCODER_BACKENDS,
  parseNativeEncoderFps,
  parseNativeEncoderProbe
} from '../native-encoder';

const output = [
  'libobs\t32.0.0',
  'hardware-probe\th264\tnvenc\tusable',
  'hardware-probe\th264\tqsv\tfailed',
  'hardware-probe\th264\tvaapi\tusable',
  'hardware-probe\th264\tamf\tunavailable',
  'shutdown\tok',
  'hardware-probe\tok',
  ''
].join('\n');

describe('native encoder selection and probe protocol', () => {
  test('only accepts the fixed hardware backends and auto', () => {
    for (const backend of ['auto', ...NATIVE_ENCODER_BACKENDS]) {
      expect(isNativeEncoderSelection(backend)).toBe(true);
    }
    for (const invalid of ['software', 'NVENC', '', 'h265', null, 0, {}]) {
      expect(isNativeEncoderSelection(invalid)).toBe(false);
    }
  });
  test('auto permits known hardware only and explicit selection never substitutes', () => {
    for (const backend of NATIVE_ENCODER_BACKENDS) {
      expect(matchesNativeEncoder('auto', backend)).toBe(true);
      for (const other of NATIVE_ENCODER_BACKENDS) {
        expect(matchesNativeEncoder(backend, other)).toBe(backend === other);
      }
    }
    expect(matchesNativeEncoder('auto', undefined)).toBe(false);
    expect(matchesNativeEncoder('auto', 'software')).toBe(false);
  });
  test('preserves usable, failed and unavailable outcomes', () => {
    expect(parseNativeEncoderProbe(output, 'h264')).toEqual({
      nvenc: 'usable',
      qsv: 'failed',
      vaapi: 'usable',
      amf: 'unavailable'
    });
  });
  test('accepts AV1 and CRLF output without changing the backend inventory', () => {
    expect(
      parseNativeEncoderProbe(
        output.replaceAll('h264', 'av1').replaceAll('\n', '\r\n'),
        'av1'
      )?.qsv
    ).toBe('failed');
  });
  test('rejects missing completion and partial inventory', () => {
    expect(
      parseNativeEncoderProbe(
        output.replace('hardware-probe\tok\n', ''),
        'h264'
      )
    ).toBeNull();
    expect(
      parseNativeEncoderProbe(
        output.replace('hardware-probe\th264\tamf\tunavailable\n', ''),
        'h264'
      )
    ).toBeNull();
    expect(
      parseNativeEncoderProbe(output.replace('shutdown\tok\n', ''), 'h264')
    ).toBeNull();
  });
  test('rejects duplicate, unknown and mismatched fields', () => {
    expect(
      parseNativeEncoderProbe(output.replace('\tqsv\t', '\tnvenc\t'), 'h264')
    ).toBeNull();
    expect(
      parseNativeEncoderProbe(output.replace('\tqsv\t', '\tsoftware\t'), 'h264')
    ).toBeNull();
    expect(
      parseNativeEncoderProbe(output.replace('\tfailed', '\tmaybe'), 'h264')
    ).toBeNull();
    expect(
      parseNativeEncoderProbe(
        output.replace('\tusable', '\tusable\textra'),
        'h264'
      )
    ).toBeNull();
    expect(parseNativeEncoderProbe(output, 'av1')).toBeNull();
  });
  test('rejects additional status records after shutdown', () => {
    expect(
      parseNativeEncoderProbe(
        output + 'hardware-probe\th264\tnvenc\tusable\n',
        'h264'
      )
    ).toBeNull();
    expect(
      parseNativeEncoderProbe(output + 'hardware-probe\tok\n', 'h264')
    ).toBeNull();
  });
});

test('benchmarks report only valid measurements from encoders that worked', () => {
  const results = parseNativeEncoderProbe(output, 'h264');
  if (!results) throw new Error('Expected valid encoder results');
  const metrics = [
    'encoder-fps\th264\tnvenc\t58',
    'encoder-fps\th264\tqsv\t54',
    'encoder-fps\tav1\tvaapi\t57',
    'encoder-fps\th264\tvaapi\t999'
  ].join('\n');

  expect(parseNativeEncoderFps(metrics, 'h264', results)).toEqual({
    nvenc: 58
  });
});
