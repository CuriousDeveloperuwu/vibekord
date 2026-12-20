import { expect, test } from 'bun:test';
import {
  createPacketHealth,
  createReceiveLossCounter,
  selectedCandidate
} from '../packet-health';

const sample = (
  id: string,
  packetsReceived: number,
  packetsLost: number,
  bytesReceived: number
) => ({
  id,
  type: 'inbound-rtp',
  kind: 'audio',
  packetsReceived,
  packetsLost,
  bytesReceived,
  jitter: 0.04,
  totalSamplesReceived: packetsReceived * 960,
  concealedSamples: packetsLost * 960
});
test('correct interval loss, bitrate and jitter independent of lifetime totals', () => {
  const monitor = createPacketHealth('recv');
  expect(monitor.observe([sample('first', 1000, 100, 100000)], 1000)).toEqual(
    []
  );
  const result = monitor.observe([sample('first', 1090, 110, 125000)], 6000);
  expect(result[0]?.degraded).toBe(true);
  expect(result[0]?.data.lossRatio).toBe(0.1);
  expect(result[0]?.data.bitrateKbps).toBe(40);
  expect(result[0]?.data.jitterMs).toBe(40);
});
test('source replacement and reset establish a fresh baseline', () => {
  const monitor = createPacketHealth('recv');
  monitor.observe([sample('first', 1000, 100, 100000)], 1000);
  expect(monitor.observe([sample('second', 100, 0, 10000)], 6000)).toEqual([]);
  expect(monitor.observe([sample('second', 5, 0, 500)], 11000)).toEqual([]);
});
test('selected pair wins over unrelated successful candidates', () => {
  expect(
    selectedCandidate([
      {
        id: 'transport',
        type: 'transport',
        selectedCandidatePairId: 'selected'
      },
      {
        id: 'other',
        type: 'candidate-pair',
        state: 'succeeded',
        nominated: true
      },
      { id: 'selected', type: 'candidate-pair', state: 'succeeded' }
    ])?.id
  ).toBe('selected');
});

test('the popover excludes historical loss and replaced streams', () => {
  const count = createReceiveLossCounter();
  expect(count([sample('first', 80000, 60000, 100000)], 1000)).toBe(0);
  expect(count([sample('first', 80090, 60004, 110000)], 2000)).toBe(4);
  expect(count([sample('first', 80180, 60002, 120000)], 3000)).toBe(0);
  expect(count([sample('second', 100, 1000, 130000)], 4000)).toBe(0);
});
