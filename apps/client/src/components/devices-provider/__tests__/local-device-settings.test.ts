import { ScreenDegradationPreference } from '@/types';
import { expect, test } from 'bun:test';
import { pickLocalDeviceSettings } from '../local-device-settings';

test('keeps settings unknown to the desktop and drops the ones it owns', () => {
  expect(
    pickLocalDeviceSettings({
      microphoneId: 'usb',
      screenBitrate: 9000,
      stereoInput: false,
      microphoneBitrate: 96,
      screenDegradationPreference: ScreenDegradationPreference.BALANCED
    })
  ).toEqual({
    stereoInput: false,
    microphoneBitrate: 96,
    screenDegradationPreference: ScreenDegradationPreference.BALANCED
  });
});
