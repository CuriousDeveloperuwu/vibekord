import type { IRootState } from '@/features/store';
import { createSelector } from '@reduxjs/toolkit';
import {
  DELETED_USER_IDENTITY_AND_NAME,
  type TDesktopSharedServiceUser
} from '@sharkord/shared';
import { ownUserIdSelector, usersSelector } from '../users/selectors';

export const sharedServicesSelector = (state: IRootState) =>
  state.server.sharedServices;

export const sharedServicesOpenSelector = (state: IRootState) =>
  state.server.sharedServicesOpen;

export const sharedServiceConnectionsSelector = (state: IRootState) =>
  state.server.sharedServiceConnections;

export const sharedServiceAddressSelector = (
  state: IRootState,
  serviceId: string
) => {
  const connections = sharedServiceConnectionsSelector(state);
  const connection = connections.find((entry) => entry.serviceId === serviceId);

  return connection?.address;
};

/** who can be picked for a service */
export const sharedServiceUsersSelector = createSelector(
  [usersSelector, ownUserIdSelector],
  (users, ownUserId): TDesktopSharedServiceUser[] =>
    users
      .filter(
        ({ id, name, banned }) =>
          id !== ownUserId && !banned && name !== DELETED_USER_IDENTITY_AND_NAME
      )
      .map(({ id, name }) => ({ id, name }))
);
