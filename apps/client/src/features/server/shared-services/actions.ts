import { store } from '@/features/store';
import { getSessionStorageItem, SessionStorageKey } from '@/helpers/storage';
import { getTRPCClient } from '@/lib/trpc';
import {
  getTrpcError,
  type TDesktopSharedServiceAnswer,
  type TDesktopSharedServiceConnection,
  type TDesktopSharedServiceRequest,
  type TSharedServicesState
} from '@sharkord/shared';
import { serverSliceActions } from '../slice';

export const setSharedServicesOpen = (open: boolean) => {
  store.dispatch(serverSliceActions.setSharedServicesOpen(open));
};

export const setSharedServices = (state: TSharedServicesState | null) => {
  store.dispatch(serverSliceActions.setSharedServices(state));
};

export const setSharedServiceConnections = (
  connections: TDesktopSharedServiceConnection[]
) => {
  store.dispatch(serverSliceActions.setSharedServiceConnections(connections));
};

const askServer = async (
  request: TDesktopSharedServiceRequest
): Promise<TDesktopSharedServiceAnswer> => {
  const trpc = getTRPCClient();
  const token = getSessionStorageItem(SessionStorageKey.TOKEN) ?? undefined;

  if (request.type === 'share') {
    return { id: await trpc.sharedServices.share.mutate(request.offer) };
  }

  if (request.type === 'stop') {
    await trpc.sharedServices.stop.mutate({ serviceId: request.serviceId });

    return {};
  }

  if (request.type === 'join') {
    const ticket = await trpc.sharedServices.join.mutate({
      connectionId: request.connectionId
    });

    return { ticket, token };
  }

  const { connectionId, ticket } = await trpc.sharedServices.connect.mutate({
    serviceId: request.serviceId
  });

  return { id: connectionId, ticket, token };
};

// the app has the ports, but only the page is signed in
export const answerSharedServiceRequest = async (
  request: TDesktopSharedServiceRequest
): Promise<TDesktopSharedServiceAnswer> => {
  try {
    return await askServer(request);
  } catch (error) {
    // the app has a text of its own when there is none
    return { error: getTrpcError(error, '') };
  }
};
