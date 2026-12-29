import type { TSharedServicePort } from '@sharkord/shared';

type TKnownService = {
  name: string;
  /** the first one tells that the game is running */
  ports: TSharedServicePort[];
};

const KNOWN_SERVICES: TKnownService[] = [
  { name: 'Minecraft', ports: [{ protocol: 'tcp', port: 25565 }] },
  { name: 'Terraria', ports: [{ protocol: 'tcp', port: 7777 }] },
  { name: 'Factorio', ports: [{ protocol: 'udp', port: 34197 }] },
  // without tcp 27015, which is the remote console
  { name: "Garry's Mod", ports: [{ protocol: 'udp', port: 27015 }] },
  {
    name: 'Assetto Corsa',
    ports: [
      { protocol: 'udp', port: 9600 },
      { protocol: 'tcp', port: 9600 },
      { protocol: 'tcp', port: 8081 }
    ]
  }
];

export { KNOWN_SERVICES };
