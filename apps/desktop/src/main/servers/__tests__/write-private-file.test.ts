import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writePrivateFile } from '../write-private-file';

const withDir = (run: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), 'vibekord-private-store-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('creates and atomically replaces a store with private POSIX permissions', () => {
  withDir((dir) => {
    const parent = join(dir, 'nested');
    const file = join(parent, 'servers.json');
    writePrivateFile(file, '{"first":true}');
    writePrivateFile(file, '{"second":true}');
    assert.equal(readFileSync(file, 'utf8'), '{"second":true}');
    assert.deepEqual(readdirSync(parent), ['servers.json']);
    if (process.platform !== 'win32') {
      assert.equal(statSync(parent).mode & 0o077, 0);
      assert.equal(statSync(file).mode & 0o077, 0);
    }
  });
});

test('does not reuse or delete an old predictable temporary file', () => {
  withDir((dir) => {
    const file = join(dir, 'servers.json');
    const oldTemp = `${file}.tmp`;
    writeFileSync(oldTemp, 'keep this');
    writePrivateFile(file, '{}');
    assert.equal(readFileSync(oldTemp, 'utf8'), 'keep this');
  });
});

test('does not follow a predictable temporary symlink on POSIX', () => {
  if (process.platform === 'win32') return;
  withDir((dir) => {
    const file = join(dir, 'servers.json');
    const other = join(dir, 'other.json');
    writeFileSync(other, 'untouched');
    symlinkSync(other, `${file}.tmp`);
    writePrivateFile(file, '{}');
    assert.equal(readFileSync(other, 'utf8'), 'untouched');
    assert.equal(readFileSync(file, 'utf8'), '{}');
  });
});

test('removes its own temporary directory when replacement fails', () => {
  withDir((dir) => {
    const target = join(dir, 'servers.json');
    mkdirSync(target);
    assert.throws(() => writePrivateFile(target, '{}'));
    assert.deepEqual(readdirSync(dir), ['servers.json']);
    assert.equal(statSync(target).isDirectory(), true);
  });
});
