import { resolveDesktopPreferredDevice } from '@sharkord/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

export const useLocalMediaDevices = (enabled = true) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(false);
  const refreshing = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++refreshing.current;
    try {
      const next = await navigator.mediaDevices.enumerateDevices();
      if (alive.current && request === refreshing.current) {
        setDevices(next);
        setError('');
      }
    } catch {
      if (alive.current && request === refreshing.current)
        setError('Could not list media devices.');
    }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    alive.current = true;
    const mediaDevices = navigator.mediaDevices;
    refresh();
    mediaDevices?.addEventListener('devicechange', refresh);
    return () => {
      alive.current = false;
      mediaDevices?.removeEventListener('devicechange', refresh);
    };
  }, [refresh, enabled]);
  const requestAccess = async (kind: 'audio' | 'video') => {
    setBusy(true);
    setError('');
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: kind === 'audio',
        video: kind === 'video'
      });
      if (alive.current) await refresh();
    } catch {
      if (alive.current)
        setError(
          `Could not access ${kind === 'audio' ? 'audio devices' : 'camera'}.`
        );
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      if (alive.current) setBusy(false);
    }
  };
  return { devices, refresh, requestAccess, busy, error };
};

export const localDeviceId = (
  devices: MediaDeviceInfo[],
  kind: MediaDeviceKind,
  preferred: string | null
) =>
  resolveDesktopPreferredDevice(
    preferred,
    devices.filter((d) => d.kind === kind)
  );
