import type { IRootState } from '@/features/store';
import { useSelector } from 'react-redux';
import {
  sharedServiceAddressSelector,
  sharedServicesOpenSelector,
  sharedServicesSelector,
  sharedServiceUsersSelector
} from './selectors';

export const useSharedServices = () => useSelector(sharedServicesSelector);

export const useSharedServicesOpen = () =>
  useSelector(sharedServicesOpenSelector);

export const useSharedServiceAddress = (serviceId: string) =>
  useSelector((state: IRootState) =>
    sharedServiceAddressSelector(state, serviceId)
  );

export const useSharedServiceUsers = () =>
  useSelector(sharedServiceUsersSelector);
