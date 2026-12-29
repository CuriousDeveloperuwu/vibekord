import {
  isSameSharedServicePort,
  KNOWN_GAMES,
  type TSharedServicePort
} from '@sharkord/shared';
import { createHash, randomInt } from 'node:crypto';

const MINECRAFT = KNOWN_GAMES.find(({ name }) => name === 'Minecraft');
// below the ports that systems give to programs for a moment
const FIRST_OWN_PORT = 20_000;
const OWN_PORTS = 12_000;
// one of them can be taken as well
const RANDOM_TRIES = 3;

type TService = {
  userId: number;
  name: string;
  game?: string;
  ports: TSharedServicePort[];
};

/** always the same one for a service of a person, on every computer */
const getOwnPort = ({ userId, name }: TService) => {
  const hash = createHash('sha256').update(`${userId} ${name}`).digest();

  return FIRST_OWN_PORT + (hash.readUInt32BE() % OWN_PORTS);
};

const getUsualPort = (
  { game, ports }: TService,
  remembered: TSharedServicePort[] | undefined
) => {
  const usualPort = MINECRAFT?.ports[0];

  if (game === MINECRAFT?.name && usualPort) return usualPort;
  if (ports.length === 1 && remembered?.length === 1) return remembered[0];

  return undefined;
};

/**
 * The ports to open on this computer, the preferred ones first. A game can have another
 * port every time it is shared, but the address people saved in it has to stay the same.
 * Other services with several ports keep their numbers, because some of those games tell
 * the others where to connect.
 */
const getLocalPorts = (
  service: TService,
  remembered: TSharedServicePort[] | undefined
): TSharedServicePort[][] => {
  const { game, ports } = service;
  const [gamePort, ...others] = ports;

  if (!gamePort || (others.length > 0 && game !== MINECRAFT?.name)) {
    return [ports];
  }

  const { protocol } = gamePort;
  const usualPort = getUsualPort(service, remembered);
  const preferred = usualPort?.protocol === protocol ? usualPort : gamePort;

  const random = Array.from({ length: RANDOM_TRIES }, () => ({
    protocol,
    port: FIRST_OWN_PORT + randomInt(OWN_PORTS)
  }));

  // the others are for when programs on this computer have the first one everywhere
  return [
    preferred,
    { protocol, port: getOwnPort(service) },
    gamePort,
    ...random
  ]
    .filter(
      (port) => !others.some((other) => isSameSharedServicePort(other, port))
    )
    .map((port) => [port, ...others]);
};

export { getLocalPorts, getOwnPort };
