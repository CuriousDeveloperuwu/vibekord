import type { TDesktopSharedServiceUser } from '@sharkord/shared';
import { Group, Input, Label, Switch } from '@sharkord/ui';
import { memo, useCallback, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';

type TUserRowProps = {
  user: TDesktopSharedServiceUser;
  isAllowed: boolean;
  onToggle: (userId: number) => void;
};

const UserRow = memo(({ user, isAllowed, onToggle }: TUserRowProps) => {
  const id = `user-${user.id}`;

  const handleChange = useCallback(
    () => onToggle(user.id),
    [onToggle, user.id]
  );

  return (
    <div className="flex items-center justify-between gap-4">
      <Label htmlFor={id} className="truncate">
        {user.name}
      </Label>
      <Switch id={id} checked={isAllowed} onCheckedChange={handleChange} />
    </div>
  );
});

type TAccessProps = {
  users: TDesktopSharedServiceUser[];
  // null lets everyone in who may use shared services
  allowedUserIds: number[] | null;
  onChange: (allowedUserIds: number[] | null) => void;
};

const Access = memo(({ users, allowedUserIds, onChange }: TAccessProps) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');

  const handleEveryoneChange = useCallback(
    (isEveryone: boolean) => onChange(isEveryone ? null : []),
    [onChange]
  );

  const handleSearchChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setSearch(event.target.value),
    []
  );

  const handleToggle = useCallback(
    (userId: number) => {
      const current = allowedUserIds ?? [];

      onChange(
        current.includes(userId)
          ? current.filter((id) => id !== userId)
          : [...current, userId]
      );
    },
    [allowedUserIds, onChange]
  );

  const query = search.trim().toLowerCase();

  return (
    <section className="space-y-3">
      <Group
        label={t('shareService.everyone')}
        description={t('shareService.everyoneDescription')}
      >
        <Switch
          aria-label={t('shareService.everyone')}
          checked={allowedUserIds === null}
          onCheckedChange={handleEveryoneChange}
        />
      </Group>
      {allowedUserIds && (
        <>
          <Input
            aria-label={t('shareService.searchUsers')}
            placeholder={t('shareService.searchUsers')}
            value={search}
            onChange={handleSearchChange}
          />
          <div className="max-h-40 space-y-2 overflow-y-auto pr-1">
            {users
              .filter(({ name }) => name.toLowerCase().includes(query))
              .map((user) => (
                <UserRow
                  key={user.id}
                  user={user}
                  isAllowed={allowedUserIds.includes(user.id)}
                  onToggle={handleToggle}
                />
              ))}
          </div>
        </>
      )}
    </section>
  );
});

export { Access };
