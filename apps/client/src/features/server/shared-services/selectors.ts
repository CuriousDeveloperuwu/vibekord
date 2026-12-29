import type { IRootState } from '@/features/store';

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
