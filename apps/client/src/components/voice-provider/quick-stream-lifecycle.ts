// A channel ID can be reused after a reconnect. The transport object is the
// local identity of that particular voice session; invalidation is sticky.
export const createQuickSessionGuard = (
  readChannel: () => number | undefined,
  readSession: () => object | undefined
) => {
  const channelId = readChannel();
  const session = readSession();
  let invalidated = !channelId || !session;
  const isCurrent = () => {
    if (readChannel() !== channelId || readSession() !== session)
      invalidated = true;
    return !invalidated;
  };
  return { channelId, session, isCurrent };
};

// A rejected IPC stop is not proof of process exit. Keep the exact local
// capture ID for a retry, but never clear a newer owner's reference.
export const stopOwnedQuickNativeCapture = async <
  T extends { captureId: string }
>(
  owner: T,
  readOwner: () => unknown,
  clearOwner: () => void,
  stop: (captureId: string) => Promise<boolean>
) => {
  const stopped = await stop(owner.captureId);
  if (readOwner() === owner) clearOwner();
  return stopped;
};
