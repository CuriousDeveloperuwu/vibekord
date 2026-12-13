import { useVoice } from '@/features/server/voice/hooks';
import type { TPausableStreamKind } from '@sharkord/shared';
import { useEffect, type RefObject } from 'react';
import { observeStreamVisibility } from './stream-visibility';

const useStreamVisibility = (
  ref: RefObject<HTMLVideoElement | null>,
  remoteId: number,
  kind: TPausableStreamKind,
  enabled: boolean
) => {
  const { setStreamVisible } = useVoice();

  useEffect(() => {
    const element = ref.current;

    if (!enabled || !element) return;

    return observeStreamVisibility(element, (visible) => {
      setStreamVisible(remoteId, kind, visible);
    });
  }, [ref, remoteId, kind, enabled, setStreamVisible]);
};

export { useStreamVisibility };
