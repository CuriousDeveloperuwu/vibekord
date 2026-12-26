import type { getTRPCClient } from './trpc';

type TVersion = { base: [number, number, number]; candidate: number };

// Protocols this client was checked against. Release candidates count as their
// release, anything else uses the interface of the server itself.
const SUPPORTED_SERVERS = ['0.0.34', '0.0.35'];

const parseVersion = (value: string): TVersion | null => {
  const match = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:-rc\.(\d{1,6}))?$/.exec(
    value
  );

  if (!match) return null;

  return {
    base: [Number(match[1]), Number(match[2]), Number(match[3])],
    candidate: match[4] === undefined ? Infinity : Number(match[4])
  };
};

const isNewer = (left: TVersion, right: TVersion) => {
  const a = [...left.base, left.candidate];
  const b = [...right.base, right.candidate];
  const index = a.findIndex((part, i) => part !== b[i]);

  return index !== -1 && a[index]! > b[index]!;
};

// A newer Vibekord server ships a newer interface, which is the better choice.
const canUseBundledClient = (
  serverVersion: string,
  clientVersion: string,
  isVibekordServer: boolean
) => {
  const server = parseVersion(serverVersion);
  const client = parseVersion(clientVersion);

  if (!server || !client) return false;
  if (!SUPPORTED_SERVERS.includes(server.base.join('.'))) return false;

  return !isVibekordServer || !isNewer(server, client);
};

let currentServerVersion: string | undefined;

const setServerVersion = (version: string) => {
  currentServerVersion = version;
};

const isServerAtLeast = (version: string) => {
  const server = parseVersion(currentServerVersion ?? '');
  const required = parseVersion(version);

  // without a known version the current protocol is the best assumption
  if (!server || !required) return true;

  // the candidates of a release already speak its protocol
  return !isNewer(required, { ...server, candidate: Infinity });
};

type TLegacyMessages = {
  togglePin: {
    mutate: (input: { messageId: number }) => Promise<unknown>;
  };
};

// 0.0.34 only knows a toggle. Callers pass the state they currently show.
const setMessagePinned = async (
  trpc: ReturnType<typeof getTRPCClient>,
  { messageId, pinned }: { messageId: number; pinned: boolean }
) => {
  if (isServerAtLeast('0.0.35')) {
    await trpc.messages.setPinned.mutate({ messageId, pinned });
    return;
  }

  const legacy = trpc.messages as unknown as TLegacyMessages;

  await legacy.togglePin.mutate({ messageId });
};

export {
  canUseBundledClient,
  isServerAtLeast,
  setMessagePinned,
  setServerVersion
};
