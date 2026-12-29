import type { TSharedServicePort } from '@sharkord/shared';
import { describe, expect, test } from 'bun:test';
import { getLocalPorts, getOwnPort } from '../local-ports';

const tcp = (port: number): TSharedServicePort => ({ protocol: 'tcp', port });
const udp = (port: number): TSharedServicePort => ({ protocol: 'udp', port });

const create = (ports: TSharedServicePort[], game?: string) => ({
  userId: 1,
  name: 'World',
  game,
  ports
});

describe('getLocalPorts', () => {
  const own = tcp(getOwnPort(create([])));

  test('should prefer the usual port of minecraft', () => {
    const service = create([tcp(64588)], 'Minecraft');

    const [usual, second, shared, ...random] = getLocalPorts(
      service,
      undefined
    );

    expect([usual, second, shared]).toEqual([
      [tcp(25565)],
      [own],
      [tcp(64588)]
    ]);
    // the last resort, so that connecting does not fail because of a port
    expect(random).toHaveLength(3);
    // also when another one was remembered before
    expect(getLocalPorts(service, [tcp(50000)])[0]).toEqual([tcp(25565)]);
    expect(
      getLocalPorts(create([tcp(64588), udp(24454)], 'Minecraft'), undefined)[0]
    ).toEqual([tcp(25565), udp(24454)]);
    // nothing can be there twice
    expect(
      getLocalPorts(create([tcp(64588), tcp(25565)], 'Minecraft'), undefined)[0]
    ).toEqual([own, tcp(25565)]);
  });

  test('should keep the port of other services', () => {
    const service = create([tcp(5001)]);

    expect(getLocalPorts(service, undefined)[0]).toEqual([tcp(5001)]);
    expect(getLocalPorts(service, [tcp(5000)])[0]).toEqual([tcp(5000)]);
    expect(getLocalPorts(service, [udp(5000)])[0]).toEqual([tcp(5001)]);
  });

  test('should not change the numbers of several ports', () => {
    const ports = [udp(9601), tcp(9601)];

    expect(
      getLocalPorts(create(ports, 'Assetto Corsa'), [udp(9600), tcp(9600)])
    ).toEqual([ports]);
  });

  test('should calculate the same port for a service every time', () => {
    const service = create([]);
    const port = getOwnPort(service);

    expect(getOwnPort({ ...service, ports: [tcp(1)] })).toBe(port);
    expect(getOwnPort({ ...service, userId: 2 })).not.toBe(port);
    expect(getOwnPort({ ...service, name: 'Other' })).not.toBe(port);
    expect(port).toBeGreaterThanOrEqual(20_000);
    expect(port).toBeLessThan(32_000);
  });
});
