import { describe, expect, test } from 'bun:test';
import { pickServerAddress } from '../direct-connections';

const addresses = {
  publicAddress: '8.8.4.4',
  internalAddress: '192.168.1.10'
};

describe('pickServerAddress', () => {
  test('should use the internal address in the network of the server', () => {
    expect(pickServerAddress('192.168.1.20', addresses)).toBe('192.168.1.10');
  });

  test('should use the public address for everybody else', () => {
    expect(pickServerAddress('1.1.1.1', addresses)).toBe('8.8.4.4');
    expect(pickServerAddress(undefined, addresses)).toBe('8.8.4.4');
  });

  test('should use the public address without an internal ipv4 one', () => {
    for (const internalAddress of [undefined, 'fd00::10']) {
      expect(
        pickServerAddress('192.168.1.20', { ...addresses, internalAddress })
      ).toBe('8.8.4.4');
    }
  });
});
