import { expect, test } from 'bun:test';
import { readUdpQueues, trackUdpQueuePressure } from '../udp-queue-diagnostics';

test('reads kernel UDP queue bytes and drops for the SFU port only', () => {
  const table = [
    'sl local_address rem_address st tx_queue rx_queue tr tm->when retrnsmt uid timeout inode ref pointer drops',
    '0: 00000000:9C40 00000000:0000 07 00004000:00000100 00:00000000 00000000 1000 0 1577 2 00000000 23',
    '1: 00000000000000000000000000000000:9C40 00000000000000000000000000000000:0000 07 00000000:00000000 00:00000000 00000000 1000 0 1578 2 00000000 0',
    '2: 00000000:9C41 00000000:0000 07 00000000:00000000 00:00000000 00000000 1000 0 1579 2 00000000 4'
  ].join('\n');
  expect([...readUdpQueues(table, 40000)]).toEqual([
    ['1577', { txQueueBytes: 16384, rxQueueBytes: 256, drops: 23 }],
    ['1578', { txQueueBytes: 0, rxQueueBytes: 0, drops: 0 }]
  ]);
  expect(readUdpQueues(table, 40002).size).toBe(0);
});

test('reports a sustained plateau and preserves drops during the warning cooldown', () => {
  const observe = trackUdpQueuePressure();
  const socket = (bytes: number, drops = 0) =>
    new Map([['socket', { txQueueBytes: bytes, rxQueueBytes: 0, drops }]]);
  expect(observe(socket(0), 0)).toBeUndefined();
  expect(observe(socket(65536), 2000)).toBeUndefined();
  expect(observe(socket(65536), 4000)).toBeUndefined();
  expect(observe(socket(65536), 6000)).toEqual({
    txQueueBytes: 65536,
    rxQueueBytes: 0,
    socketDrops: 0,
    queueGrowing: false,
    queueSustained: true
  });
  expect(observe(socket(0, 5), 8000)).toBeUndefined();
  expect(observe(socket(0, 5), 10000)).toBeUndefined();
  expect(observe(socket(0, 5), 12000)).toEqual({
    txQueueBytes: 0,
    rxQueueBytes: 0,
    socketDrops: 5,
    queueGrowing: false,
    queueSustained: false
  });
});
