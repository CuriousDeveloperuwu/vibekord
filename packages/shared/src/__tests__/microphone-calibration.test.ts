import { expect, test } from 'bun:test';
import { suggestMicrophoneCalibration } from '../microphone-calibration';

test('places the gate above measured noise after gain while keeping speech headroom', () => {
  const quiet = Array<number>(40).fill(-60);
  const speech = Array<number>(65).fill(-32);
  expect(suggestMicrophoneCalibration(quiet, speech, 0.1)).toEqual({
    gainDb: 10,
    noiseGateThresholdDb: -44
  });
  expect(suggestMicrophoneCalibration(quiet, speech, 0.8)).toEqual({
    gainDb: -2,
    noiseGateThresholdDb: -56
  });
});

test('rejects silence, indistinct speech, clipping and incomplete measurements', () => {
  const quiet = Array<number>(40).fill(-60);
  const speech = Array<number>(65).fill(-32);
  expect(suggestMicrophoneCalibration(quiet, quiet, 0.1)).toBeNull();
  expect(suggestMicrophoneCalibration(quiet, speech, 1)).toBeNull();
  expect(suggestMicrophoneCalibration([], speech, 0.1)).toBeNull();
  expect(
    suggestMicrophoneCalibration(quiet, [...speech, Infinity], 0.1)
  ).toBeNull();
});
