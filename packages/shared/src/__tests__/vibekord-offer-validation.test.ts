import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  confirmVibekord,
  createVibekordOffer,
  parseVibekordOffer
} from '../vibekord-protocol';

test('rejects sparse capability arrays instead of silently accepting holes', () => {
  const offer = createVibekordOffer();
  const sparse = Array<string>(2);
  sparse[1] = 'native-whip-v1';
  const malformed = { ...offer, capabilities: sparse };

  assert.equal(parseVibekordOffer(malformed), null);
  assert.equal(confirmVibekord(offer, malformed), null);
});

test('rejects invalid array elements and retains the bounded optional extension', () => {
  const offer = createVibekordOffer();
  for (const capabilities of [
    [undefined],
    [null],
    [false],
    [1],
    [''],
    ['a'.repeat(65)],
    Array(17).fill('native-whip-v1')
  ]) {
    assert.equal(parseVibekordOffer({ ...offer, capabilities }), null);
  }
  assert.equal(parseVibekordOffer(undefined), null);
  assert.deepEqual(parseVibekordOffer({ ...offer, capabilities: [] }), {
    ...offer,
    capabilities: []
  });
  assert.deepEqual(
    parseVibekordOffer({
      ...offer,
      capabilities: ['future', 'native-whip-v1', 'native-whip-v1']
    }),
    { ...offer, capabilities: ['native-whip-v1'] }
  );
});
