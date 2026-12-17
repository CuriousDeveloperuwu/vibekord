import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  filterDisplayAudio,
  getDisplayAudioHints
} from '../display-audio-scope';

const capture = (surface?: string) => {
  let stopped = 0;
  let removed = 0;
  const audio = [
    {
      stop: () => {
        stopped++;
      }
    },
    {
      stop: () => {
        stopped++;
      }
    }
  ];

  const stream = {
    getVideoTracks: () => [
      { getSettings: () => ({ displaySurface: surface }) }
    ],
    getAudioTracks: () => audio,
    removeTrack: () => {
      removed++;
    }
  } as unknown as MediaStream;

  return { stream, counts: () => ({ stopped, removed }) };
};

test('retains audio explicitly granted for a browser tab or monitor', () => {
  for (const surface of ['browser', 'monitor']) {
    const { stream, counts } = capture(surface);
    filterDisplayAudio(stream, true, false);
    assert.deepEqual(counts(), { stopped: 0, removed: 0 });
  }
});

test('rejects native-window and unknown browser audio', () => {
  for (const surface of ['window', undefined, 'unknown']) {
    const { stream, counts } = capture(surface);
    filterDisplayAudio(stream, true, false);
    assert.deepEqual(counts(), { stopped: 2, removed: 2 });
  }
});

test('does not interfere with desktop picker audio when requested', () => {
  const { stream, counts } = capture('window');
  filterDisplayAudio(stream, true, true);
  assert.deepEqual(counts(), { stopped: 0, removed: 0 });
});

test('stops all audio when sharing audio is disabled', () => {
  for (const desktop of [false, true]) {
    const { stream, counts } = capture('browser');
    filterDisplayAudio(stream, false, desktop);
    assert.deepEqual(counts(), { stopped: 2, removed: 2 });
  }
});

test('requests monitor audio but excludes ambiguous window audio in web pickers', () => {
  assert.deepEqual(getDisplayAudioHints(true, false), {
    systemAudio: 'include',
    windowAudio: 'exclude'
  });
  assert.deepEqual(getDisplayAudioHints(false, false), {
    systemAudio: 'exclude',
    windowAudio: 'exclude'
  });
  assert.deepEqual(getDisplayAudioHints(true, true), {});
});
