import {
  notifyPrivateServicesSelector,
  notifyPublicServicesSelector
} from '@/features/app/selectors';
import { store } from '@/features/store';
import { resolveServerUrl } from '@/helpers/get-file-url';
import { getSessionStorageItem, SessionStorageKey } from '@/helpers/storage';
import { i18n } from '@/i18n';
import { notify } from '@/lib/notifications';
import { getTRPCClient } from '@/lib/trpc';
import {
  getTrpcError,
  type TDesktopOwnSharedService,
  type TDesktopSharedServiceAnswer,
  type TDesktopSharedServiceConnection,
  type TDesktopSharedServiceRequest,
  type TSharedService,
  type TSharedServicesState
} from '@sharkord/shared';
import { serverNameSelector } from '../selectors';
import { serverSliceActions } from '../slice';
import { isOwnUserSelector, userByIdSelector } from '../users/selectors';
import { sharedServicesOpenSelector } from './selectors';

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

export const setOwnSharedServices = (services: TDesktopOwnSharedService[]) => {
  store.dispatch(serverSliceActions.setOwnSharedServices(services));
};

export const notifySharedService = (service: TSharedService) => {
  const state = store.getState();
  const { name, userId, icon, isRestricted } = service;
  const isEnabled = isRestricted
    ? notifyPrivateServicesSelector(state)
    : notifyPublicServicesSelector(state);
  const isOpen = sharedServicesOpenSelector(state);
  const host = userByIdSelector(state, userId);
  const isOwnUser = isOwnUserSelector(state, userId);

  if (!isEnabled || !host || isOwnUser) return;
  if (isOpen && document.hasFocus()) return;

  const server = serverNameSelector(state);

  notify({
    title: isRestricted
      ? i18n.t('sidebar:privateServiceShared', { user: host.name, name })
      : i18n.t('sidebar:publicServiceShared', { user: host.name, name }),
    body: isRestricted
      ? i18n.t('sidebar:privateServiceOn', { server })
      : i18n.t('sidebar:publicServiceOn', { server }),
    icon: icon && resolveServerUrl(icon),
    target: { type: 'shared-services' }
  });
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
