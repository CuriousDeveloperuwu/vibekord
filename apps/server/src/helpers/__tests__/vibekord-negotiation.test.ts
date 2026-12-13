import { createVibekordOffer } from '@sharkord/shared';
import { expect, test } from 'bun:test';
import {
  getConnectionNegotiation,
  setConnectionNegotiation
} from '../vibekord-negotiation';

test('capability state is per socket and is cleared by a new handshake', () => {
  const first = {},
    second = {};
  const offer = createVibekordOffer();
  setConnectionNegotiation(first, offer);
  expect(getConnectionNegotiation(first)).toEqual(offer);
  expect(getConnectionNegotiation(second)).toBeUndefined();
  setConnectionNegotiation(first, null);
  expect(getConnectionNegotiation(first)).toBeUndefined();
});
