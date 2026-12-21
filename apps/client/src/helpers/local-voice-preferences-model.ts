export type TLocalVoicePreferences = {
  clippingDisabled: boolean;
  disabledStreamers: string[];
  hideVoiceGames: boolean;
};

export const normalizeLocalVoicePreferences = (
  raw: Partial<TLocalVoicePreferences> | undefined
): TLocalVoicePreferences => ({
  clippingDisabled: raw?.clippingDisabled === true,
  disabledStreamers: Array.isArray(raw?.disabledStreamers)
    ? raw.disabledStreamers.filter((id) => typeof id === 'string')
    : [],
  hideVoiceGames: raw?.hideVoiceGames === true
});

export const streamerPreferenceKey = (
  serverId: string,
  viewerId: number,
  streamerId: number
) => JSON.stringify([serverId, viewerId, streamerId]);
export const toggleStreamerPreference = (
  preferences: TLocalVoicePreferences,
  key: string,
  disabled: boolean
) => {
  const disabledStreamers = new Set(preferences.disabledStreamers);
  if (disabled) disabledStreamers.add(key);
  else disabledStreamers.delete(key);
  return Array.from(disabledStreamers);
};
