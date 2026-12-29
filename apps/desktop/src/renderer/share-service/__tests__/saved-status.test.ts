import { describe, expect, test } from 'bun:test';
import type { TSavedService, TServiceCandidate } from '../../../shared/types';
import { getSavedDraft } from '../draft';
import { getSavedStatus } from '../saved-status';

const port = { protocol: 'tcp' as const, port: 25565 };
const otherPort = { protocol: 'tcp' as const, port: 25570 };
const saved: TSavedService = {
  id: 'saved',
  name: 'Our world',
  game: 'Minecraft',
  process: 'java',
  ports: [port],
  allowedUserIds: [2, 3]
};
const candidate: TServiceCandidate = {
  name: 'Minecraft',
  game: 'Minecraft',
  process: 'java',
  ports: [{ ...port, isSuggested: true }]
};
const moved: TServiceCandidate = {
  ...candidate,
  ports: [{ ...otherPort, isSuggested: false }]
};

describe('getSavedStatus', () => {
  test('should only offer what runs as it was saved right away', () => {
    expect(getSavedStatus(saved, undefined, [])).toEqual({ type: 'searching' });
    expect(getSavedStatus(saved, [candidate], [])).toEqual({ type: 'ready' });
    expect(getSavedStatus(saved, [], [])).toEqual({ type: 'closed' });
    expect(
      getSavedStatus(saved, [{ ...candidate, process: 'node' }], [])
    ).toEqual({ type: 'closed' });
  });

  test('should ask again when the port is another one', () => {
    const other = { ...moved, game: undefined };

    expect(getSavedStatus(saved, [other, moved], [])).toEqual({
      type: 'changed',
      candidate: moved
    });
  });

  test('should know what is shared and what was added by hand', () => {
    expect(getSavedStatus(saved, [candidate], [port])).toEqual({
      type: 'shared'
    });
    expect(getSavedStatus({ ...saved, process: undefined }, [], [])).toEqual({
      type: 'manual'
    });
  });
});

describe('getSavedDraft', () => {
  test('should leave out people who are gone', () => {
    expect(getSavedDraft(saved, [2])).toMatchObject({
      savedId: 'saved',
      options: [{ ...port, isShared: true }],
      allowedUserIds: [2]
    });
  });

  test('should not share a new port without asking', () => {
    const { options } = getSavedDraft(saved, [2], moved);

    expect(options).toEqual([{ ...otherPort, isShared: false }]);
  });
});
