import { describe, expect, test } from 'bun:test';
import {
  getVisiblePinnedCardId,
  getVisibleVoiceCards
} from '../voice-stage-layout';

const active = { id: 'screen-1', hasVideo: true, paused: false };
const paused = { id: 'screen-2', hasVideo: true, paused: true };
const other = { id: 'screen-3', hasVideo: true, paused: false };
const voice = { id: 'user-1', hasVideo: false, paused: true };

describe('voice stage visibility', () => {
  test('removes only the manually paused video when the toggle is enabled', () => {
    expect(getVisibleVoiceCards([active, paused, other], false, true)).toEqual({
      visibleCards: [active, other],
      hiddenPausedCount: 1
    });
  });
  test('new paused screen shares stay visible until the grace period expires', () => {
    const fresh = { ...paused, graceSeconds: 5 };
    const expired = { ...paused, graceSeconds: 0 };

    expect(getVisibleVoiceCards([active, fresh], false, true)).toEqual({
      visibleCards: [active, fresh],
      hiddenPausedCount: 0
    });
    expect(getVisibleVoiceCards([active, expired], false, true)).toEqual({
      visibleCards: [active],
      hiddenPausedCount: 1
    });
  });
  test('show paused restores the card without resuming it', () => {
    expect(getVisibleVoiceCards([active, paused], false, false)).toEqual({
      visibleCards: [active, paused],
      hiddenPausedCount: 0
    });
  });
  test('audio-only users remain eligible regardless of stale video pause state', () => {
    expect(
      getVisibleVoiceCards([active, voice], false, true).visibleCards
    ).toEqual([active, voice]);
  });
  test('all paused can produce an empty grid and a recovery count', () => {
    expect(getVisibleVoiceCards([paused, voice], true, true)).toEqual({
      visibleCards: [],
      hiddenPausedCount: 1
    });
  });
  test('an audio-only channel is not emptied by hide non-video participants', () => {
    expect(getVisibleVoiceCards([voice], true, true).visibleCards).toEqual([
      voice
    ]);
  });
  test('a hidden pin does not force the remaining cards into pinned layout', () => {
    expect(
      getVisiblePinnedCardId([active, other], paused.id, false)
    ).toBeUndefined();
  });
  test('grid fullscreen temporarily ignores a valid pin', () => {
    expect(
      getVisiblePinnedCardId([active, other], active.id, true)
    ).toBeUndefined();
    expect(getVisiblePinnedCardId([active, other], active.id, false)).toBe(
      active.id
    );
  });
});
