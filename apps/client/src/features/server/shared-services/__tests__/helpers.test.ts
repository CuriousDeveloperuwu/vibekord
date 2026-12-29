import type { TSharedServicesState } from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import { createServiceWatcher } from '../helpers';

const getState = (...ids: string[]): TSharedServicesState => ({
  canShare: true,
  canUse: true,
  services: ids.map((id) => ({
    id,
    userId: 2,
    name: 'Factorio',
    ports: [{ protocol: 'udp', port: 34197 }],
    isOwn: id.startsWith('own'),
    isRestricted: false,
    connectedUserIds: []
  }))
});

describe('createServiceWatcher', () => {
  test('should only report what others start to share later', () => {
    const watch = createServiceWatcher();

    expect(watch(getState('old'))).toEqual([]);

    const found = watch(getState('old', 'own', 'new'));

    expect(found.map(({ id }) => id)).toEqual(['new']);
    expect(watch(getState('old', 'own', 'new'))).toEqual([]);
  });

  test('should start again after the access was taken away', () => {
    const watch = createServiceWatcher();

    watch(getState());
    watch(null);

    expect(watch(getState('old'))).toEqual([]);
  });
});
