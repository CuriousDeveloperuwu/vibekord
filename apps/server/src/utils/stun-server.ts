import { getErrorMessage } from '@sharkord/shared';
import { createSocket } from 'dgram';
import ipaddr from 'ipaddr.js';
import { logger } from '../logger';

const BINDING_REQUEST = 0x0001;
const BINDING_RESPONSE = 0x0101;
const XOR_MAPPED_ADDRESS = 0x0020;
const IPV4 = 0x01;
const MAGIC_COOKIE = 0x2112a442;
const HEADER_BYTES = 20;
const ADDRESS_BYTES = 8;

/** undefined for everything that is not a stun binding request */
const createStunResponse = (
  request: Buffer,
  address: string,
  port: number
): Buffer | undefined => {
  if (request.length < HEADER_BYTES) return undefined;
  if (request.readUInt16BE(0) !== BINDING_REQUEST) return undefined;
  if (request.readUInt16BE(2) !== request.length - HEADER_BYTES) {
    return undefined;
  }
  if (request.readUInt32BE(4) !== MAGIC_COOKIE) return undefined;

  const ip = Buffer.from(ipaddr.IPv4.parse(address).toByteArray());
  const response = Buffer.alloc(HEADER_BYTES + 4 + ADDRESS_BYTES);

  response.writeUInt16BE(BINDING_RESPONSE, 0);
  response.writeUInt16BE(4 + ADDRESS_BYTES, 2);
  // the cookie and the id of the request
  request.copy(response, 4, 4, HEADER_BYTES);
  response.writeUInt16BE(XOR_MAPPED_ADDRESS, 20);
  response.writeUInt16BE(ADDRESS_BYTES, 22);
  response.writeUInt8(IPV4, 25);
  response.writeUInt16BE(port ^ (MAGIC_COOKIE >>> 16), 26);
  // unsigned, xor works on signed numbers
  response.writeUInt32BE((ip.readUInt32BE() ^ MAGIC_COOKIE) >>> 0, 28);

  return response;
};

const isPublic = (address: string) =>
  ipaddr.IPv4.parse(address).range() === 'unicast';

type TStunServerOptions = {
  port: number;
  publicAddress: string | undefined;
  isEnabled: () => boolean;
};

/**
 * Tells an app under which address it reaches the internet. Resolves with the port, or
 * with undefined when it cannot listen, which only makes direct connections less likely.
 */
const startStunServer = ({
  port,
  publicAddress,
  isEnabled
}: TStunServerOptions) =>
  new Promise<{ port: number; close: () => void } | undefined>((resolve) => {
    const socket = createSocket('udp4');

    socket.on('error', (error) => {
      logger.warn(
        'Direct connections cannot use UDP port %s: %s',
        port,
        getErrorMessage(error)
      );
      resolve(undefined);
    });
    socket.on('message', (request, from) => {
      if (!isEnabled()) return;

      // somebody in the network of the server. seen from outside they have its address,
      // and most routers keep the port
      const address =
        publicAddress && isPublic(publicAddress) && !isPublic(from.address)
          ? publicAddress
          : from.address;
      const response = createStunResponse(request, address, from.port);

      if (response) socket.send(response, from.port, from.address);
    });
    socket.bind(port, () => {
      resolve({ port: socket.address().port, close: () => socket.close() });
    });
  });

export { createStunResponse, startStunServer };
