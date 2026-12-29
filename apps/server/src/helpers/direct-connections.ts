import {
  config,
  SERVER_INTERNAL_ANNOUNCED_IP,
  SERVER_PRIVATE_IP,
  SERVER_PUBLIC_IP
} from '../config';
import { IS_PRODUCTION } from '../utils/env';
import { startStunServer } from '../utils/stun-server';
import { isIpOfFamily, isPublicIp } from './network';
import { getSharedServicesSettings } from './shared-services-settings';

// next to the one for voice, so that both are opened together
const STUN_PORT = config.webRtc.port + 1;

let isListening = false;

const loadStunServer = async () => {
  const server = await startStunServer({
    port: STUN_PORT,
    publicAddress: SERVER_PUBLIC_IP,
    isEnabled: () => {
      const { enabled, allowDirect, stunServer } = getSharedServicesSettings();

      return enabled && allowDirect && stunServer === '';
    }
  });

  isListening = server !== undefined;
};

type TServerAddresses = {
  publicAddress: string | undefined;
  internalAddress: string | undefined;
};

/** many routers do not let their own network reach the public address */
const pickServerAddress = (
  clientIp: string | undefined,
  { publicAddress, internalAddress }: TServerAddresses
) => {
  const isInOwnNetwork = clientIp !== undefined && !isPublicIp(clientIp);

  if (
    isInOwnNetwork &&
    internalAddress &&
    isIpOfFamily(internalAddress, 'ipv4')
  ) {
    return internalAddress;
  }

  return publicAddress;
};

/** this server, unless the owner entered another one. empty when there is none */
const getStunServer = (clientIp: string | undefined) => {
  const { stunServer } = getSharedServicesSettings();

  if (stunServer) return stunServer;

  const address = pickServerAddress(clientIp, {
    publicAddress: IS_PRODUCTION ? SERVER_PUBLIC_IP : SERVER_PRIVATE_IP,
    internalAddress: SERVER_INTERNAL_ANNOUNCED_IP
  });

  return isListening && address ? `stun:${address}:${STUN_PORT}` : '';
};

export { getStunServer, loadStunServer, pickServerAddress, STUN_PORT };
