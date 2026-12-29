import { describe, expect, test } from 'bun:test';
import { getServiceAddresses } from '../helpers';

describe('getServiceAddresses', () => {
  test('should start with the game port and list every address once', () => {
    expect(
      getServiceAddresses([
        { protocol: 'udp', port: 9600 },
        { protocol: 'tcp', port: 9600 },
        { protocol: 'tcp', port: 8081 }
      ])
    ).toEqual([
      { port: 9600, protocols: 'UDP, TCP' },
      { port: 8081, protocols: 'TCP' }
    ]);
  });
});
