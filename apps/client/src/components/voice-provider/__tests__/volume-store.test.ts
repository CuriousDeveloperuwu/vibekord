import { expect, mock, test } from 'bun:test';
import { getUserScreenVolumeKey } from '../helpers';
import { createVolumeStore } from '../volume-store';

test('volume changes notify only listeners for the changed stream', () => {
  const persist = mock(() => {});
  const store = createVolumeStore({}, new Set(), false, persist);
  const first = mock(() => {});
  const second = mock(() => {});
  const unsubscribe = store.subscribe('user-1', first);
  store.subscribe('user-2', second);

  store.setVolume('user-1', 42);
  store.setVolume('user-1', 42);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).not.toHaveBeenCalled();
  expect(persist).toHaveBeenCalledTimes(1);
  expect(persist).toHaveBeenLastCalledWith({ 'user-1': 42 });

  store.toggleMute('user-1');
  expect(store.getVolume('user-1')).toBe(0);
  unsubscribe();
  store.toggleMute('user-1');
  expect(store.getVolume('user-1')).toBe(42);
  expect(first).toHaveBeenCalledTimes(2);
});

test('default changes notify only streams whose resolved volume changes', () => {
  const screen = getUserScreenVolumeKey(3);
  const stored = getUserScreenVolumeKey(4);
  const store = createVolumeStore({ [stored]: 75 }, new Set(), false, () => {});
  const changed = mock(() => {});
  const untouched = mock(() => {});
  store.subscribe(screen, changed);
  store.subscribe(stored, untouched);
  store.subscribe('user-3', untouched);

  store.setDefaults(new Set(), true);
  expect(store.getVolume(screen)).toBe(0);
  expect(store.getVolume(stored)).toBe(75);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(untouched).not.toHaveBeenCalled();
});
