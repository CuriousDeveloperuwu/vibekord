import { expect, test } from 'bun:test';
import { testsBaseUrl } from '../../__tests__/setup';
import {
  claimNativeShare,
  endSession,
  issueNativeShare,
  stopNativeShare,
  updateNativeShareGeometry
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

test('native upload feedback is scoped to the live WHIP resource and expires', async () => {
  const runtime = createRuntime(9583);
  try {
    await runtime.init();
    const { token } = issueNativeShare(runtime, 5);
    const session = claimNativeShare(token);
    const url = `${testsBaseUrl}/whip/native/${session.id}/feedback`;
    const headers = { Authorization: `Bearer ${token}` };
    expect((await fetch(url, { headers })).status).toBe(404);

    const { transport } = await runtime.createTransport();
    expect(runtime.attachNativeShareTransport(5, transport)).toBe(true);
    session.transport = transport;
    session.phase = 'active';

    expect((await fetch(url)).status).toBe(404);
    const otherUrl = url.replace(
      session.id,
      '00000000-0000-0000-0000-000000000000'
    );
    expect((await fetch(otherUrl, { headers })).status).toBe(404);
    expect((await fetch(url, { headers })).status).toBe(204);

    session.feedback = {
      at: Date.now(),
      packets: 500,
      nackRatio: 0.03,
      ingressKbps: 2000
    };
    const response = await fetch(url, { headers });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ v: 1, ...session.feedback });

    session.feedback.at -= 10000;
    expect((await fetch(url, { headers })).status).toBe(204);
    stopNativeShare(runtime, 5);
    expect((await fetch(url, { headers })).status).toBe(404);
  } finally {
    stopNativeShare(runtime, 5);
    await runtime.destroy();
  }
});

test('source geometry is scoped to an active native share resource', async () => {
  const runtime = createRuntime(9584);
  try {
    const { token } = issueNativeShare(runtime, 5);
    const session = claimNativeShare(token);
    expect(() =>
      updateNativeShareGeometry(token, session.id, 3440, 1440)
    ).toThrow();
    expect(() =>
      updateNativeShareGeometry('b'.repeat(64), session.id, 3440, 1440)
    ).toThrow();
    stopNativeShare(runtime, 5);
    expect(() =>
      updateNativeShareGeometry(token, session.id, 3440, 1440)
    ).toThrow();
    expect(runtime.getUserState(5).nativeScreenContent).toBeUndefined();
  } finally {
    stopNativeShare(runtime, 5);
    await runtime.destroy();
  }
});
