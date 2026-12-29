import { useUsernames } from '@/features/server/users/hooks';
import { useMemo } from 'react';

const useGuestNames = (userIds: number[]) => {
  const usernames = useUsernames();

  return useMemo(
    () => userIds.map((userId) => usernames[userId] ?? ''),
    [userIds, usernames]
  );
};

export { useGuestNames };
