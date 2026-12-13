import { spyOn, test } from 'bun:test';
import assert from 'node:assert/strict';
import * as serverQueries from '../../db/queries/server';
import { parseFileTokenExpiry } from '../file-token-expiry';
import {
  generateFileToken,
  verifyFileSignature,
  verifyFileToken
} from '../files-crypto';

test('accepts canonical safe positive millisecond timestamps only', () => {
  assert.equal(parseFileTokenExpiry('1700000000000'), 1700000000000);
  assert.equal(
    parseFileTokenExpiry('9007199254740991'),
    Number.MAX_SAFE_INTEGER
  );
  for (const value of [
    '',
    '0',
    '01',
    '-1',
    '1700000000000suffix',
    '1700000000000.1',
    '1e12',
    ' 1700000000000',
    '1700000000000\n',
    '9007199254740992'
  ]) {
    assert.equal(parseFileTokenExpiry(value), undefined);
  }
});

test('invalid signature encodings return false instead of throwing', () => {
  const mock = spyOn(serverQueries, 'getServerTokenSync').mockReturnValue(
    'test-key'
  );
  try {
    const expiry = Date.now() + 60_000;
    const valid = generateFileToken(123, expiry);
    assert.equal(verifyFileToken(123, valid, expiry), true);
    for (const token of [
      'é'.repeat(64),
      'a'.repeat(63) + 'é',
      'a'.repeat(63) + '\n',
      'a'.repeat(65),
      'g'.repeat(64),
      valid.toUpperCase()
    ]) {
      assert.equal(verifyFileSignature(123, token, expiry), false);
      assert.equal(verifyFileToken(123, token, expiry), false);
    }
    for (const value of [
      NaN,
      Infinity,
      -1,
      0,
      0.5,
      Number.MAX_SAFE_INTEGER + 1
    ]) {
      assert.equal(verifyFileSignature(123, valid, value), false);
    }
  } finally {
    mock.mockRestore();
  }
});

test('signature verification still permits the authorized refresh grace path', () => {
  const mock = spyOn(serverQueries, 'getServerTokenSync').mockReturnValue(
    'test-key'
  );
  try {
    const expiry = Date.now() - 1000;
    const token = generateFileToken(123, expiry);
    assert.equal(verifyFileSignature(123, token, expiry), true);
    assert.equal(verifyFileToken(123, token, expiry), false);
    assert.equal(verifyFileSignature(124, token, expiry), false);
    assert.equal(verifyFileSignature(123, token, expiry + 1), false);
  } finally {
    mock.mockRestore();
  }
});
