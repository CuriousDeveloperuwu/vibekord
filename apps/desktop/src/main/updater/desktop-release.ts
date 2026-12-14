import { z } from 'zod';

const REPOSITORY = 'CuriousDeveloperuwu/vibekord';
const VERSION = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const TAG_PREFIX = 'desktop-v';
const RELEASES_URL = `https://github.com/${REPOSITORY}/releases`;

const releasesSchema = z.array(
  z.object({
    tag_name: z.string(),
    draft: z.boolean(),
    prerelease: z.boolean(),
    assets: z.array(z.object({ name: z.string(), state: z.string() }))
  })
);

const compareVersions = (left: string, right: string) => {
  const parts = left.split('.');
  const baseline = right.split('.');
  for (const [index, part] of parts.entries()) {
    const difference = BigInt(part) - BigInt(baseline[index]);
    if (difference !== 0n) {
      return difference > 0n ? 1 : -1;
    }
  }

  return 0;
};

const getPackageName = (version: string, platform: string, arch: string) => {
  const prefix = `Vibekord-${version}`;

  if (platform === 'linux' && arch === 'x64') {
    return `${prefix}-linux-x86_64.AppImage`;
  }

  if (platform === 'win32' && arch === 'x64') {
    return `${prefix}-win-x64.exe`;
  }

  if (platform === 'darwin' && (arch === 'x64' || arch === 'arm64')) {
    return `${prefix}-mac-${arch}.dmg`;
  }
};

const selectDesktopRelease = (
  payload: unknown,
  currentVersion: string,
  platform: string,
  arch: string
) => {
  const releases = releasesSchema.parse(payload);
  let latestVersion = currentVersion;

  for (const release of releases) {
    if (
      release.draft ||
      release.prerelease ||
      !release.tag_name.startsWith(TAG_PREFIX)
    ) {
      continue;
    }

    const version = release.tag_name.slice(TAG_PREFIX.length);
    if (
      !VERSION.test(version) ||
      compareVersions(version, latestVersion) <= 0
    ) {
      continue;
    }

    const filename = getPackageName(version, platform, arch);
    if (
      release.assets.some(
        ({ name, state }) => name === filename && state === 'uploaded'
      )
    ) {
      latestVersion = version;
    }
  }

  return latestVersion === currentVersion ? null : latestVersion;
};

const checkDesktopRelease = async (version: string) => {
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY}/releases?per_page=100`,
    {
      headers: { Accept: 'application/vnd.github+json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000)
    }
  );

  if (!response.ok) {
    throw new Error(`GitHub release check returned HTTP ${response.status}`);
  }

  const payload: unknown = await response.json();

  return selectDesktopRelease(payload, version, process.platform, process.arch);
};

const desktopReleaseUrl = (version: string) =>
  `${RELEASES_URL}/tag/${TAG_PREFIX}${version}`;

const supportsDesktopRelease = (version: string) =>
  VERSION.test(version) &&
  getPackageName(version, process.platform, process.arch) !== undefined;

export {
  checkDesktopRelease,
  desktopReleaseUrl,
  selectDesktopRelease,
  supportsDesktopRelease
};
