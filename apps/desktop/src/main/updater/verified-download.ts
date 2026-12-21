import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, open, rm } from 'node:fs/promises';

type TAssetIntegrity = { size: number; sha256: string };

const validIntegrity = ({ size, sha256 }: TAssetIntegrity) =>
  Number.isSafeInteger(size) &&
  size > 0 &&
  size <= 1024 ** 3 &&
  /^[a-f0-9]{64}$/.test(sha256);

const allowedHosts = new Set([
  'github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com'
]);

export const isReleaseDownloadUrl = (url: URL) =>
  url.protocol === 'https:' &&
  !url.username &&
  !url.password &&
  (!url.port || url.port === '443') &&
  allowedHosts.has(url.hostname);

const verifyDigest = (
  hash: ReturnType<typeof createHash>,
  integrity: TAssetIntegrity,
  bytes: number
) => {
  if (
    bytes !== integrity.size ||
    !timingSafeEqual(hash.digest(), Buffer.from(integrity.sha256, 'hex'))
  )
    throw new Error('Update integrity verification failed');
};

const fetchReleaseAsset = async (initial: string, signal: AbortSignal) => {
  let url = new URL(initial);
  for (let redirects = 0; redirects < 5; redirects++) {
    if (!isReleaseDownloadUrl(url))
      throw new Error('Invalid release download host');
    const response = await fetch(url, {
      signal,
      redirect: 'manual',
      headers: { Accept: 'application/octet-stream' }
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Error('Release redirect is missing a location');
      url = new URL(location, url);
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`Update download failed (HTTP ${response.status})`);
    }
    return response;
  }
  throw new Error('Too many release redirects');
};

export const downloadVerifiedUpdate = async (
  url: string,
  path: string,
  integrity: TAssetIntegrity,
  signal: AbortSignal,
  onProgress: (percent: number) => void
) => {
  if (!validIntegrity(integrity))
    throw new Error('Missing update integrity metadata');
  const deadline = AbortSignal.any([
    signal,
    AbortSignal.timeout(15 * 60 * 1000)
  ]);
  const response = await fetchReleaseAsset(url, deadline);
  const declared = response.headers.get('content-length');
  if (declared !== null && Number(declared) !== integrity.size) {
    await response.body?.cancel();
    throw new Error('Unexpected update size');
  }
  const reader = response.body!.getReader();
  let created = false;
  try {
    const file = await open(path, 'wx', 0o600);
    created = true;
    try {
      const hash = createHash('sha256');
      let bytes = 0;
      let previousPercent = -1;
      while (true) {
        deadline.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > integrity.size)
          throw new Error('Update exceeds declared size');
        hash.update(value);
        await file.writeFile(value);
        const percent = Math.floor((bytes / integrity.size) * 100);
        if (percent !== previousPercent) {
          previousPercent = percent;
          onProgress(percent);
        }
      }
      verifyDigest(hash, integrity, bytes);
      deadline.throwIfAborted();
      await file.sync();
    } finally {
      await file.close();
    }
  } catch (error) {
    if (created) await rm(path, { force: true });
    throw error;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
};

export const verifyUpdateFile = async (
  path: string,
  integrity: TAssetIntegrity
) => {
  if (!validIntegrity(integrity))
    throw new Error('Missing update integrity metadata');
  const info = await lstat(path);
  if (!info.isFile() || info.size !== integrity.size)
    throw new Error('Unexpected staged update file');
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > integrity.size)
      throw new Error('Staged update exceeds declared size');
    hash.update(buffer);
  }
  verifyDigest(hash, integrity, bytes);
};
