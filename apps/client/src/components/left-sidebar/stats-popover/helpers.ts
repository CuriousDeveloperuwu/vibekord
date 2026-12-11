import { classifyVideoAcceleration } from '@/helpers/video-acceleration';
import { filesize } from 'filesize';

export type TEncoderKind = 'gpu' | 'cpu' | 'unknown';

export const getEncoderKind = (
  implementation: string,
  powerEfficient?: boolean
): TEncoderKind => {
  const hint = classifyVideoAcceleration(implementation, powerEfficient);
  if (hint === 'hardware-reported') return 'gpu';
  if (hint === 'software-reported') return 'cpu';
  return 'unknown';
};

export const getCodecLabel = (codec: string) => {
  const parts = codec.split('/');

  return parts.length > 1 ? parts[1] : codec;
};

export const formatRate = (bytesPerSecond: number) =>
  `${filesize(bytesPerSecond)}/s`;
