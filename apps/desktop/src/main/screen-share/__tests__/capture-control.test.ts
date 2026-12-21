import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { parseSourceSwitchReply } from '../capture-control';

test('only an explicit matching helper reply describes a cancelled switch', () => {
  assert.deepEqual(
    parseSourceSwitchReply('managed\tsource-switch\t42\tcancelled'),
    {
      id: '42',
      success: false,
      cancelled: true
    }
  );
  assert.deepEqual(
    parseSourceSwitchReply('managed\tsource-switch\t42\tfailed'),
    {
      id: '42',
      success: false,
      cancelled: false
    }
  );
  assert.deepEqual(parseSourceSwitchReply('managed\tsource-switch\t42\tok'), {
    id: '42',
    success: true,
    cancelled: false
  });
  for (const line of [
    'managed\tsource-switch\t42\ttimed-out',
    'managed\tsource-switch\t42\tcancelled\n',
    'managed\tsource-switch\t42\tcancelled or failed',
    'managed\tsource-switch\t-1\tcancelled',
    'managed\tportal-picker-cancelled'
  ])
    assert.equal(parseSourceSwitchReply(line), undefined);
});
