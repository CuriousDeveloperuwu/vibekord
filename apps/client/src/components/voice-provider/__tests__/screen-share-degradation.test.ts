import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { preferScreenShareFrameRate } from '../screen-share-degradation';

const setup = () => {
  let parameters = {
    encodings: [{ maxBitrate: 20000000, maxFramerate: 60 }],
    degradationPreference: 'balanced'
  } as RTCRtpSendParameters;
  let calls = 0;
  const sender = {
    getParameters: () => structuredClone(parameters),
    setParameters: async (next: RTCRtpSendParameters) => {
      calls++;
      parameters = structuredClone(next);
    }
  };
  return { sender, calls: () => calls };
};

test('motion prioritizes framerate without replacing bitrate or encoding constraints', async () => {
  const { sender, calls } = setup();
  assert.equal(await preferScreenShareFrameRate(sender, 'motion'), true);
  assert.equal(calls(), 1);
  assert.equal(
    sender.getParameters().degradationPreference,
    'maintain-framerate'
  );
  assert.deepEqual(sender.getParameters().encodings, [
    { maxBitrate: 20000000, maxFramerate: 60 }
  ]);
});

test('detail, text and absent senders are untouched', async () => {
  const { sender, calls } = setup();
  assert.equal(await preferScreenShareFrameRate(sender, 'detail'), false);
  assert.equal(await preferScreenShareFrameRate(sender, 'text'), false);
  assert.equal(await preferScreenShareFrameRate(undefined, 'motion'), false);
  assert.equal(calls(), 0);
});
