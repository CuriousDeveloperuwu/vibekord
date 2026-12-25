import { expect, test } from 'bun:test';
import { getStreamInfoText } from '../stream-info-text';

const video = { width: 1920, height: 1080, frameRate: 24 };

test('shows the presented rate of a received stream', () => {
  expect(
    getStreamInfoText({ mimeType: 'video/H264', video, qualityLabel: 'High' })
  ).toBe('H264 1920x1080 24fps (High)');
  expect(getStreamInfoText({ video: { ...video, frameRate: 0 } })).toBe(
    '1920x1080'
  );
  expect(getStreamInfoText({})).toBe('');
});

test('a stalled OBS preview does not hide or distort the encoder rate', () => {
  expect(
    getStreamInfoText({ mimeType: 'video/H264', video, encodedFrameRate: 60 })
  ).toBe('H264 1920x1080 60fps');
  expect(getStreamInfoText({ video: null, encodedFrameRate: 60 })).toBe(
    '60fps'
  );
  expect(getStreamInfoText({ video, encodedFrameRate: 0 })).toBe(
    '1920x1080 0fps'
  );
});
