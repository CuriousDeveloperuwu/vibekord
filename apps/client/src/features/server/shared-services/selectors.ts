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

export const sharedServiceConnectionSelector = (
  state: IRootState,
  serviceId: string
) => {
  const connections = sharedServiceConnectionsSelector(state);

  return connections.find((entry) => entry.serviceId === serviceId);
};

export const ownSharedServiceSelector = (
  state: IRootState,
  serviceId: string
) =>
  state.server.ownSharedServices.find((entry) => entry.serviceId === serviceId);

/** the server allows direct connections */
export const sharedServicesDirectSelector = (state: IRootState) =>
  !!state.server.sharedServices?.direct;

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
