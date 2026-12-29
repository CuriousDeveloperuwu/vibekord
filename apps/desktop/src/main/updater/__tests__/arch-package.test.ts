import { afterEach, beforeEach, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  installArchPackage,
  InstallDismissedError,
  startAfterExit
} from '../arch-package';

// the fake programs are shell scripts
const linuxTest = test.skipIf(process.platform !== 'linux');

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'vibekord-arch-'));
});

afterEach(() => rm(directory, { recursive: true, force: true }));

const script = async (body: string) => {
  const path = join(directory, 'fake');
  await writeFile(path, `#!/bin/sh\n${body}\n`);
  await chmod(path, 0o755);
  return path;
};

linuxTest('installs exactly the given package with pacman', async () => {
  const log = join(directory, 'args');
  const pkexec = await script(`printf '%s\\n' "$@" > '${log}'`);

  await installArchPackage('/tmp/a package.pkg.tar.zst', pkexec);

  expect((await readFile(log, 'utf8')).trim().split('\n')).toEqual([
    '/usr/bin/pacman',
    '-U',
    '--noconfirm',
    '--',
    '/tmp/a package.pkg.tar.zst'
  ]);
});

linuxTest(
  'tells a closed password dialog from a failed installation',
  async () => {
    const dismissed = await script('exit 126');
    await expect(installArchPackage('/a', dismissed)).rejects.toBeInstanceOf(
      InstallDismissedError
    );

    const failed = await script('echo "missing dependency" >&2; exit 1');
    await expect(installArchPackage('/a', failed)).rejects.toThrow(
      'pacman exited with 1: missing dependency'
    );
  }
);

linuxTest(
  'starts the new version only after the old one has quit',
  async () => {
    const log = join(directory, 'started');
    const app = await script(`echo "$1" > '${log}'`);
    const old = spawn('sleep', ['30']);

    startAfterExit(old.pid!, ['--flag'], app);
    await Bun.sleep(500);
    expect(await Bun.file(log).exists()).toBe(false);

    old.kill();
    for (let i = 0; i < 40 && !(await Bun.file(log).exists()); i++)
      await Bun.sleep(50);
    await Bun.sleep(50);
    expect((await readFile(log, 'utf8')).trim()).toBe('--flag');
  }
);
