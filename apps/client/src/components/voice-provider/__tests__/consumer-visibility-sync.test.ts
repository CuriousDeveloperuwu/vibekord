import { StreamKind } from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import { createConsumerVisibilitySync } from '../consumer-visibility-sync';

const setup = (send: (hidden: boolean) => Promise<void>) => {
  const state = { hidden: false, active: true, errors: 0 };
  const sync = createConsumerVisibilitySync({
    isHidden: () => state.hidden,
    isActive: () => state.active,
    send: (_remoteId, _kind, hidden) => send(hidden),
    onError: () => state.errors++,
    wait: () => Promise.resolve()
  });

  return { state, sync: () => sync(1, StreamKind.SCREEN) };
};

describe('consumer visibility sync', () => {
  test('repeats a failed change', async () => {
    const sent: boolean[] = [];
    const { state, sync } = setup(async (hidden) => {
      sent.push(hidden);

      if (sent.length < 3) throw new Error('offline');
    });

    await sync();

    expect(sent).toEqual([false, false, false]);
    expect(state.errors).toBe(2);
  });

  test('ends with the state that changed during a request', async () => {
    const sent: boolean[] = [];
    const { state, sync } = setup(async (hidden) => {
      sent.push(hidden);

      if (sent.length === 1) {
        state.hidden = false;
        await sync();
      }
    });

    state.hidden = true;
    await sync();

    expect(sent).toEqual([true, false]);
  });

  test('stops when the stream ends or keeps failing', async () => {
    let calls = 0;
    const { state, sync } = setup(async () => {
      calls++;
      throw new Error('offline');
    });

    await sync();
    expect(calls).toBe(5);

    state.active = false;
    await sync();
    expect(calls).toBe(5);
  });
});
