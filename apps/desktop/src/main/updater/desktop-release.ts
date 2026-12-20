import { z } from 'zod';
import { DESKTOP_VERSION } from '../../shared/desktop-settings';

const REPOSITORY = 'CuriousDeveloperuwu/vibekord';
const TAG_PREFIX = 'desktop-v';
const RELEASES_URL = `https://github.com/${REPOSITORY}/releases`;
const CANDIDATE_TAG =
  /^v(?:0|[1-9][0-9]{0,11})\.(?:0|[1-9][0-9]{0,11})\.(?:0|[1-9][0-9]{0,11})-rc\.([1-9][0-9]{0,11})$/;

const releasesSchema = z.array(
  z.object({
    tag_name: z.string(),
    draft: z.boolean(),
    prerelease: z.boolean(),
    assets: z.array(z.object({ name: z.string(), state: z.string() }))
  })
);

type TDesktopRelease = { version: string; tag: string };

const compareVersions = (left: string, right: string) => {
  const a = DESKTOP_VERSION.exec(left);
  const b = DESKTOP_VERSION.exec(right);
  if (!a || !b) throw new Error('Invalid desktop version');
  for (let index = 1; index <= 3; index++) {
    const difference = BigInt(a[index]) - BigInt(b[index]);
    if (difference !== 0n) return difference > 0n ? 1 : -1;
  }
  if (a[4] === b[4]) return 0;
  if (!a[4]) return 1;
  if (!b[4]) return -1;
  return BigInt(a[4]) > BigInt(b[4]) ? 1 : -1;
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

const assetVersion = (name: string, platform: string, arch: string) => {
  const prefix = 'Vibekord-';
  if (!name.startsWith(prefix)) return;
  const reference = getPackageName('', platform, arch);
  if (!reference) return;
  const suffix = reference.slice(prefix.length);
  if (!name.endsWith(suffix)) return;
  const version = name.slice(prefix.length, name.length - suffix.length);
  if (!DESKTOP_VERSION.test(version)) return;
  return version;
};

const selectDesktopReleaseInfo = (
  payload: unknown,
  currentVersion: string,
  platform: string,
  arch: string,
  includeCandidates: boolean
): TDesktopRelease | null => {
  const releases = releasesSchema.parse(payload);
  const current = DESKTOP_VERSION.exec(currentVersion);
  if (!current) return null;
  let latest: TDesktopRelease | null = null;
  for (const release of releases) {
    if (release.draft) continue;
    const candidate = CANDIDATE_TAG.exec(release.tag_name);
    const stable =
      !release.prerelease && release.tag_name.startsWith(TAG_PREFIX);
    if (!stable && (!includeCandidates || !candidate || !release.prerelease))
      continue;

    // candidate tags contain the server version. The installer names carry
    // the desktop version.
    for (const asset of release.assets) {
      if (asset.state !== 'uploaded') continue;
      const version = assetVersion(asset.name, platform, arch);
      if (!version) continue;
      const parsed = DESKTOP_VERSION.exec(version);
      if (!parsed) continue;
      if (stable && (parsed[4] || release.tag_name !== TAG_PREFIX + version))
        continue;
      if (!stable && (!parsed[4] || parsed[4] !== candidate?.[1])) continue;
      if (compareVersions(version, latest?.version ?? currentVersion) <= 0)
        continue;
      latest = { version, tag: release.tag_name };
    }
  }
  return latest;
};

const selectDesktopRelease = (
  payload: unknown,
  currentVersion: string,
  platform: string,
  arch: string,
  includeCandidates: boolean
) =>
  selectDesktopReleaseInfo(
    payload,
    currentVersion,
    platform,
    arch,
    includeCandidates
  )?.version ?? null;

const checkDesktopRelease = async (
  version: string,
  includeCandidates: boolean,
  signal: AbortSignal
) => {
  const response = await fetch(
    `https://api.github.com/repos/${REPOSITORY}/releases?per_page=100`,
    {
      headers: { Accept: 'application/vnd.github+json' },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)])
    }
  );

  if (!response.ok) {
    throw new Error(`GitHub release check returned HTTP ${response.status}`);
  }

  const payload: unknown = await response.json();

  return selectDesktopReleaseInfo(
    payload,
    version,
    process.platform,
    process.arch,
    includeCandidates
  );
};

const desktopReleaseUrl = (version: string, tag = TAG_PREFIX + version) => {
  const parsed = DESKTOP_VERSION.exec(version);
  const candidate = CANDIDATE_TAG.exec(tag);
  if (
    !parsed ||
    (parsed[4] ? candidate?.[1] !== parsed[4] : tag !== TAG_PREFIX + version)
  )
    throw new Error('Invalid desktop release reference');
  return `${RELEASES_URL}/tag/${tag}`;
};

const supportsDesktopRelease = (version: string) =>
  DESKTOP_VERSION.test(version) &&
  getPackageName(version, process.platform, process.arch) !== undefined;

export {
  checkDesktopRelease,
  desktopReleaseUrl,
  selectDesktopRelease,
  selectDesktopReleaseInfo,
  supportsDesktopRelease
};
export type { TDesktopRelease };
