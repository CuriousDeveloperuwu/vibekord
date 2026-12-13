import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  observeStreamVisibility,
  shouldShowStream
} from '../stream-visibility';

const visible = {
  intersecting: true,
  documentHidden: false,
  canObservePictureInPicture: true,
  pictureInPicture: false,
  inFullscreen: true
};

test('visibility policy preserves PiP and browsers with opaque PiP', () => {
  assert.equal(shouldShowStream(visible), true);
  assert.equal(shouldShowStream({ ...visible, intersecting: false }), false);
  assert.equal(shouldShowStream({ ...visible, documentHidden: true }), false);
  assert.equal(shouldShowStream({ ...visible, inFullscreen: false }), false);
  assert.equal(
    shouldShowStream({
      ...visible,
      intersecting: false,
      documentHidden: true,
      inFullscreen: false,
      pictureInPicture: true
    }),
    true
  );
  assert.equal(
    shouldShowStream({
      ...visible,
      documentHidden: true,
      canObservePictureInPicture: false
    }),
    true
  );
});

test('visibility subscriptions debounce hiding, resume PiP, and clean up once', () => {
  const originalObserver = globalThis.IntersectionObserver;
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = new Map<number, () => void>();
  let nextTimer = 0;
  let callback: IntersectionObserverCallback | undefined;
  let disconnected = false;
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    pictureInPictureElement: null as EventTarget | null,
    fullscreenElement: null as { contains: () => boolean } | null
  });
  const element = Object.assign(new EventTarget(), { ownerDocument: doc });
  const video = element as unknown as HTMLVideoElement;
  const changes: boolean[] = [];
  const flush = () => {
    const jobs = [...timers.values()];
    timers.clear();
    jobs.forEach((job) => job());
  };
  const intersection = (isIntersecting: boolean) => {
    callback?.(
      [
        {
          target: video,
          isIntersecting
        } as unknown as IntersectionObserverEntry
      ],
      {} as IntersectionObserver
    );
  };
  let cleanup: (() => void) | undefined;
  try {
    globalThis.IntersectionObserver = class {
      constructor(fn: IntersectionObserverCallback) {
        callback = fn;
      }
      observe() {}
      disconnect() {
        disconnected = true;
      }
    } as unknown as typeof IntersectionObserver;
    globalThis.setTimeout = ((fn: () => void) => {
      timers.set(++nextTimer, fn);
      return nextTimer;
    }) as unknown as typeof setTimeout;
    globalThis.clearTimeout = ((id: number) => {
      timers.delete(id);
    }) as unknown as typeof clearTimeout;
    cleanup = observeStreamVisibility(video, (value) => changes.push(value));
    intersection(true);
    intersection(false);
    const firstTimer = [...timers.keys()];
    intersection(false);
    assert.deepEqual([...timers.keys()], firstTimer);
    intersection(true);
    flush();
    assert.deepEqual(changes, [true]);

    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    flush();
    assert.deepEqual(changes, [true, false]);
    doc.pictureInPictureElement = element;
    element.dispatchEvent(new Event('enterpictureinpicture'));
    assert.deepEqual(changes, [true, false, true]);
    doc.pictureInPictureElement = null;
    element.dispatchEvent(new Event('leavepictureinpicture'));
    flush();
    assert.deepEqual(changes, [true, false, true, false]);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(changes, [true, false, true, false, true]);
    doc.fullscreenElement = { contains: () => false };
    doc.dispatchEvent(new Event('fullscreenchange'));
    flush();
    assert.equal(changes.at(-1), false);
    doc.fullscreenElement = null;
    doc.dispatchEvent(new Event('fullscreenchange'));
    assert.equal(changes.at(-1), true);
    cleanup();
    cleanup();
    intersection(true);
    doc.dispatchEvent(new Event('visibilitychange'));
    flush();
    assert.deepEqual(changes, [
      true,
      false,
      true,
      false,
      true,
      false,
      true,
      false
    ]);
    assert.equal(disconnected, true);
    assert.equal(timers.size, 0);
  } finally {
    cleanup?.();
    globalThis.IntersectionObserver = originalObserver;
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});
