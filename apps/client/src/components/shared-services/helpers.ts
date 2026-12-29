import type { TSharedServicePort } from '@sharkord/shared';

type TServiceAddress = { port: number; protocols: string };

/** the first one is for the game. tcp and udp with the same number are one address */
const getServiceAddresses = (ports: TSharedServicePort[]) => {
  const protocols = new Map<number, string[]>();

  for (const { protocol, port } of ports) {
    const others = protocols.get(port) ?? [];

    protocols.set(port, [...others, protocol.toUpperCase()]);
  }

  return [...protocols].map(([port, names]): TServiceAddress => ({
    port,
    protocols: names.join(', ')
  }));
};

export { getServiceAddresses };
