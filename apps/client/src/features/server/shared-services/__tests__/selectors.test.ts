import type { IRootState } from '@/features/store';
import { DELETED_USER_IDENTITY_AND_NAME } from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import { sharedServiceUsersSelector } from '../selectors';

describe('sharedServiceUsersSelector', () => {
  test('should only offer people who can join', () => {
    const state = {
      server: {
        ownUserId: 1,
        users: [
          { id: 1, name: 'me', banned: false },
          { id: 2, name: 'friend', banned: false },
          { id: 3, name: 'banned', banned: true },
          { id: 4, name: DELETED_USER_IDENTITY_AND_NAME, banned: false }
        ]
      }
    } as unknown as IRootState;

    expect(sharedServiceUsersSelector(state)).toEqual([
      { id: 2, name: 'friend' }
    ]);
  });
});
