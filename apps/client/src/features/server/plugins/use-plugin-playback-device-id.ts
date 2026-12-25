import { useDevices } from '@/components/devices-provider/hooks/use-devices';

// SDK v2 plugins still call this one, SDK v3 replaced it with useVoiceDevices
const usePluginPlaybackDeviceId = () => {
  const { devices } = useDevices();

  return devices.playbackId;
};

export { usePluginPlaybackDeviceId };
