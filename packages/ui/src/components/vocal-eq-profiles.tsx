import type { TVoiceEffects } from '@sharkord/shared';
import {
  EQ_PROFILE_LIMIT,
  VOCAL_PRESETS,
  exportApo,
  exportEasyEffects,
  exportNative,
  parseEqFile,
  validateProfile,
  type TEqProfile
} from '@sharkord/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ParametricEqEditor } from './parametric-eq-editor';

const MAX_SAVED = 50;
const saveFile = (name: string, content: string, ext: string) => {
  const url = URL.createObjectURL(
    new Blob([content], {
      type: ext === 'txt' ? 'text/plain' : 'application/json'
    })
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 80) || 'vocal-eq'}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
export const VocalEqProfiles = ({
  settings,
  onApply,
  saved,
  onSaveProfiles
}: {
  settings: TVoiceEffects;
  onApply: (patch: Partial<TVoiceEffects>) => void;
  saved: TEqProfile[];
  onSaveProfiles: (profiles: TEqProfile[]) => void;
}) => {
  const [selection, setSelection] = useState('');
  const [name, setName] = useState('My vocal EQ');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [format, setFormat] = useState('native');
  const [preampDraft, setPreampDraft] = useState<string | null>(null);
  const importSequence = useRef(0);
  useEffect(
    () => () => {
      importSequence.current++;
    },
    []
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const current = useMemo<TEqProfile>(
    () => ({
      name: name.trim() || 'Vocal EQ',
      bands: settings.bands,
      preampDb: settings.preampDb,
      autoHeadroom: settings.autoHeadroom
    }),
    [name, settings.bands, settings.preampDb, settings.autoHeadroom]
  );
  const apply = (p: TEqProfile) => {
    const profile = validateProfile(p);
    onApply({
      eqEnabled: true,
      bands: profile.bands,
      preampDb: profile.preampDb,
      autoHeadroom: profile.autoHeadroom
    });
    setName(profile.name);
    setPreampDraft(null);
    setError('');
  };
  const persist = (next: TEqProfile[]) => {
    try {
      onSaveProfiles(next);
      setError('');
      return true;
    } catch {
      setError('Could not save profiles.');
      return false;
    }
  };
  const importFile = async (file: File) => {
    const seq = ++importSequence.current;
    setError('');
    setNotice('');
    try {
      if (file.size > EQ_PROFILE_LIMIT)
        throw new Error('Profile file exceeds 128 KiB.');
      const result = parseEqFile(await file.text(), file.name);
      if (seq !== importSequence.current) return;
      apply(result.profile);
      setSelection('');
      setNotice(result.note);
    } catch (e) {
      if (seq === importSequence.current)
        setError(e instanceof Error ? e.message : 'Import failed.');
    }
  };
  const select = (value: string) => {
    ++importSequence.current;
    setSelection(value);
    setNotice('');
    const profile = value.startsWith('builtin:')
      ? VOCAL_PRESETS[Number(value.slice(8))]
      : value.startsWith('saved:')
        ? saved[Number(value.slice(6))]
        : undefined;
    if (profile) apply(profile);
  };
  const button =
    'rounded border border-border px-3 py-1 text-xs disabled:opacity-50';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="EQ profile"
          className="min-w-0 flex-1 rounded border border-border bg-background p-2 text-sm"
          value={selection}
          onChange={(e) => select(e.currentTarget.value)}
        >
          <option value="">Custom / choose profile</option>
          <optgroup label="Built-in vocal profiles">
            {VOCAL_PRESETS.map((p, i) => (
              <option key={p.name} value={`builtin:${i}`}>
                {p.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="My profiles">
            {saved.map((p, i) => (
              <option key={`${i}:${p.name}`} value={`saved:${i}`}>
                {p.name}
              </option>
            ))}
          </optgroup>
        </select>
        <button
          type="button"
          className={button}
          disabled={!selection.startsWith('saved:')}
          onClick={() => {
            const i = Number(selection.slice(6));
            if (persist(saved.filter((_, index) => index !== i))) {
              setSelection('');
              setNotice('Saved profile removed.');
            }
          }}
        >
          Delete profile
        </button>
      </div>
      <ParametricEqEditor
        profile={current}
        onChange={(bands) => {
          setSelection('');
          onApply({ bands });
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-xs">
          Preamp (dB)
          <input
            className="w-20 rounded border border-border bg-background px-2 py-1"
            type="number"
            min={-60}
            max={12}
            step={0.5}
            value={preampDraft ?? Number(settings.preampDb.toFixed(1))}
            onChange={(e) => setPreampDraft(e.currentTarget.value)}
            onBlur={(e) => {
              const v = e.currentTarget.valueAsNumber;
              if (Number.isFinite(v))
                onApply({ preampDb: Math.max(-60, Math.min(12, v)) });
              setPreampDraft(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
        </label>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={settings.autoHeadroom}
            onChange={(e) => onApply({ autoHeadroom: e.currentTarget.checked })}
          />{' '}
          Auto headroom
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Profile name"
          className="min-w-0 flex-1 rounded border border-border bg-background p-2 text-sm"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <button
          type="button"
          className={button}
          onClick={() => {
            try {
              const profile = validateProfile({ ...current, name });
              const index = saved.findIndex(
                (p) => p.name.toLowerCase() === profile.name.toLowerCase()
              );
              if (
                index >= 0 &&
                !window.confirm(`Replace saved profile “${profile.name}”?`)
              )
                return;
              if (index < 0 && saved.length >= MAX_SAVED)
                throw new Error('Maximum 50 saved profiles.');
              const next =
                index >= 0
                  ? saved.map((p, i) => (i === index ? profile : p))
                  : [...saved, profile];
              if (persist(next)) {
                setSelection(`saved:${index >= 0 ? index : next.length - 1}`);
                setNotice('Profile saved.');
              }
            } catch (e) {
              setError(
                e instanceof Error ? e.message : 'Could not save profile.'
              );
            }
          }}
        >
          Save profile
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept=".txt,.json,text/plain,application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void importFile(f);
          }}
        />
        <button
          type="button"
          className={button}
          onClick={() => inputRef.current?.click()}
        >
          Import file
        </button>
        <select
          aria-label="Export format"
          className="rounded border border-border bg-background px-2 py-1 text-xs"
          value={format}
          onChange={(e) => setFormat(e.currentTarget.value)}
        >
          <option value="native">Vibekord JSON</option>
          <option value="apo">Equalizer APO TXT</option>
          <option value="easy">EasyEffects JSON</option>
        </select>
        <button
          type="button"
          className={button}
          onClick={() => {
            try {
              const p = validateProfile(current);
              saveFile(
                p.name,
                format === 'apo'
                  ? exportApo(p)
                  : format === 'easy'
                    ? exportEasyEffects(p)
                    : exportNative(p),
                format === 'apo' ? 'txt' : 'json'
              );
              setError('');
              setNotice('Profile exported.');
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Export failed.');
            }
          }}
        >
          Export
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        notice && (
          <p role="status" className="text-xs text-muted-foreground">
            {notice}
          </p>
        )
      )}
    </div>
  );
};
