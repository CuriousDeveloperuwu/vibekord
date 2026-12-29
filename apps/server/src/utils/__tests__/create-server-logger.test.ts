import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';
import { transports } from 'winston';
import { createServerLogger } from '../create-server-logger';

describe('createServerLogger', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'server-logger-'));
  });

  afterEach(() => rm(folder, { recursive: true, force: true }));

  const write = async (isDebug: boolean) => {
    const logger = createServerLogger(folder, isDebug);
    const output = logger.transports.find(
      (transport) => transport instanceof transports.Console
    );
    const files = logger.transports.filter(
      (transport) => transport instanceof transports.File
    );
    const written = files.map(
      (file) => new Promise((resolve) => file.once('finish', resolve))
    );

    // the level is what counts, the test output stays clean
    output!.silent = true;

    logger.debug('a detail');
    logger.info('%s joined', 'somebody');
    logger.error('a failure');
    logger.end();
    await Promise.all(written);

    const read = async (name: string) => {
      const content = await readFile(path.join(folder, name), 'utf8');

      return content
        .trim()
        .split('\n')
        .map((line) => line.replace(/^\S+ \S+ /, ''));
    };

    return {
      consoleLevel: output!.level,
      combined: await read('combined.log'),
      error: await read('error.log'),
      diagnostics: await read('diagnostics.log')
    };
  };

  test('should keep details out of the normal log, but not lose them', async () => {
    const logs = await write(false);

    expect(logs).toEqual({
      consoleLevel: 'info',
      combined: ['INFO: somebody joined', 'ERROR: a failure'],
      error: ['ERROR: a failure'],
      diagnostics: [
        'DEBUG: a detail',
        'INFO: somebody joined',
        'ERROR: a failure'
      ]
    });
  });

  test('should show details everywhere in debug mode', async () => {
    const { consoleLevel, combined, diagnostics } = await write(true);

    expect(consoleLevel).toBe('debug');
    expect(combined).toContain('DEBUG: a detail');
    expect(diagnostics).toContain('DEBUG: a detail');
  });
});
