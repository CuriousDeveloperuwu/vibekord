import { expect, test } from 'bun:test';
import { createProxySlots } from '../helpers';

test('admission stays full until a live request releases its slot', () => {
  const reserve = createProxySlots(2);
  const first = reserve();
  const second = reserve();
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  expect(reserve()).toBeUndefined();

  first?.();
  const third = reserve();
  expect(third).toBeDefined();
  first?.();
  expect(reserve()).toBeUndefined();

  second?.();
  third?.();
  expect(reserve()).toBeDefined();
});
