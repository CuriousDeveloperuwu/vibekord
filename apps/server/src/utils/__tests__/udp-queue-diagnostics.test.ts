import { expect, test } from 'bun:test';
import { readUdpQueues } from '../udp-queue-diagnostics';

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
