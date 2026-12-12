import type { TMicrophoneCalibration } from '@sharkord/shared';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './button';
import { measureMicrophoneCalibration } from './microphone-calibration-capture';

type TProps = {
  microphoneId: string;
  disabled?: boolean;
  current: TMicrophoneCalibration;
  onApply: (value: TMicrophoneCalibration) => void;
  labels: {
    start: string;
    quiet: string;
    speech: string;
    failed: string;
    apply: string;
    undo: string;
    cancel: string;
    result: (value: TMicrophoneCalibration) => string;
  };
};

export const MicrophoneCalibration = memo(
  ({ microphoneId, disabled, current, onApply, labels }: TProps) => {
    const request = useRef<AbortController | null>(null);
    const [phase, setPhase] = useState<'idle' | 'quiet' | 'speech' | 'failed'>(
      'idle'
    );
    const [suggestion, setSuggestion] = useState<TMicrophoneCalibration | null>(
      null
    );
    const [applied, setApplied] = useState<{
      previous: TMicrophoneCalibration;
      next: TMicrophoneCalibration;
    } | null>(null);

    const cancel = useCallback(() => {
      request.current?.abort();
      request.current = null;
      setPhase('idle');
    }, []);

    useEffect(() => {
      cancel();
      setSuggestion(null);
      setApplied(null);
    }, [cancel, microphoneId, disabled]);

    useEffect(() => {
      return () => request.current?.abort();
    }, []);

    const start = useCallback(async () => {
      if (request.current || disabled) return;
      const controller = new AbortController();
      request.current = controller;
      setSuggestion(null);
      setPhase('quiet');

      try {
        const value = await measureMicrophoneCalibration(
          microphoneId,
          controller.signal,
          () => {
            if (!controller.signal.aborted) setPhase('speech');
          }
        );
        if (controller.signal.aborted) return;
        setSuggestion(value);
        setPhase(value ? 'idle' : 'failed');
      } catch {
        if (!controller.signal.aborted) setPhase('failed');
      } finally {
        if (request.current === controller) request.current = null;
      }
    }, [disabled, microphoneId]);

    const apply = useCallback(() => {
      if (!suggestion || disabled) return;
      setApplied({ previous: current, next: suggestion });
      setSuggestion(null);
      onApply(suggestion);
    }, [current, disabled, onApply, suggestion]);

    const undo = useCallback(() => {
      if (!applied) return;
      onApply(applied.previous);
      setApplied(null);
    }, [applied, onApply]);

    const sampling = phase === 'quiet' || phase === 'speech';
    const canUndo =
      applied?.next.gainDb === current.gainDb &&
      applied.next.noiseGateThresholdDb === current.noiseGateThresholdDb;

    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {sampling ? (
            <Button type="button" size="sm" variant="outline" onClick={cancel}>
              {labels.cancel}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={start}
              disabled={disabled}
            >
              {labels.start}
            </Button>
          )}
          {suggestion && (
            <Button type="button" size="sm" onClick={apply}>
              {labels.apply}
            </Button>
          )}
          {canUndo && (
            <Button type="button" size="sm" variant="outline" onClick={undo}>
              {labels.undo}
            </Button>
          )}
        </div>
        {phase !== 'idle' && (
          <p className="text-sm" role="status">
            {labels[phase]}
          </p>
        )}
        {suggestion && (
          <p className="text-sm" role="status">
            {labels.result(suggestion)}
          </p>
        )}
      </div>
    );
  }
);
MicrophoneCalibration.displayName = 'MicrophoneCalibration';
