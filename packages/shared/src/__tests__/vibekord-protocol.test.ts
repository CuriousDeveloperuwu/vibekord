import { describe, expect, test } from 'bun:test';
import {
  confirmVibekord,
  createVibekordOffer,
  hasVibekordCapability,
  isVibekordEncodingCountAllowed,
  negotiateVibekord
} from '../vibekord-protocol';

describe('Vibekord capability contract', () => {
  test('missing or malformed extension falls back', () => {
    for (const value of [
      undefined,
      null,
      {},
      [],
      'vibekord',
      { product: 'sharkord', protocol: 1, capabilities: [] },
      { product: 'vibekord', protocol: 2, capabilities: [] },
      { product: 'vibekord', protocol: 1, capabilities: [true] }
    ]) {
      expect(negotiateVibekord(value)).toBeNull();
    }
  });
  test('mutual capabilities and version', () => {
    const offer = createVibekordOffer();
    expect(confirmVibekord(offer, offer)).toEqual(offer);
    expect(hasVibekordCapability(offer, 'native-whip-v1')).toBe(true);
  });
  test('unknown capabilities are not enabled', () => {
    const offer = negotiateVibekord({
      ...createVibekordOffer(),
      capabilities: ['future-v9', 'native-whip-v1', 'native-whip-v1']
    });
    expect(offer?.capabilities).toEqual(['native-whip-v1']);
    expect(confirmVibekord(offer, createVibekordOffer())).toBeNull();
  });
  test('minigames require mutual support, including mixed legacy peers', () => {
    const old = negotiateVibekord({
      ...createVibekordOffer(),
      capabilities: [
        'native-whip-v1',
        'single-encoding-v1',
        'voice-ice-restart-v1'
      ]
    });
    expect(hasVibekordCapability(old, 'voice-minigames-v1')).toBe(false);
    expect(
      hasVibekordCapability(createVibekordOffer(), 'voice-minigames-v1')
    ).toBe(true);
    expect(confirmVibekord(old, createVibekordOffer())).toBeNull();
  });
  test('no unsolicited ack', () => {
    expect(confirmVibekord(null, createVibekordOffer())).toBeNull();
    expect(confirmVibekord(createVibekordOffer(), undefined)).toBeNull();
  });
  test('bounds cap count and length', () => {
    expect(
      negotiateVibekord({
        ...createVibekordOffer(),
        capabilities: Array(17).fill('a')
      })
    ).toBeNull();
    expect(
      negotiateVibekord({
        ...createVibekordOffer(),
        capabilities: ['a'.repeat(65)]
      })
    ).toBeNull();
  });
  test('baseline video simulcast remains possible; negotiated single-encoding stays single', () => {
    expect(isVibekordEncodingCountAllowed(null, 'video', 3)).toBe(true);
    expect(isVibekordEncodingCountAllowed(null, 'video', 4)).toBe(false);
    expect(isVibekordEncodingCountAllowed(null, 'audio', 2)).toBe(false);
    expect(
      isVibekordEncodingCountAllowed(createVibekordOffer(), 'video', 2)
    ).toBe(false);
    expect(
      isVibekordEncodingCountAllowed(createVibekordOffer(), 'video', 1)
    ).toBe(true);
  });
});
