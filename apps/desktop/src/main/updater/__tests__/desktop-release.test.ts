import { describe, expect, test } from 'bun:test';
import { receivesReleaseCandidates } from '../../../shared/desktop-settings';
import {
  desktopAssetUrl,
  desktopReleaseUrl,
  selectDesktopRelease,
  selectDesktopReleaseInfo
} from '../desktop-release';

const release = (version: string, asset: string) => ({
  tag_name: `desktop-v${version}`,
  draft: false,
  prerelease: false,
  assets: [{ name: asset, state: 'uploaded' }]
});

describe('Vibekord desktop release selection', () => {
  test('selects the highest newer version with an uploaded package for this platform', () => {
    const releases = [
      release('0.2.0', 'Vibekord-0.2.0-win-x64.exe'),
      release('0.1.9', 'Vibekord-0.1.9-linux-x86_64.AppImage'),
      release('0.1.10', 'Vibekord-0.1.10-linux-x86_64.AppImage')
    ];

    expect(selectDesktopRelease(releases, '0.1.4', 'linux', 'x64', false)).toBe(
      '0.1.10'
    );
    expect(selectDesktopRelease(releases, '0.1.4', 'win32', 'x64', false)).toBe(
      '0.2.0'
    );
  });

  test('ignores candidates, drafts, server tags, older versions and other architectures', () => {
    const releases = [
      { ...release('0.2.0', 'Vibekord-0.2.0-mac-arm64.dmg'), draft: true },
      { ...release('0.3.0', 'Vibekord-0.3.0-mac-arm64.dmg'), prerelease: true },
      {
        ...release('0.4.0', 'Vibekord-0.4.0-mac-arm64.dmg'),
        tag_name: 'v0.4.0'
      },
      release('0.5.0-rc.1', 'Vibekord-0.5.0-rc.1-mac-arm64.dmg'),
      release('0.1.4', 'Vibekord-0.1.4-mac-arm64.dmg'),
      release('0.1.3', 'Vibekord-0.1.3-mac-arm64.dmg'),
      release('0.6.0', 'Vibekord-0.6.0-mac-x64.dmg')
    ];

    expect(
      selectDesktopRelease(releases, '0.1.4', 'darwin', 'arm64', false)
    ).toBeNull();
    expect(
      selectDesktopRelease(releases, '0.1.4', 'darwin', 'x64', false)
    ).toBe('0.6.0');
  });

  test('rejects malformed responses and links to the fixed Vibekord repository', () => {
    expect(() =>
      selectDesktopRelease({}, '0.1.4', 'linux', 'x64', false)
    ).toThrow();
    expect(desktopReleaseUrl('0.1.5')).toBe(
      'https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/desktop-v0.1.5'
    );
  });
});

test('RC desktop sees only newer uploaded matching desktop candidates or stable releases', () => {
  const candidate = (tag: string, version: string, state = 'uploaded') => ({
    tag_name: tag,
    draft: false,
    prerelease: true,
    assets: [{ name: `Vibekord-${version}-linux-x86_64.AppImage`, state }]
  });
  const releases = [
    candidate('v0.0.34-rc.6', '0.1.4-rc.6'),
    candidate('v0.0.34-rc.7', '0.1.4-rc.7'),
    candidate('v0.0.34-rc.10', '0.1.4-rc.10'),
    candidate('v0.0.34-rc.11', '0.1.4-rc.11', 'new'),
    candidate('v0.0.34-rc.12', '0.1.4-rc.15'),
    { ...candidate('v0.0.34-rc.20', '0.1.4-rc.20'), draft: true }
  ];
  const selected = selectDesktopReleaseInfo(
    releases,
    '0.1.4-rc.6',
    'linux',
    'x64',
    true
  );
  expect(selected).toEqual({ version: '0.1.4-rc.10', tag: 'v0.0.34-rc.10' });
  expect(
    selectDesktopRelease(releases, '0.1.4', 'linux', 'x64', true)
  ).toBeNull();
  expect(
    selectDesktopRelease(releases, '0.1.4-rc.10', 'linux', 'x64', true)
  ).toBeNull();
  expect(
    selectDesktopRelease(releases, '0.1.4-rc.6', 'win32', 'x64', true)
  ).toBeNull();
  expect(
    selectDesktopRelease(
      [...releases, release('0.1.4', 'Vibekord-0.1.4-linux-x86_64.AppImage')],
      '0.1.4-rc.10',
      'linux',
      'x64',
      true
    )
  ).toBe('0.1.4');
  expect(desktopReleaseUrl('0.1.4-rc.10', 'v0.0.34-rc.10')).toBe(
    'https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/v0.0.34-rc.10'
  );
  expect(() =>
    desktopReleaseUrl('0.1.4-rc.10', 'https://example.test/')
  ).toThrow();
});

test('defaults to the installed channel and honors explicit choices on either build', () => {
  expect(receivesReleaseCandidates('0.1.4', undefined)).toBe(false);
  expect(receivesReleaseCandidates('0.1.4-rc.7', undefined)).toBe(true);
  expect(receivesReleaseCandidates('0.1.4', true)).toBe(true);
  expect(receivesReleaseCandidates('0.1.4-rc.7', false)).toBe(false);
});

test('switches channels independently of the installed version', () => {
  const stable = release('0.1.9', 'Vibekord-0.1.9-linux-x86_64.AppImage');
  const candidate = {
    ...release('0.1.10-rc.10', 'Vibekord-0.1.10-rc.10-linux-x86_64.AppImage'),
    tag_name: 'v0.0.35-rc.10',
    prerelease: true
  };
  const releases = [candidate, stable];

  for (const installed of ['0.1.8', '0.1.9-rc.7']) {
    expect(
      selectDesktopRelease(releases, installed, 'linux', 'x64', false)
    ).toBe('0.1.9');
    expect(
      selectDesktopRelease(releases, installed, 'linux', 'x64', true)
    ).toBe('0.1.10-rc.10');
    expect(
      selectDesktopRelease(releases, installed, 'linux', 'x64', false)
    ).toBe('0.1.9');
  }

  expect(
    selectDesktopRelease(releases, '0.1.10-rc.9', 'linux', 'x64', false)
  ).toBeNull();
  expect(
    selectDesktopRelease(releases, '0.1.10', 'linux', 'x64', true)
  ).toBeNull();
});

test('preserves release and installer validation with candidates enabled', () => {
  const candidate = {
    ...release('0.2.0-rc.7', 'Vibekord-0.2.0-rc.7-linux-x86_64.AppImage'),
    tag_name: 'v0.0.35-rc.7',
    prerelease: true
  };
  const releases = [
    { ...candidate, prerelease: false },
    { ...candidate, tag_name: 'v0.0.35-rc.07' },
    {
      ...candidate,
      assets: [
        {
          name: 'Vibekord-0.2.0-rc.07-linux-x86_64.AppImage',
          state: 'uploaded'
        }
      ]
    },
    {
      ...candidate,
      assets: [
        { name: 'Vibekord-0.2.0-linux-x86_64.AppImage', state: 'uploaded' }
      ]
    },
    {
      ...candidate,
      assets: [{ name: 'Vibekord-0.2.0-rc.7-win-x64.exe', state: 'uploaded' }]
    }
  ];

  expect(
    selectDesktopRelease(releases, '0.1.4', 'linux', 'x64', true)
  ).toBeNull();
  expect(
    selectDesktopRelease([candidate], '0.1.4', 'linux', 'arm64', true)
  ).toBeNull();
});

test('only an uploaded matching package with a bounded SHA-256 digest is eligible for in-app install', () => {
  const version = '0.1.5';
  const base = release(version, 'Vibekord-0.1.5-linux-x86_64.AppImage');
  const digest = 'sha256:' + 'a'.repeat(64);
  const withAsset = (size: number, hash: string) => ({
    ...base,
    assets: [{ ...base.assets[0], size, digest: hash }]
  });
  const selected = selectDesktopReleaseInfo(
    [withAsset(1234, digest)],
    '0.1.4',
    'linux',
    'x64',
    false
  );
  expect(selected?.asset).toEqual({
    name: base.assets[0]!.name,
    size: 1234,
    sha256: 'a'.repeat(64)
  });
  expect(
    selectDesktopReleaseInfo(
      [withAsset(1234, 'sha256:invalid')],
      '0.1.4',
      'linux',
      'x64',
      false
    )?.asset
  ).toBeUndefined();
  expect(
    selectDesktopReleaseInfo(
      [withAsset(2 ** 31, digest)],
      '0.1.4',
      'linux',
      'x64',
      false
    )?.asset
  ).toBeUndefined();
});

test('Arch installs only offer the matching native package', () => {
  const appImage = release('0.2.0', 'Vibekord-0.2.0-linux-x86_64.AppImage');
  const native = release('0.1.5', 'vibekord-0.1.5-1-x86_64.pkg.tar.zst');
  const candidate = {
    ...release('0.2.0-rc.11', 'vibekord-0.2.0rc11-1-x86_64.pkg.tar.zst'),
    tag_name: 'v0.0.34-rc.11',
    prerelease: true
  };
  const assets = [appImage, native, candidate];
  expect(
    selectDesktopReleaseInfo([appImage], '0.1.4', 'linux', 'x64', true, true)
  ).toBeNull();
  expect(
    selectDesktopReleaseInfo(assets, '0.1.4', 'linux', 'x64', false, true)
  ).toEqual({
    version: '0.1.5',
    tag: 'desktop-v0.1.5'
  });
  expect(
    selectDesktopReleaseInfo(assets, '0.1.4', 'linux', 'x64', true, true)
  ).toEqual({
    version: '0.2.0-rc.11',
    tag: 'v0.0.34-rc.11'
  });
  expect(
    selectDesktopReleaseInfo([native, candidate], '0.1.4', 'linux', 'x64', true)
  ).toBeNull();
});

test('Arch installs download the verified native package', () => {
  const base = release(
    '0.2.0-rc.11',
    'vibekord-0.2.0rc11-1-x86_64.pkg.tar.zst'
  );
  const selected = selectDesktopReleaseInfo(
    [
      {
        ...base,
        tag_name: 'v0.0.34-rc.11',
        prerelease: true,
        assets: [
          { ...base.assets[0], size: 1234, digest: 'sha256:' + 'a'.repeat(64) }
        ]
      }
    ],
    '0.1.4',
    'linux',
    'x64',
    true,
    true
  );

  expect(desktopAssetUrl(selected!, 'linux', 'x64', true)).toBe(
    'https://github.com/CuriousDeveloperuwu/vibekord/releases/download/v0.0.34-rc.11/vibekord-0.2.0rc11-1-x86_64.pkg.tar.zst'
  );
  expect(() => desktopAssetUrl(selected!, 'linux', 'x64')).toThrow();
});
