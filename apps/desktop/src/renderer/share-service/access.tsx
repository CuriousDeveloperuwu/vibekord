import type { TDesktopSharedServiceUser } from '@sharkord/shared';
import { Input, Label, Switch } from '@sharkord/ui';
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

  const handlePublic = useCallback(() => onChange(null), [onChange]);
  const handlePrivate = useCallback(() => onChange([]), [onChange]);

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
    <fieldset className="space-y-3">
      <legend className="mb-2 text-sm font-medium">
        {t('shareService.whoCanJoin')}
      </legend>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name="access"
          checked={allowedUserIds === null}
          onChange={handlePublic}
        />
        {t('shareService.publicDescription')}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name="access"
          checked={allowedUserIds !== null}
          onChange={handlePrivate}
        />
        {t('shareService.privateDescription')}
      </label>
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
    </fieldset>
  );
});

export { Access };
