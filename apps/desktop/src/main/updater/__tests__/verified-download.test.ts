import { expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  downloadVerifiedUpdate,
  isReleaseDownloadUrl,
  verifyUpdateFile
} from '../verified-download';

test('rejects origin escapes and non-HTTPS URLs', () => {
  expect(
    isReleaseDownloadUrl(
      new URL(
        'https://github.com/CuriousDeveloperuwu/vibekord/releases/download/tag/file'
      )
    )
  ).toBe(true);
  expect(
    isReleaseDownloadUrl(
      new URL('https://release-assets.githubusercontent.com/file')
    )
  ).toBe(true);
  for (const url of [
    'http://github.com/file',
    'https://github.com.example.org/file',
    'https://user@github.com/file',
    'https://github.com:444/file',
    'https://example.org/file'
  ])
    expect(isReleaseDownloadUrl(new URL(url))).toBe(false);
});

test('rejects altered, truncated and oversized cached installers before execution', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vibe-update-test-'));
  try {
    const path = join(dir, 'asset');
    const original = Buffer.from('verified installer');
    const integrity = {
      size: original.length,
      sha256: createHash('sha256').update(original).digest('hex')
    };
    await writeFile(path, original);
    await expect(verifyUpdateFile(path, integrity)).resolves.toBeUndefined();
    for (const bad of [
      Buffer.alloc(original.length),
      original.subarray(1),
      Buffer.concat([original, original])
    ]) {
      await writeFile(path, bad);
      await expect(verifyUpdateFile(path, integrity)).rejects.toThrow();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('streams a verified asset and cleans up corrupted or cancelled partial downloads', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vibe-update-download-'));
  const path = join(dir, 'asset');
  const original = Buffer.from('verified download');
  const integrity = {
    size: original.length,
    sha256: createHash('sha256').update(original).digest('hex')
  };
  const url =
    'https://github.com/CuriousDeveloperuwu/vibekord/releases/download/tag/file';
  const fetchMock = spyOn(globalThis, 'fetch');
  try {
    fetchMock.mockResolvedValue(new Response(new Uint8Array(original)));
    await downloadVerifiedUpdate(
      url,
      path,
      integrity,
      new AbortController().signal,
      () => {}
    );
    expect(await readFile(path)).toEqual(original);
    await rm(path);

    fetchMock.mockResolvedValue(new Response(new Uint8Array(original.length)));
    await expect(
      downloadVerifiedUpdate(
        url,
        path,
        integrity,
        new AbortController().signal,
        () => {}
      )
    ).rejects.toThrow();
    await expect(readFile(path)).rejects.toThrow();

    fetchMock.mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'https://example.org/file' }
      })
    );
    await expect(
      downloadVerifiedUpdate(
        url,
        path,
        integrity,
        new AbortController().signal,
        () => {}
      )
    ).rejects.toThrow();

    const cancel = new AbortController();
    fetchMock.mockResolvedValue(new Response(new Uint8Array(original)));
    await expect(
      downloadVerifiedUpdate(url, path, integrity, cancel.signal, () =>
        cancel.abort()
      )
    ).rejects.toThrow();
    await expect(readFile(path)).rejects.toThrow();
  } finally {
    fetchMock.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});
