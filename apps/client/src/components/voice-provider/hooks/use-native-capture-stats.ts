import { useOwnVoiceState } from '@/features/server/voice/hooks';
import { getDesktopApi } from '@/helpers/desktop-api';
import type { TNativeCaptureStats } from '@sharkord/shared';
import { useEffect, useState } from 'react';

const STALE_AFTER_MS = 5000;

// The local preview may stall or skip frames without affecting viewers, so
// the encoder reports its own rate. Undefined on older desktop apps.
const useNativeCaptureStats = () => {
  const { nativeScreenShare } = useOwnVoiceState();
  const enabled = !!nativeScreenShare;
  const [stats, setStats] = useState<TNativeCaptureStats>();

  useEffect(() => {
    if (!enabled) return;

    let staleTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = getDesktopApi()?.onNativeCaptureStats?.((next) => {
      clearTimeout(staleTimer);
      staleTimer = setTimeout(() => setStats(undefined), STALE_AFTER_MS);
      setStats(next);
    });

    return () => {
      clearTimeout(staleTimer);
      unsubscribe?.();
      setStats(undefined);
    };
  }, [enabled]);

  return enabled ? stats : undefined;
};

export { useNativeCaptureStats };
