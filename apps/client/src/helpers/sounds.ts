import {
  messageSentSoundSelector,
  notificationSoundsSelector
} from '@/features/app/selectors';
import { SoundType } from '@/features/server/types';
import { store } from '@/features/store';
import {
  customSoundGain,
  getCustomSound,
  inspectSoundDuration,
  saveCustomSound,
  soundVolume,
  validSoundDuration,
  validSoundSize
} from './custom-sounds';

let audioCtx: AudioContext;
let hasAudioContext = false;
let pendingAudioContext: Promise<AudioContext | null> | null = null;

const SOUNDS_VOLUME = 2;

const ALL_SOUND_TYPES = Object.values(SoundType);

const createAudioContext = (): AudioContext | null => {
  const AudioContextCtor =
    window.AudioContext ||
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).webkitAudioContext;

  if (!AudioContextCtor) {
    return null;
  }

  return new AudioContextCtor();
};

const getAudioContext = (): AudioContext | null => {
  if (hasAudioContext && audioCtx.state === 'closed') {
    hasAudioContext = false;
  }

  if (!hasAudioContext) {
    const ctx = createAudioContext();

    if (!ctx) {
      return null;
    }

    audioCtx = ctx;
    hasAudioContext = true;
  }

  return audioCtx;
};

const ensureAudioContextRunning = async (): Promise<AudioContext | null> => {
  if (pendingAudioContext) {
    return pendingAudioContext;
  }

  pendingAudioContext = (async () => {
    const ctx = getAudioContext();

    if (!ctx) {
      return null;
    }

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (ctx.state !== 'running') {
      return null;
    }

    return ctx;
  })();

  try {
    return await pendingAudioContext;
  } finally {
    pendingAudioContext = null;
  }
};

const getReadyAudioContext = (): AudioContext => {
  if (!hasAudioContext) {
    throw new Error('Audio context is not initialized');
  }

  return audioCtx;
};

const now = () => getReadyAudioContext().currentTime;

const createOsc = (type: OscillatorType, freq: number) => {
  const osc = getReadyAudioContext().createOscillator();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now());

  return osc;
};

const createGain = (value = 1) => {
  const gain = getReadyAudioContext().createGain();

  gain.gain.setValueAtTime(value * SOUNDS_VOLUME, now());

  return gain;
};

// MESSAGE_RECEIVED — ultra-minimal single tone
const sfxMessageReceived = () => {
  const osc = createOsc('sine', 600);
  const gain = createGain(0.05);

  gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.05);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(now() + 0.05);
};

// MESSAGE_SENT — ultra-minimal single tone (slightly higher)
const sfxMessageSent = () => {
  const osc = createOsc('sine', 750);
  const gain = createGain(0.04);

  gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.04);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(now() + 0.04);
};

// SERVER_DISCONNECTED — noticeable four-note descent, aligned with the rest of the palette
const sfxServerDisconnected = () => {
  const notes = [
    { freq: 988, gain: 0.115, delay: 0 },
    { freq: 784, gain: 0.108, delay: 0.09 },
    { freq: 659, gain: 0.106, delay: 0.18 },
    { freq: 523, gain: 0.12, delay: 0.27 }
  ];

  notes.forEach(({ freq, gain: g, delay }, index) => {
    const startAt = now() + delay;
    const endAt = startAt + (index === notes.length - 1 ? 0.24 : 0.18);
    const osc = createOsc('sine', freq);
    const gain = createGain(g);

    gain.gain.setValueAtTime(g * SOUNDS_VOLUME, startAt);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    if (index === notes.length - 1) {
      osc.frequency.exponentialRampToValueAtTime(440, endAt);

      const harmonicOsc = createOsc('triangle', 784);
      const harmonicGain = createGain(0.05);

      harmonicGain.gain.exponentialRampToValueAtTime(0.0001, endAt);

      harmonicOsc.connect(harmonicGain).connect(audioCtx.destination);
      harmonicOsc.start(startAt + 0.02);
      harmonicOsc.stop(endAt);
    }

    osc.connect(gain).connect(audioCtx.destination);
    osc.start(startAt);
    osc.stop(endAt);
  });
};

const playNotes = (notes: { freq: number; gain: number; delay: number }[]) => {
  notes.forEach(({ freq, gain: g, delay }) => {
    const startAt = now() + delay;
    const endAt = startAt + 0.16;
    const osc = createOsc('sine', freq);
    const gain = createGain(g);

    gain.gain.setValueAtTime(g * SOUNDS_VOLUME, startAt);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start(startAt);
    osc.stop(endAt);
  });
};

// SERVER_RECONNECTING: two repeated low notes, an alert that something is wrong but not over
const sfxServerReconnecting = () => {
  playNotes([
    { freq: 587, gain: 0.11, delay: 0 },
    { freq: 440, gain: 0.11, delay: 0.14 },
    { freq: 587, gain: 0.09, delay: 0.32 },
    { freq: 440, gain: 0.09, delay: 0.46 }
  ]);
};

// SERVER_RECONNECTED: three-note ascent, the mirror of the disconnect descent
const sfxServerReconnected = () => {
  playNotes([
    { freq: 523, gain: 0.1, delay: 0 },
    { freq: 659, gain: 0.1, delay: 0.09 },
    { freq: 784, gain: 0.11, delay: 0.18 }
  ]);
};

// OWN_USER_JOINED_VOICE_CHANNEL — rich chord progression
const sfxOwnUserJoinedVoiceChannel = () => {
  // First chord (C major feel)
  const chord1 = [
    { freq: 523, gain: 0.09 }, // C
    { freq: 659, gain: 0.07 }, // E
    { freq: 784, gain: 0.06 } // G
  ];

  chord1.forEach(({ freq, gain: g }) => {
    const osc = createOsc('sine', freq);
    const gain = createGain(g);

    gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.25);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(now() + 0.25);
  });

  // Second chord overlapping (add brightness)
  const chord2 = [
    { freq: 1046, gain: 0.04 }, // C (octave up)
    { freq: 1318, gain: 0.03 } // E (octave up)
  ];

  chord2.forEach(({ freq, gain: g }) => {
    const osc = createOsc('triangle', freq);
    const gain = createGain(g);

    gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.3);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now() + 0.08);
    osc.stop(now() + 0.3);
  });
};

// OWN_USER_LEFT_VOICE_CHANNEL — soft chord fade
const sfxOwnUserLeftVoiceChannel = () => {
  // Main chord (minor feel)
  const chord1 = [
    { freq: 440, gain: 0.09 }, // A
    { freq: 523, gain: 0.07 }, // C
    { freq: 659, gain: 0.06 } // E
  ];

  chord1.forEach(({ freq, gain: g }) => {
    const osc = createOsc('sine', freq);
    const gain = createGain(g);

    gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.3);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(now() + 0.3);
  });

  // Subtle harmonic layer
  const osc2 = createOsc('triangle', 880);
  const gain2 = createGain(0.04);

  gain2.gain.exponentialRampToValueAtTime(0.0001, now() + 0.25);

  osc2.connect(gain2).connect(audioCtx.destination);
  osc2.start(now() + 0.05);
  osc2.stop(now() + 0.3);
};

// MUTED_MIC — extremely bland low click
const sfxOwnUserMutedMic = () => {
  const osc = createOsc('sine', 350);
  const gain = createGain(0.05);

  gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.06);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(now() + 0.06);
};

// UNMUTED_MIC — extremely bland slightly higher click
const sfxOwnUserUnmutedMic = () => {
  const osc = createOsc('sine', 500);
  const gain = createGain(0.05);

  gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.06);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(now() + 0.06);
};

// MUTED_SOUND — bland mid-low tone
const sfxOwnUserMutedSound = () => {
  const osc = createOsc('sine', 450);
  const gain = createGain(0.05);

  gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.06);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(now() + 0.06);
};

// UNMUTED_SOUND — bland mid-high tone
const sfxOwnUserUnmutedSound = () => {
  const osc = createOsc('sine', 650);
  const gain = createGain(0.05);

  gain.gain.exponentialRampToValueAtTime(0.0001, now() + 0.06);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  osc.stop(now() + 0.06);
};

// STARTED_WEBCAM — subtle layered activation
const sfxOwnUserStartedWebcam = () => {
  const osc1 = createOsc('sine', 700);
  const gain1 = createGain(0.07);

  gain1.gain.exponentialRampToValueAtTime(0.0001, now() + 0.12);

  osc1.connect(gain1).connect(audioCtx.destination);
  osc1.start();
  osc1.stop(now() + 0.12);

  const osc2 = createOsc('sine', 900);
  const gain2 = createGain(0.04);

  gain2.gain.exponentialRampToValueAtTime(0.0001, now() + 0.1);

  osc2.connect(gain2).connect(audioCtx.destination);
  osc2.start(now() + 0.04);
  osc2.stop(now() + 0.12);
};

// STOPPED_WEBCAM — subtle layered deactivation
const sfxOwnUserStoppedWebcam = () => {
  const osc1 = createOsc('sine', 700);
  const gain1 = createGain(0.07);

  osc1.frequency.exponentialRampToValueAtTime(500, now() + 0.12);
  gain1.gain.exponentialRampToValueAtTime(0.0001, now() + 0.14);

  osc1.connect(gain1).connect(audioCtx.destination);
  osc1.start();
  osc1.stop(now() + 0.14);
};

// STARTED_SCREENSHARE — richer activation sequence
const sfxOwnUserStartedScreenshare = () => {
  // Main pulse sequence
  const pulses = [
    { freq: 600, delay: 0 },
    { freq: 800, delay: 0.06 },
    { freq: 1000, delay: 0.12 }
  ];

  pulses.forEach(({ freq, delay }) => {
    const t = now() + delay;
    const osc = createOsc('sine', freq);
    const gain = createGain(0.08);

    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  });

  // Harmonic layer
  const osc2 = createOsc('triangle', 1200);
  const gain2 = createGain(0.03);

  gain2.gain.exponentialRampToValueAtTime(0.0001, now() + 0.2);

  osc2.connect(gain2).connect(audioCtx.destination);
  osc2.start(now() + 0.08);
  osc2.stop(now() + 0.22);
};

// STOPPED_SCREENSHARE — richer deactivation
const sfxOwnUserStoppedScreenshare = () => {
  const osc1 = createOsc('sine', 900);
  const gain1 = createGain(0.08);

  osc1.frequency.exponentialRampToValueAtTime(550, now() + 0.18);
  gain1.gain.exponentialRampToValueAtTime(0.0001, now() + 0.2);

  osc1.connect(gain1).connect(audioCtx.destination);
  osc1.start();
  osc1.stop(now() + 0.2);

  const osc2 = createOsc('triangle', 1100);
  const gain2 = createGain(0.03);

  osc2.frequency.exponentialRampToValueAtTime(700, now() + 0.18);
  gain2.gain.exponentialRampToValueAtTime(0.0001, now() + 0.2);

  osc2.connect(gain2).connect(audioCtx.destination);
  osc2.start(now() + 0.05);
  osc2.stop(now() + 0.2);
};

// REMOTE JOIN — layered uplifting tones
const sfxRemoteUserJoinedVoiceChannel = () => {
  const tones = [
    { freq: 587, gain: 0.06, delay: 0 }, // D
    { freq: 740, gain: 0.05, delay: 0.06 }, // F#
    { freq: 880, gain: 0.04, delay: 0.12 } // A
  ];

  tones.forEach(({ freq, gain: g, delay }) => {
    const t = now() + delay;
    const osc = createOsc('sine', freq);
    const gain = createGain(g);

    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  });
};

// REMOTE LEAVE — layered descending tones
const sfxRemoteUserLeftVoiceChannel = () => {
  const tones = [
    { freq: 659, gain: 0.06, delay: 0 }, // E
    { freq: 523, gain: 0.05, delay: 0.06 }, // C
    { freq: 440, gain: 0.04, delay: 0.12 } // A
  ];

  tones.forEach(({ freq, gain: g, delay }) => {
    const t = now() + delay;
    const osc = createOsc('sine', freq);
    const gain = createGain(g);

    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  });
};

// REMOTE STARTED SCREENSHARE — similar to own user but slightly softer
const sfxRemoteUserStartedScreenshare = () => {
  const pulses = [
    { freq: 600, delay: 0 },
    { freq: 800, delay: 0.06 },
    { freq: 1000, delay: 0.12 }
  ];

  pulses.forEach(({ freq, delay }) => {
    const t = now() + delay;
    const osc = createOsc('sine', freq);
    const gain = createGain(0.06);

    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);

    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  });

  const osc2 = createOsc('triangle', 1200);
  const gain2 = createGain(0.02);

  gain2.gain.exponentialRampToValueAtTime(0.0001, now() + 0.2);

  osc2.connect(gain2).connect(audioCtx.destination);
  osc2.start(now() + 0.08);
  osc2.stop(now() + 0.22);
};

// REMOTE STOPPED SCREENSHARE — similar to own user but slightly softer
const sfxRemoteUserStoppedScreenshare = () => {
  const osc1 = createOsc('sine', 900);
  const gain1 = createGain(0.06);

  osc1.frequency.exponentialRampToValueAtTime(550, now() + 0.18);
  gain1.gain.exponentialRampToValueAtTime(0.0001, now() + 0.2);

  osc1.connect(gain1).connect(audioCtx.destination);
  osc1.start();
  osc1.stop(now() + 0.2);

  const osc2 = createOsc('triangle', 1100);
  const gain2 = createGain(0.02);

  osc2.frequency.exponentialRampToValueAtTime(700, now() + 0.18);
  gain2.gain.exponentialRampToValueAtTime(0.0001, now() + 0.2);

  osc2.connect(gain2).connect(audioCtx.destination);
  osc2.start(now() + 0.05);
  osc2.stop(now() + 0.2);
};

const getSoundTypes = () => ALL_SOUND_TYPES;

const setCustomSound = async (type: SoundType, file: File) => {
  if (!validSoundSize(file.size)) throw new Error('Invalid sound size');
  const duration = await inspectSoundDuration(file);
  if (!validSoundDuration(duration)) throw new Error('Invalid sound duration');
  const ctx = getAudioContext();
  if (!ctx) throw new Error('Audio unavailable');
  const data = await file.arrayBuffer();
  const buffer = await ctx.decodeAudioData(data);
  if (!validSoundDuration(buffer.duration) || buffer.numberOfChannels > 2) {
    throw new Error('Invalid sound format');
  }
  await saveCustomSound(type, { name: file.name, blob: file });
};

const playCustomSound = async (ctx: AudioContext, type: SoundType) => {
  const sound = await getCustomSound(type);
  if (!sound || !validSoundSize(sound.blob.size)) return false;
  const data = await sound.blob.arrayBuffer();
  const buffer = await ctx.decodeAudioData(data);
  if (!validSoundDuration(buffer.duration) || buffer.numberOfChannels > 2) {
    return false;
  }
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = customSoundGain(buffer) * (soundVolume(sound.volume) / 100);
  source.connect(gain).connect(ctx.destination);
  source.onended = () => {
    source.disconnect();
    gain.disconnect();
  };
  source.start();
  return true;
};

const playSound = async (type: SoundType, preview = false) => {
  const state = store.getState();
  const notificationSounds = notificationSoundsSelector(state);
  const messageSentSound = messageSentSoundSelector(state);

  if (!preview && !notificationSounds) return;

  if (!preview && type === SoundType.MESSAGE_SENT && !messageSentSound) return;

  try {
    const ctx = await ensureAudioContextRunning();

    if (!ctx) {
      return;
    }

    try {
      if (await playCustomSound(ctx, type)) return;
    } catch {
      // Fall back to the built-in notification if storage or decoding fails.
    }

    switch (type) {
      case SoundType.MESSAGE_RECEIVED:
        return sfxMessageReceived();
      case SoundType.MESSAGE_SENT:
        return sfxMessageSent();
      case SoundType.SERVER_DISCONNECTED:
        return sfxServerDisconnected();
      case SoundType.SERVER_RECONNECTING:
        return sfxServerReconnecting();
      case SoundType.SERVER_RECONNECTED:
        return sfxServerReconnected();

      case SoundType.OWN_USER_JOINED_VOICE_CHANNEL:
        return sfxOwnUserJoinedVoiceChannel();
      case SoundType.OWN_USER_LEFT_VOICE_CHANNEL:
        return sfxOwnUserLeftVoiceChannel();

      case SoundType.OWN_USER_MUTED_MIC:
        return sfxOwnUserMutedMic();
      case SoundType.OWN_USER_UNMUTED_MIC:
        return sfxOwnUserUnmutedMic();

      case SoundType.OWN_USER_MUTED_SOUND:
        return sfxOwnUserMutedSound();
      case SoundType.OWN_USER_UNMUTED_SOUND:
        return sfxOwnUserUnmutedSound();

      case SoundType.OWN_USER_STARTED_WEBCAM:
        return sfxOwnUserStartedWebcam();
      case SoundType.OWN_USER_STOPPED_WEBCAM:
        return sfxOwnUserStoppedWebcam();

      case SoundType.OWN_USER_STARTED_SCREENSHARE:
        return sfxOwnUserStartedScreenshare();
      case SoundType.OWN_USER_STOPPED_SCREENSHARE:
        return sfxOwnUserStoppedScreenshare();

      case SoundType.REMOTE_USER_JOINED_VOICE_CHANNEL:
        return sfxRemoteUserJoinedVoiceChannel();
      case SoundType.REMOTE_USER_LEFT_VOICE_CHANNEL:
        return sfxRemoteUserLeftVoiceChannel();
      case SoundType.REMOTE_USER_STARTED_SCREENSHARE:
        return sfxRemoteUserStartedScreenshare();
      case SoundType.REMOTE_USER_STOPPED_SCREENSHARE:
        return sfxRemoteUserStoppedScreenshare();

      default:
        console.warn(`No sound effect defined for type: ${type}`);
        return;
    }
  } catch (error) {
    console.error(`Failed to play sound: ${type}`, error);
  }
};

export { getSoundTypes, playSound, setCustomSound };
