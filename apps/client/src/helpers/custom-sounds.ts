import type { SoundType } from '@/features/server/types';

const MAX_SOUND_BYTES = 2 * 1024 * 1024;
const MAX_SOUND_SECONDS = 10;
const SOUND_PEAK = 0.3;
const DB_NAME = 'vibekord-custom-sounds';
const STORE_NAME = 'sounds';

type TCustomSound = {
  name: string;
  blob: Blob;
};

const validSoundSize = (size: number) =>
  Number.isFinite(size) && size > 0 && size <= MAX_SOUND_BYTES;

const validSoundDuration = (duration: number) =>
  Number.isFinite(duration) && duration > 0 && duration <= MAX_SOUND_SECONDS;

// Keep custom notifications comparable to the built-in sounds and never
// amplify a quiet recording.
const customSoundGain = (
  buffer: Pick<AudioBuffer, 'numberOfChannels' | 'getChannelData'>
) => {
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  }
  return peak > SOUND_PEAK ? SOUND_PEAK / peak : 1;
};

const openSoundDb = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

// Persist only the user's local file. No data leaves this origin.
const withSoundStore = async <T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const db = await openSoundDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = operation(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
};

const getCustomSound = (type: SoundType): Promise<TCustomSound | undefined> =>
  withSoundStore('readonly', (store) => store.get(type));

const saveCustomSound = (type: SoundType, sound: TCustomSound) =>
  withSoundStore('readwrite', (store) => store.put(sound, type));

const resetCustomSound = (type: SoundType) =>
  withSoundStore('readwrite', (store) => store.delete(type));

// Inspect metadata before decoding so long audio files are rejected early.
const inspectSoundDuration = (blob: Blob): Promise<number> =>
  new Promise((resolve, reject) => {
    const audio = new Audio();
    const url = URL.createObjectURL(blob);
    const finish = (duration?: number) => {
      clearTimeout(timer);
      audio.onloadedmetadata = audio.onerror = null;
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      if (duration !== undefined) resolve(duration);
      else reject(new Error('Invalid audio file'));
    };
    const timer = setTimeout(() => finish(), 5_000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => finish(audio.duration);
    audio.onerror = () => finish();
    audio.src = url;
  });

export {
  customSoundGain,
  getCustomSound,
  inspectSoundDuration,
  resetCustomSound,
  saveCustomSound,
  validSoundDuration,
  validSoundSize
};
