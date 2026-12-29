import { describe, expect, test } from 'bun:test';
import config from '../../../electron.vite.config';

describe('build config', () => {
  test('should leave the optional parts of ws out of the bundle', () => {
    // as an empty module in the bundle they break every message above 48 bytes
    expect(config).toMatchObject({
      main: {
        build: {
          rollupOptions: {
            external: expect.arrayContaining(['bufferutil', 'utf-8-validate'])
          }
        }
      }
    });
  });
});
