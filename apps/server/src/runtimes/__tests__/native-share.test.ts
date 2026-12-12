import { expect, test } from 'bun:test';
import {
  claimNativeShare,
  endSession,
  issueNativeShare,
  stopNativeShare
} from '../../helpers/native-share';
import { VoiceRuntime } from '../voice';

const createRuntime = (channelId: number) => {
  const runtime = new VoiceRuntime(channelId);
  runtime.addUser(5, { micMuted: false, soundMuted: false });
  return runtime;
};

test('native share tokens are single-use and stop revokes the token', async () => {
  const runtime = createRuntime(9580);
  try {
    const { token } = issueNativeShare(runtime, 5);
    const session = claimNativeShare(token);
    expect(() => claimNativeShare(token)).toThrow();
    stopNativeShare(runtime, 5);
    expect(() => claimNativeShare(token)).toThrow();
    endSession(session);
  } finally {
    stopNativeShare(runtime, 5);
    await runtime.destroy();
  }
});

test('native token cannot survive leaving and rejoining the same channel', async () => {
  const runtime = createRuntime(9581);
  try {
    const { token } = issueNativeShare(runtime, 5);
    runtime.removeUser(5);
    runtime.addUser(5, { micMuted: false, soundMuted: false });
    expect(() => claimNativeShare(token)).toThrow();
  } finally {
    stopNativeShare(runtime, 5);
    await runtime.destroy();
  }
});

test('native transport does not replace the ordinary voice transport and closes on leave', async () => {
  const runtime = createRuntime(9582);
  try {
    await runtime.init();
    await runtime.createProducerTransport(5);
    const mic = runtime.getProducerTransport(5)!;
    const { transport } = await runtime.createTransport();
    expect(runtime.attachNativeShareTransport(5, transport)).toBe(true);
    expect(runtime.getProducerTransport(5)).toBe(mic);
    expect(mic.closed).toBe(false);
    runtime.removeUser(5);
    expect(transport.closed).toBe(true);
    expect(runtime.hasNativeShareTransport(5)).toBe(false);
  } finally {
    stopNativeShare(runtime, 5);
    await runtime.destroy();
  }
});
