import type { IRootState } from '@/features/store';
import { useSelector } from 'react-redux';
import {
  ownSharedServiceSelector,
  sharedServiceConnectionSelector,
  sharedServicesDirectSelector,
  sharedServicesOpenSelector,
  sharedServicesSelector,
  sharedServiceUsersSelector
} from './selectors';

export const useSharedServices = () => useSelector(sharedServicesSelector);

export const useSharedServicesOpen = () =>
  useSelector(sharedServicesOpenSelector);

export const useSharedServiceConnection = (serviceId: string) =>
  useSelector((state: IRootState) =>
    sharedServiceConnectionSelector(state, serviceId)
  );

export const useOwnSharedService = (serviceId: string) =>
  useSelector((state: IRootState) =>
    ownSharedServiceSelector(state, serviceId)
  );

export const useSharedServicesDirect = () =>
  useSelector(sharedServicesDirectSelector);

export const useSharedServiceUsers = () =>
  useSelector(sharedServiceUsersSelector);
