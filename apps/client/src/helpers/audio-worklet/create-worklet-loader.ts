type TWorkletLoaderOptions = {
  url: string;
  cacheName?: string;
  errorLabel: string;
};

const isAudioWorkletSupported = () => {
  if (typeof window === 'undefined') return false;

  return (
    typeof window.AudioWorkletNode !== 'undefined' &&
    typeof window.AudioContext !== 'undefined' &&
    'audioWorklet' in window.AudioContext.prototype
  );
};

// Let the HTTP cache handle asset revalidation. A rejected CacheStorage
// promise or stale blob must not permanently poison later calls.
const createWorkletLoader = ({ url, errorLabel }: TWorkletLoaderOptions) => {
  const loadPromises = new WeakMap<BaseAudioContext, Promise<void>>();

  const ensureLoaded = async (audioContext: AudioContext) => {
    if (!isAudioWorkletSupported()) {
      throw new Error('AudioWorklet is not supported in this browser');
    }

    let loadPromise = loadPromises.get(audioContext);

    if (!loadPromise) {
      loadPromise = audioContext.audioWorklet.addModule(url).catch((error) => {
        loadPromises.delete(audioContext);
        throw new Error(`Failed to load ${errorLabel} worklet`, {
          cause: error
        });
      });

      loadPromises.set(audioContext, loadPromise);
    }

    await loadPromise;
  };

  return { ensureLoaded };
};

export { createWorkletLoader, isAudioWorkletSupported };
