import { testMonitorStore } from '@/helpers/audio-worklet/microphone-monitor';
import { voiceEffectsStore } from '@/helpers/audio-worklet/voice-effects';
import { VoiceEffectsEditor } from '@sharkord/ui';
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { loadLocalEqProfiles, saveLocalEqProfiles } from './vocal-eq-profiles';

export const VoiceEffectsSettings = () => {
  const { t } = useTranslation('settings');
  const settings = useSyncExternalStore(
    voiceEffectsStore.subscribe,
    voiceEffectsStore.getSnapshot,
    voiceEffectsStore.getSnapshot
  );
  const [profiles, setProfiles] = useState(loadLocalEqProfiles);
  return (
    <VoiceEffectsEditor
      settings={settings}
      deEsserLabel={t('deEsser')}
      adaptiveGainLabel={t('adaptiveGain')}
      savedProfiles={profiles}
      onApply={(patch) =>
        voiceEffectsStore.set({ ...voiceEffectsStore.getSnapshot(), ...patch })
      }
      onSaveProfiles={(next) => {
        saveLocalEqProfiles(next);
        setProfiles(next);
      }}
      onReset={voiceEffectsStore.reset}
    />
  );
};

export const MicrophoneMonitorSwitch = ({
  isTesting
}: {
  isTesting: boolean;
}) => {
  const raw = useSyncExternalStore(
    testMonitorStore.subscribe,
    testMonitorStore.getSnapshot,
    testMonitorStore.getSnapshot
  );
  if (!isTesting) return null;
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <button
          type="button"
          aria-pressed={!raw}
          className={`rounded border px-3 py-1 text-xs ${!raw ? 'bg-muted font-semibold' : ''}`}
          onClick={() => testMonitorStore.set(false)}
        >
          A · Processed
        </button>
        <button
          type="button"
          aria-pressed={raw}
          className={`rounded border px-3 py-1 text-xs ${raw ? 'bg-muted font-semibold' : ''}`}
          onClick={() => testMonitorStore.set(true)}
        >
          B · Before app DSP
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Local playback only. Use headphones. Browser/OS echo cancellation, gain
        control and noise suppression may still affect B.
      </p>
    </div>
  );
};
