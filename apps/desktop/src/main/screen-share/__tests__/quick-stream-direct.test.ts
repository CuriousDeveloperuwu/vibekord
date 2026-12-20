import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  findFocusedSource,
  quickShortcutFingerprint,
  type TGameWindowIdentity
} from '../quick-stream-model';

const identity: TGameWindowIdentity = {
  sourceId: 'window:42:0',
  pid: 987,
  started: '100',
  executable: '/opt/browser',
  gameExecutable: '/opt/browser'
};
const focused = { id: 'window:42:0', name: 'Browser' };
const other = { id: 'window:43:0', name: 'Another application' };
const monitor = { id: 'screen:0:0', name: 'Monitor' };

test('Quick Stream accepts focused non-game windows without a profile', () => {
  assert.equal(
    findFocusedSource(identity, [other, focused, monitor], []),
    focused
  );
});
test('Quick Stream never guesses a source', () => {
  for (const sources of [[], [other], [monitor], [focused, focused]]) {
    assert.equal(findFocusedSource(identity, sources, []), undefined);
  }
  assert.equal(findFocusedSource(undefined, [focused], []), undefined);
  assert.equal(findFocusedSource(identity, [focused], [987]), undefined);
  assert.equal(
    findFocusedSource({ ...identity, sourceId: monitor.id }, [monitor], []),
    undefined
  );
});
test('shortcut consent is bound to the exact set of registered accelerators', () => {
  const first = quickShortcutFingerprint(['Ctrl+F10', 'Ctrl+F11']);
  assert.equal(
    first,
    quickShortcutFingerprint(['Ctrl+F11', 'Ctrl+F10', 'Ctrl+F10'])
  );
  assert.notEqual(first, quickShortcutFingerprint(['Ctrl+F10']));
  assert.notEqual(first, quickShortcutFingerprint(['Ctrl+F10', 'F12']));
});
