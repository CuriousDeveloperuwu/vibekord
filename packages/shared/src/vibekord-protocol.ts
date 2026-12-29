// Additive extension to the existing Sharkord handshake/join. Never use these
// capability claims as authentication, identity verification or permissions.
export const VIBEKORD_PROTOCOL_VERSION = 1;
export const VIBEKORD_CAPABILITIES = [
  'native-whip-v1',
  'single-encoding-v1',
  'voice-ice-restart-v1',
  'voice-minigames-v1',
  'plugin-tunnels-v1',
  'shared-services-v1',
  'invisible-v1'
] as const;
export type TVibekordCapability = (typeof VIBEKORD_CAPABILITIES)[number];
export type TVibekordNegotiation = {
  product: 'vibekord';
  protocol: typeof VIBEKORD_PROTOCOL_VERSION;
  capabilities: TVibekordCapability[];
};

export const createVibekordOffer = (): TVibekordNegotiation => ({
  product: 'vibekord',
  protocol: VIBEKORD_PROTOCOL_VERSION,
  capabilities: [...VIBEKORD_CAPABILITIES]
});

export const parseVibekordOffer = (
  value: unknown
): TVibekordNegotiation | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { product, protocol, capabilities } = value as Record<string, unknown>;
  if (
    product !== 'vibekord' ||
    protocol !== VIBEKORD_PROTOCOL_VERSION ||
    !Array.isArray(capabilities) ||
    capabilities.length > 16
  ) {
    return null;
  }
  // array iteration includes sparse entries, unlike Array.every
  for (const cap of capabilities as unknown[]) {
    if (typeof cap !== 'string' || cap.length === 0 || cap.length > 64)
      return null;
  }
  return {
    product: 'vibekord',
    protocol: VIBEKORD_PROTOCOL_VERSION,
    capabilities: VIBEKORD_CAPABILITIES.filter((cap) =>
      capabilities.includes(cap)
    )
  };
};

export const negotiateVibekord = (
  remote: unknown
): TVibekordNegotiation | null => parseVibekordOffer(remote);

export const confirmVibekord = (
  requested: TVibekordNegotiation | null,
  reply: unknown
): TVibekordNegotiation | null => {
  const accepted = parseVibekordOffer(reply);
  if (
    !requested ||
    !accepted ||
    accepted.capabilities.some((cap) => !requested.capabilities.includes(cap))
  )
    return null;
  return accepted;
};

export const hasVibekordCapability = (
  negotiation: TVibekordNegotiation | null | undefined,
  capability: TVibekordCapability
): boolean => negotiation?.capabilities.includes(capability) ?? false;

// An enhanced single-encoding sender explicitly opts into the fork's original
// policy. Unnegotiated upstream video senders can still use their 1–3 encodings.
export const isVibekordEncodingCountAllowed = (
  negotiation: TVibekordNegotiation | null | undefined,
  kind: 'audio' | 'video',
  count: number
): boolean =>
  Number.isInteger(count) &&
  count >= 0 &&
  count <=
    (kind === 'audio' ||
    hasVibekordCapability(negotiation, 'single-encoding-v1')
      ? 1
      : 3);
