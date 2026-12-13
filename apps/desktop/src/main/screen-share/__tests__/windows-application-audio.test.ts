import { describe, expect, test } from 'bun:test';
import {
  getWindowsAudioDeviceId,
  getWindowsWindowHandle,
  supportsWindowsProcessLoopback
} from '../windows-application-audio';

const WIN11 = '10.0.26100';
const WIN10 = '10.0.19045';

describe('Windows application audio', () => {
  test('only supported Windows versions use Chromium process loopback', () => {
    expect(supportsWindowsProcessLoopback(WIN11)).toBe(true);
    expect(supportsWindowsProcessLoopback('10.0.22000')).toBe(true);
    expect(supportsWindowsProcessLoopback(WIN10)).toBe(false);
    expect(supportsWindowsProcessLoopback('invalid')).toBe(false);
  });

  test('extracts a valid HWND but does not confuse it with a PID', () => {
    expect(getWindowsWindowHandle('window:123456:0')).toBe('123456');
    expect(getWindowsAudioDeviceId('window:123456:0', WIN11, 42, [])).toBe(
      'applicationLoopback:42'
    );
    for (const id of [
      'screen:0:0',
      'window:0:0',
      'window:1;Get-Process:0',
      'window:9999999999999999:0',
      'window:1:1'
    ]) {
      expect(getWindowsWindowHandle(id)).toBeUndefined();
    }
  });

  test('never falls back to system audio for an unresolved window', () => {
    for (const pid of [undefined, 0, -1, 1.5, 0x100000000, 42]) {
      expect(
        getWindowsAudioDeviceId('window:123:0', WIN11, pid, [42])
      ).toBeUndefined();
    }
    expect(
      getWindowsAudioDeviceId('window:123:0', WIN10, 42, [])
    ).toBeUndefined();
  });

  test('malformed screen IDs never authorize system audio', () => {
    for (const id of [
      'screen:',
      'screen:0:1',
      'screen:foo:0',
      'screen:9999999999999999:0',
      'screen:1:0:extra',
      'window:1:0'
    ]) {
      expect(getWindowsAudioDeviceId(id, WIN11, undefined, [])).toBeUndefined();
    }
  });

  test('only a monitor selection requests system audio without Vibekord', () => {
    expect(getWindowsAudioDeviceId('screen:0:0', WIN11, undefined, [])).toBe(
      'loopbackWithoutChrome'
    );
    expect(
      getWindowsAudioDeviceId('screen:0:0', WIN10, undefined, [])
    ).toBeUndefined();
  });
});
