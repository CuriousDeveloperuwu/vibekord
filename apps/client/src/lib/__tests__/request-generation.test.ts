import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createRequestGeneration } from '../request-generation';

test('captured guards expire even when a replacement uses the same server', () => {
  const scope = createRequestGeneration();
  const first = scope.advance();
  const firstGuard = scope.capture();
  assert.equal(firstGuard(), true);

  const second = scope.advance();
  const secondGuard = scope.capture();
  assert.equal(firstGuard(), false);
  assert.equal(scope.isCurrent(first), false);
  assert.equal(scope.isCurrent(second), true);
  assert.equal(secondGuard(), true);

  scope.advance();
  assert.equal(secondGuard(), false);
});

test('a delayed response cannot commit after invalidation', async () => {
  const scope = createRequestGeneration();
  const isCurrent = scope.capture();
  const committed: string[] = [];
  let complete!: (value: string) => void;
  const response = new Promise<string>((resolve) => {
    complete = resolve;
  });
  const work = async () => {
    const value = await response;
    if (isCurrent()) committed.push(value);
  };

  const pending = work();
  scope.advance();
  complete('old');
  await pending;
  assert.deepEqual(committed, []);
});

test('the active request can commit and other scopes remain independent', async () => {
  const scope = createRequestGeneration();
  const unrelated = createRequestGeneration();
  const isCurrent = scope.capture();
  const value = await Promise.resolve('current');
  unrelated.advance();
  assert.equal(isCurrent(), true);
  assert.equal(value, 'current');
});
