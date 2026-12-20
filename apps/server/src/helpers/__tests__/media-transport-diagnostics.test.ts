import { expect, test } from 'bun:test';
import { getMediaDropDelta } from '../media-transport-diagnostics';

test('reports new loss, discards and retransmit requests independently', () => {
  const before = {
    packetsLost: 60000,
    packetsDiscarded: 4,
    nackPacketCount: 20
  };
  expect(getMediaDropDelta(before, before)).toEqual({
    packetsLost: 0,
    packetsDiscarded: 0,
    nackPackets: 0
  });
  expect(
    getMediaDropDelta(
      { packetsLost: 60001, packetsDiscarded: 7, nackPacketCount: 28 },
      before
    )
  ).toEqual({ packetsLost: 1, packetsDiscarded: 3, nackPackets: 8 });
  expect(
    getMediaDropDelta({ ...before, packetsLost: 59999 }, before).packetsLost
  ).toBe(0);
});
