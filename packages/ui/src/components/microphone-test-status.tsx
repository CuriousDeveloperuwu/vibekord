import { memo } from 'react';

type TProps = {
  labels: {
    requested: string;
    active: string;
    inputRate: string;
    contextRate: string;
    unknown: string;
  };
  requested: string;
  active?: string;
  inputSampleRate?: number;
  contextSampleRate?: number;
};

export const MicrophoneTestStatus = memo(
  ({
    labels,
    requested,
    active,
    inputSampleRate,
    contextSampleRate
  }: TProps) => (
    <dl
      aria-live="polite"
      className="grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
    >
      <div>
        <dt className="font-medium">{labels.requested}</dt>
        <dd>{requested}</dd>
      </div>
      <div>
        <dt className="font-medium">{labels.active}</dt>
        <dd>{active ?? labels.unknown}</dd>
      </div>
      <div>
        <dt className="font-medium">{labels.inputRate}</dt>
        <dd>{inputSampleRate ? `${inputSampleRate} Hz` : labels.unknown}</dd>
      </div>
      <div>
        <dt className="font-medium">{labels.contextRate}</dt>
        <dd>
          {contextSampleRate ? `${contextSampleRate} Hz` : labels.unknown}
        </dd>
      </div>
    </dl>
  )
);
MicrophoneTestStatus.displayName = 'MicrophoneTestStatus';
