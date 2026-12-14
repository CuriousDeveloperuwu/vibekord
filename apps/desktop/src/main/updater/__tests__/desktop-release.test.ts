import { describe, expect, test } from 'bun:test';
import { desktopReleaseUrl, selectDesktopRelease } from '../desktop-release';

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

    expect(selectDesktopRelease(releases, '0.1.4', 'linux', 'x64')).toBe(
      '0.1.10'
    );
    expect(selectDesktopRelease(releases, '0.1.4', 'win32', 'x64')).toBe(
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
      selectDesktopRelease(releases, '0.1.4', 'darwin', 'arm64')
    ).toBeNull();
    expect(selectDesktopRelease(releases, '0.1.4', 'darwin', 'x64')).toBe(
      '0.6.0'
    );
  });

  test('rejects malformed responses and links to the fixed Vibekord repository', () => {
    expect(() => selectDesktopRelease({}, '0.1.4', 'linux', 'x64')).toThrow();
    expect(desktopReleaseUrl('0.1.5')).toBe(
      'https://github.com/CuriousDeveloperuwu/vibekord/releases/tag/desktop-v0.1.5'
    );
  });
});
