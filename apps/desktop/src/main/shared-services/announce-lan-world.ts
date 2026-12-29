import type { TSharedServicePort } from '@sharkord/shared';
import { createSocket } from 'node:dgram';

const GAME = 'Minecraft';
// where minecraft java listens for worlds in the local network
const DISCOVERY_PORT = 4445;
const INTERVAL_MS = 1_500;
// its other parts would end the name or change how the list looks
const UNSAFE_CHARACTERS = /[[\]§\p{Cc}]/gu;

type TWorld = {
  name: string;
  game?: string;
  ports: readonly TSharedServicePort[];
  address: string;
};

/**
 * Lists a connected world in the multiplayer menu of minecraft on this computer. Sent to
 * this computer only and not as multicast, so nobody else in the network sees it. The game
 * joins the address it comes from.
 */
const announceLanWorld = (
  { name, game, ports, address }: TWorld,
  discoveryPort = DISCOVERY_PORT
) => {
  const [port] = ports;

  if (game !== GAME || port?.protocol !== 'tcp') return () => {};

  const title = name.replace(UNSAFE_CHARACTERS, ' ').trim() || GAME;
  const message = Buffer.from(`[MOTD]${title}[/MOTD][AD]${port.port}[/AD]`);
  const socket = createSocket('udp4');
  let timer: ReturnType<typeof setInterval> | undefined;
  let isClosed = false;

  const announce = () =>
    socket.send(message, discoveryPort, '127.0.0.1', () => {
      // the game is not looking for worlds right now
    });

  // only a convenience, the address can still be entered
  socket.on('error', () => {});
  socket.bind({ address, port: 0 }, () => {
    if (isClosed) return;

    timer = setInterval(announce, INTERVAL_MS);
    announce();
  });

  return () => {
    isClosed = true;
    clearInterval(timer);
    socket.close();
  };
};

export { announceLanWorld };
