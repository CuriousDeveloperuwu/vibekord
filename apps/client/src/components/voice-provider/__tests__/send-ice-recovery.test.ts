import { expect, test } from 'bun:test';
import { createSendIceRecovery } from '../send-ice-recovery';
test('recovery is delayed and cancelled by connected or disposal', async () => {
  let calls = 0;
  let closed = false;
  const recovery = createSendIceRecovery({
    current: () => true,
    restart: async () => {
      calls++;
    },
    close: () => {
      closed = true;
    },
    log: () => {}
  });
  recovery.update('disconnected');
  recovery.update('connected');
  await new Promise((resolve) => setTimeout(resolve, 1600));
  expect(calls).toBe(0);
  recovery.update('failed');
  await new Promise((resolve) => setTimeout(resolve, 1600));
  expect(calls).toBe(1);
  recovery.dispose();
  expect(closed).toBe(false);
});
