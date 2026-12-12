import {
  createDefaultVoiceEffects,
  GLOBAL_CODECS, GLOBAL_CONTENT_HINTS, GLOBAL_CURSORS, GLOBAL_MEDIA_FILE_LIMIT,
  GLOBAL_NOISE_MODES, GLOBAL_RESOLUTIONS, normalizeVoiceEffects, parseGlobalMediaPreferences, normalizeDesktopMedia,
  type TGlobalDeviceSettings, type TGlobalMediaPreferences, type TPreferredDevices,
  streamBitrateBounds, STREAM_MAX_FPS
} from '@sharkord/shared';
import { Button, SettingsSection, VoiceEffectsEditor, StreamValueSlider, Switch } from '@sharkord/ui';
import { useEffect, useRef, useState } from 'react';
import { useGlobalMediaDraft } from './use-global-media-draft';
import { useLocalMediaDevices } from './use-local-media-devices';
import { DesktopMicrophoneTest } from './desktop-microphone-test';
import type { TDesktopSettings, TServer } from '../../shared/types';

const choiceLabels: Record<string, string> = {
  none: 'Off', standard: 'WebRTC', rnnoise: 'RNNoise', deepfilternet: 'DeepFilterNet3',
  auto: 'Auto', 'video/VP8': 'VP8', 'video/VP9': 'VP9', 'video/H264': 'H.264',
  'video/H264-high': 'H.264 High', 'video/AV1': 'AV1', always: 'Always',
  motion: 'Motion', never: 'Never', detail: 'Detail'
};
const fieldClass = 'rounded border border-border bg-background px-2 py-1 text-sm';
const Choice = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange: (value: T) => void }) =>
  <label className="flex flex-col gap-1 text-sm">{label}<select className={fieldClass} value={value}
    onChange={event => { const next = options.find(option => option === event.currentTarget.value); if (next !== undefined) onChange(next); }}>
    {options.map(option => <option value={option} key={option}>{choiceLabels[option] ?? option}</option>)}
  </select></label>;
const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) =>
  <div className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Switch aria-label={label} checked={checked} onCheckedChange={onChange} /></div>;
const PreferredDevice = ({ label, value, devices, kind, onChange }: { label: string; value: string | null; devices: MediaDeviceInfo[]; kind: MediaDeviceKind; onChange: (value: string) => void }) => {
  const named = devices.filter(d => d.kind === kind && d.label && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications');
  const unique = named.filter(d => named.filter(other => other.label === d.label).length === 1).sort((a, b) => a.label.localeCompare(b.label));
  const selected = value ?? '';
  const missing = selected !== '' && !unique.some(d => d.label === selected);
  const systemDefault = devices.find(d => d.kind === kind && d.deviceId === 'default');
  return <label className="flex flex-col gap-1 text-sm">{label}
    <select className={fieldClass} value={selected} onChange={event => onChange(event.currentTarget.value)}>
      <option value="">{systemDefault?.label || 'System default'}</option>
      {missing && <option value={selected}>{selected} (unavailable)</option>}
      {unique.map(device => <option key={device.deviceId} value={device.label}>{device.label}</option>)}
    </select>
  </label>;
};
const download = (value: TGlobalMediaPreferences) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'vibekord-media-settings.json'; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
export const GlobalMediaSettings = ({ settings, section }: { settings: TDesktopSettings; servers: TServer[]; section: 'voice' | 'camera' | 'streaming' }) => {
  const { draft, update: setDraft, error: saveError, retry } = useGlobalMediaDraft(settings);
  const { devices, refresh, requestAccess, busy, error: deviceError } = useLocalMediaDevices(section !== 'streaming');
  const [error, setError] = useState('');
  const [importKey, setImportKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  useEffect(() => () => { sequence.current += 1; }, []);
  const patch = <K extends keyof TGlobalDeviceSettings>(key: K, value: TGlobalDeviceSettings[K]) => setDraft(previous => ({ ...previous, devices: { ...previous.devices, [key]: value } }));
  const prefer = (key: keyof TPreferredDevices, value: string) => setDraft(previous => ({ ...previous, preferredDevices: { ...previous.preferredDevices, [key]: value } }));
  const importFile = async (file: File) => {
    const request = ++sequence.current;
    try {
      if (file.size > GLOBAL_MEDIA_FILE_LIMIT) throw new Error('Settings file exceeds 256 KiB.');
      const next = parseGlobalMediaPreferences(JSON.parse(await file.text()));
      if (!next) throw new Error('Invalid or unsupported media settings file.');
      if (request !== sequence.current) return;
      setDraft(() => normalizeDesktopMedia(next)); setImportKey(key => key + 1); setError('');
    } catch (e) { if (request === sequence.current) setError(e instanceof Error ? e.message : 'Import failed.'); }
  };
  const d = draft.devices;
  return <SettingsSection title={section === 'voice' ? 'Voice & Audio' : section === 'camera' ? 'Camera' : 'Streaming'}>
    <div className="space-y-4" key={importKey}>
      {section === 'voice' ? <>
        <PreferredDevice devices={devices} kind="audioinput" label="Microphone" value={draft.preferredDevices.microphone} onChange={value => prefer('microphone', value)} />
        <PreferredDevice devices={devices} kind="audiooutput" label="Playback device" value={draft.preferredDevices.playback} onChange={value => prefer('playback', value)} />
        {!devices.some(device => device.kind === 'audioinput' && device.label) &&
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void requestAccess('audio')}>Enable audio devices</Button>}
        <Choice label="Noise suppression" options={GLOBAL_NOISE_MODES} value={d.noiseSuppression} onChange={value => patch('noiseSuppression', value)} />
        <Toggle label="Echo cancellation" checked={d.echoCancellation} onChange={value => patch('echoCancellation', value)} />
        <Toggle label="Browser automatic gain control" checked={d.autoGainControl} onChange={value => patch('autoGainControl', value)} />
        <Toggle label="Noise gate" checked={d.noiseGateEnabled} onChange={value => patch('noiseGateEnabled', value)} />
        <DesktopMicrophoneTest devices={devices} microphone={draft.preferredDevices.microphone} playback={draft.preferredDevices.playback}
          settings={d} onThresholdChange={value => patch('noiseGateThresholdDb', value)} onDevicesChanged={refresh} />
        <VoiceEffectsEditor settings={draft.effects} savedProfiles={draft.profiles}
          onApply={value => setDraft(previous => ({ ...previous, effects: normalizeVoiceEffects({ ...previous.effects, ...value }) }))}
          onSaveProfiles={profiles => setDraft(previous => ({ ...previous, profiles }))}
          onReset={() => setDraft(previous => ({ ...previous, effects: createDefaultVoiceEffects() }))} />
      </> : section === 'camera' ? <>
        <PreferredDevice devices={devices} kind="videoinput" label="Camera" value={draft.preferredDevices.webcam} onChange={value => prefer('webcam', value)} />
        {!devices.some(device => device.kind === 'videoinput' && device.label) &&
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void requestAccess('video')}>Enable camera</Button>}
        <Choice label="Camera resolution" options={GLOBAL_RESOLUTIONS} value={d.webcamResolution} onChange={value => patch('webcamResolution', value)} />
        <StreamValueSlider label="Frame rate" unit="FPS" min={1} max={STREAM_MAX_FPS} step={1} value={d.webcamFramerate} onChange={value => patch('webcamFramerate', value)} />
        <Toggle label="Mirror own video" checked={d.mirrorOwnVideo} onChange={value => patch('mirrorOwnVideo', value)} />
      </> : <>
        <Choice label="Resolution" options={GLOBAL_RESOLUTIONS} value={d.screenResolution} onChange={value => patch('screenResolution', value)} />
        <StreamValueSlider label="Frame rate" unit="FPS" min={1} max={STREAM_MAX_FPS} step={1} value={d.screenFramerate} onChange={value => patch('screenFramerate', value)} />
        <Choice label="Encoder" options={GLOBAL_CODECS} value={d.screenCodec} onChange={value => patch('screenCodec', value)} />
        <StreamValueSlider label="Bitrate" unit="Mbps" scale={1000} step={100} {...streamBitrateBounds()} value={d.screenBitrate} onChange={value => patch('screenBitrate', value)} />
        <Choice label="Cursor" options={GLOBAL_CURSORS} value={d.screenCursor} onChange={value => patch('screenCursor', value)} />
        <Choice label="Content hint" options={GLOBAL_CONTENT_HINTS} value={d.screenContentHint} onChange={value => patch('screenContentHint', value)} />
        <Toggle label="Share system audio" checked={d.shareSystemAudio} onChange={value => patch('shareSystemAudio', value)} />
        <Toggle label="Restrict own audio" checked={d.restrictOwnAudio} onChange={value => patch('restrictOwnAudio', value)} />
        <Toggle label="Suppress local audio playback" checked={d.suppressLocalAudioPlayback} onChange={value => patch('suppressLocalAudioPlayback', value)} />
      </>}
      <div className="flex flex-wrap gap-2">
        <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void importFile(file); }} />
        <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>Import local media backup</Button>
        <Button type="button" variant="outline" onClick={() => { const valid = parseGlobalMediaPreferences(draft); if (valid) download(valid); else setError('Invalid media settings.'); }}>Export media backup</Button>
      </div>
      {(error || deviceError) && <p role="alert" className="text-sm text-destructive">{error || deviceError}</p>}
      {saveError && <div role="alert" className="flex items-center gap-2 text-sm text-destructive">{saveError}<Button type="button" size="sm" variant="outline" onClick={retry}>Retry</Button></div>}
    </div>
  </SettingsSection>;
};
