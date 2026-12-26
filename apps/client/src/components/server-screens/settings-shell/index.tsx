import { useModViewOpen } from '@/features/app/hooks';
import { requestConfirmation } from '@/features/dialogs/actions';
import { useDialogInfo } from '@/features/dialogs/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import { usePreventExit } from '@/hooks/use-prevent-exit';
import { Button, SettingsLayout, type TSettingsEntry } from '@sharkord/ui';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  SettingsFormContext,
  SettingsNavigateContext,
  type TSettingsFormHandle
} from './context';
import { SaveBar } from './save-bar';

type TSettingsShellProps = {
  title: string;
  close: () => void;
  entries: TSettingsEntry[];
  pluginEntries?: TSettingsEntry[];
  switchLabel?: string;
  switchSettings?: () => void;
  embedded?: boolean;
  initialEntryId?: string;
  contentOnly?: boolean;
};

const NO_ENTRIES: TSettingsEntry[] = [];

const SettingsShell = memo(
  ({
    title,
    close,
    entries,
    switchLabel,
    switchSettings,
    embedded,
    pluginEntries = NO_ENTRIES,
    initialEntryId,
    contentOnly
  }: TSettingsShellProps) => {
    const { t } = useTranslation('settings');
    const [selectedId, setSelectedId] = useState(
      () => initialEntryId ?? entries[0]?.id ?? ''
    );
    const [form, setForm] = useState<TSettingsFormHandle | null>(null);
    const { isOpen: isModViewOpen } = useModViewOpen();
    const { isOpen: isDialogOpen } = useDialogInfo();

    const dirty = !!form?.isDirty;
    usePreventExit(dirty);

    useEffect(() => {
      if (!embedded) return;

      const desktopApi = getDesktopApi();
      desktopApi?.setServerSettingsDirty?.(dirty);

      return () => desktopApi?.setServerSettingsDirty?.(false);
    }, [embedded, dirty]);

    // sync selected entry with initialEntryId
    useEffect(() => {
      if (!initialEntryId) return;

      setForm(null);
      setSelectedId(initialEntryId);
    }, [initialEntryId]);

    const allEntries = useMemo(
      () => [...entries, ...pluginEntries],
      [entries, pluginEntries]
    );

    const selectedEntry =
      allEntries.find((entry) => entry.id === selectedId) ?? allEntries[0];

    const confirmLeave = useCallback(async () => {
      if (!form?.isDirty) return true;

      return requestConfirmation({
        title: t('discardChangesTitle'),
        message: t('discardChangesMsg'),
        confirmLabel: t('discardChangesBtn'),
        variant: 'danger'
      });
    }, [form?.isDirty, t]);

    const handleClose = useCallback(async () => {
      if (await confirmLeave()) close();
    }, [confirmLeave, close]);

    const handleSwitch = useCallback(async () => {
      if (switchSettings && (await confirmLeave())) switchSettings();
    }, [switchSettings, confirmLeave]);

    const handleSelect = useCallback(
      async (id: string) => {
        if (id === selectedId) return;

        if (!(await confirmLeave())) return;

        setForm(null);
        setSelectedId(id);
      },
      [confirmLeave, selectedId]
    );

    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;

        // the topmost surface owns escape: a dialog or the mod view closes itself first
        if (isModViewOpen || isDialogOpen) return;

        e.preventDefault();
        handleClose();
      };

      document.addEventListener('keydown', handleKeyDown);

      return () => document.removeEventListener('keydown', handleKeyDown);
    }, [handleClose, isModViewOpen, isDialogOpen]);

    const footer = form?.isDirty && (
      <SaveBar isSaving={form.isSaving} save={form.save} />
    );

    if (contentOnly) {
      return (
        <SettingsFormContext.Provider value={setForm}>
          <SettingsNavigateContext.Provider value={handleSelect}>
            <div
              key={selectedEntry?.id}
              className="h-dvh overflow-y-auto bg-background text-foreground"
            >
              <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
                {selectedEntry?.content}
              </div>
              {footer}
            </div>
          </SettingsNavigateContext.Provider>
        </SettingsFormContext.Provider>
      );
    }

    return (
      <SettingsFormContext.Provider value={setForm}>
        <SettingsNavigateContext.Provider value={handleSelect}>
          <SettingsLayout
            title={title}
            entries={entries}
            pluginEntries={pluginEntries}
            selectedId={selectedEntry?.id ?? ''}
            onSelect={handleSelect}
            onClose={handleClose}
            startOnEntry={!!initialEntryId}
            headerAction={
              switchSettings && (
                <Button variant="outline" size="sm" onClick={handleSwitch}>
                  {switchLabel}
                </Button>
              )
            }
            footer={footer}
          >
            {selectedEntry?.content}
          </SettingsLayout>
        </SettingsNavigateContext.Provider>
      </SettingsFormContext.Provider>
    );
  }
);

export { SettingsShell };
