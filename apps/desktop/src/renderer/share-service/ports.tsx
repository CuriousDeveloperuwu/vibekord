import {
  isSameSharedServicePort,
  zSharedServicePort,
  type TSharedServicePort
} from '@sharkord/shared';
import { Button, Input, Label, Switch } from '@sharkord/ui';
import { memo, useCallback, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TPortOption } from './draft';

type TPortRowProps = {
  option: TPortOption;
  hint?: string;
  onToggle: (port: TSharedServicePort) => void;
};

const PortRow = memo(({ option, hint, onToggle }: TPortRowProps) => {
  const id = `${option.protocol}-${option.port}`;

  const handleChange = useCallback(() => onToggle(option), [onToggle, option]);

  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <Label htmlFor={id}>
          {`${option.protocol.toUpperCase()} ${option.port}`}
        </Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch
        id={id}
        checked={option.isShared}
        onCheckedChange={handleChange}
      />
    </div>
  );
});

type TPortsProps = {
  options: TPortOption[];
  onChange: (options: TPortOption[]) => void;
};

const Ports = memo(({ options, onChange }: TPortsProps) => {
  const { t } = useTranslation();
  const [protocol, setProtocol] =
    useState<TSharedServicePort['protocol']>('tcp');
  const [draft, setDraft] = useState('');

  // the order stays, so it is also the first one for those who join
  const [onlyPort, ...others] = options;
  const gamePort =
    options.find(({ isShared }) => isShared) ??
    (others.length === 0 ? onlyPort : undefined);

  const getHint = (option: TPortOption) => {
    // several are open, and the person has not picked one yet
    if (!gamePort) return undefined;

    return option === gamePort
      ? t('shareService.gamePort')
      : t('shareService.additionalPort');
  };

  const parsed = zSharedServicePort.safeParse({
    protocol,
    port: draft.trim() === '' ? undefined : Number(draft)
  });

  const handleToggle = useCallback(
    (port: TSharedServicePort) => {
      onChange(
        options.map((option) =>
          isSameSharedServicePort(option, port)
            ? { ...option, isShared: !option.isShared }
            : option
        )
      );
    },
    [options, onChange]
  );

  const handleProtocolChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) =>
      setProtocol(event.target.value === 'udp' ? 'udp' : 'tcp'),
    []
  );

  const handleDraftChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => setDraft(event.target.value),
    []
  );

  const handleAdd = useCallback(() => {
    if (!parsed.success) return;

    const rest = options.filter(
      (option) => !isSameSharedServicePort(option, parsed.data)
    );

    onChange([...rest, { ...parsed.data, isShared: true }]);
    setDraft('');
  }, [parsed, options, onChange]);

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium">{t('shareService.ports')}</h2>
      <p className="text-xs text-muted-foreground">
        {t('shareService.portsDescription')}
      </p>
      <p className="text-xs text-muted-foreground">
        {t('shareService.portsWarning')}
      </p>
      {options.map((option) => (
        <PortRow
          key={`${option.protocol} ${option.port}`}
          option={option}
          hint={getHint(option)}
          onToggle={handleToggle}
        />
      ))}
      {gamePort && (
        <div className="pt-2">
          <h3 className="text-sm font-medium">
            {t('shareService.additionalPorts')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t('shareService.additionalPortsDescription')}
          </p>
        </div>
      )}
      <div className="flex items-center gap-2">
        <select
          aria-label={t('shareService.protocol')}
          className="rounded border bg-background px-3 py-2 text-sm text-foreground"
          value={protocol}
          onChange={handleProtocolChange}
        >
          <option value="tcp">TCP</option>
          <option value="udp">UDP</option>
        </select>
        <Input
          inputMode="numeric"
          aria-label={t('shareService.port')}
          placeholder={t('shareService.port')}
          value={draft}
          onChange={handleDraftChange}
          onEnter={handleAdd}
        />
        <Button
          variant="outline"
          onClick={handleAdd}
          disabled={!parsed.success}
        >
          {t('shareService.addPort')}
        </Button>
      </div>
    </section>
  );
});

export { Ports };
