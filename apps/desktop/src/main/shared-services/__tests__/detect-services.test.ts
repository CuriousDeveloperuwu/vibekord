import { describe, expect, test } from 'bun:test';
import { createServer, type AddressInfo } from 'node:net';
import {
  detectServices,
  getCandidates,
  parseLinuxSockets,
  parseMacPorts,
  parseWindowsPorts,
  type TOpenPort
} from '../detect-services';
import { findMinecraftPids, parseCommands } from '../find-minecraft';

const open = (
  process: string,
  pid: number,
  ...ports: [TOpenPort['protocol'], number][]
): TOpenPort[] =>
  ports.map(([protocol, port]) => ({ protocol, port, pid, process }));

describe('detecting services', () => {
  test('should put games first and suggest only their ports', () => {
    const [game, other] = getCandidates(
      [
        ...open('backup', 1, ['tcp', 5000]),
        ...open('srcds', 2, ['tcp', 27015], ['udp', 27015])
      ],
      new Set()
    );

    expect(game).toEqual({
      name: "Garry's Mod",
      process: 'srcds',
      game: "Garry's Mod",
      ports: [
        { protocol: 'udp', port: 27015, isSuggested: true },
        // the remote console
        { protocol: 'tcp', port: 27015, isSuggested: false }
      ]
    });
    expect(other).toMatchObject({
      name: 'backup',
      game: undefined,
      ports: [{ port: 5000, isSuggested: false }]
    });
  });

  test('should leave out system ports, temporary ports and the app itself', () => {
    const candidates = getCandidates(
      [
        ...open('sshd', 1, ['tcp', 22]),
        ...open('browser', 2, ['udp', 51000]),
        ...open('vibekord', 3, ['tcp', 6000]),
        ...open('factorio', 4, ['udp', 34197], ['udp', 34197])
      ],
      new Set([3])
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      name: 'Factorio',
      ports: [{ port: 34197 }]
    });
  });

  test('should leave out system services and the search for devices', () => {
    const asService = (ports: TOpenPort[]) =>
      ports.map((port) => ({ ...port, isSystemService: true }));
    const candidates = getCandidates(
      [
        ...asService(open('svchost', 1, ['tcp', 5040], ['udp', 5050])),
        ...asService(open('java', 2, ['tcp', 25565], ['tcp', 5001])),
        ...open('chrome', 3, ['udp', 5353]),
        ...open('Spotify', 4, ['udp', 1900], ['udp', 57621], ['tcp', 4381])
      ],
      new Set()
    );

    // a game that was set up as a service is still offered
    expect(candidates).toMatchObject([
      { name: 'Minecraft', game: 'Minecraft', ports: [{ port: 25565 }] },
      { name: 'Spotify', game: undefined, ports: [{ port: 4381 }] }
    ]);
    expect(candidates.map(({ ports }) => ports.length)).toEqual([1, 1]);
  });

  test('should start with the port to join', () => {
    const [game] = getCandidates(
      open('acServer', 1, ['tcp', 5000], ['tcp', 8081], ['udp', 9600]),
      new Set()
    );

    expect(game?.ports).toEqual([
      { protocol: 'udp', port: 9600, isSuggested: true },
      { protocol: 'tcp', port: 8081, isSuggested: true },
      { protocol: 'tcp', port: 5000, isSuggested: false }
    ]);
  });

  test('should tell games with the same port apart by their program', () => {
    const candidates = getCandidates(
      [
        ...open('FactoryServer-L', 1, ['udp', 7777], ['tcp', 7777]),
        // cut by linux
        ...open('dontstarve_dedi', 2, ['udp', 10999]),
        ...open('cs2', 3, ['udp', 27015], ['tcp', 27015]),
        ...open('factorio', 4, ['udp', 5000]),
        ...open('unknown', 5, ['udp', 7777])
      ],
      new Set()
    );
    const names = candidates.map(({ game, process }) => [process, game]);

    expect(Object.fromEntries(names)).toEqual({
      'FactoryServer-L': 'Satisfactory',
      dontstarve_dedi: "Don't Starve Together",
      cs2: 'Counter-Strike 2',
      factorio: 'Factorio',
      unknown: undefined
    });
  });

  test('should recognize a minecraft world that was opened to lan', () => {
    const candidates = getCandidates(
      [
        // it also looks for other worlds
        ...open('java', 1, ['tcp', 64588], ['udp', 4445]),
        ...open('java', 2, ['tcp', 8080]),
        ...open('java', 3, ['tcp', 25565], ['tcp', 25575])
      ],
      new Set(),
      new Set([1, 3])
    );

    expect(candidates).toMatchObject([
      { game: 'Minecraft', ports: [{ port: 64588, isSuggested: true }] },
      {
        game: 'Minecraft',
        ports: [
          { port: 25565, isSuggested: true },
          // the remote console
          { port: 25575, isSuggested: false }
        ]
      },
      { game: undefined, ports: [{ port: 8080, isSuggested: false }] }
    ]);
  });

  test('should tell minecraft apart by its command', () => {
    const output = [
      '42 "C:\\jdk\\javaw.exe" -cp C:\\libraries\\com\\mojang\\client.jar Main',
      '  43 java -jar tools.jar',
      '44 ',
      ''
    ].join('\r\n');

    expect(parseCommands(output)).toEqual([42]);
  });

  test('should read the sockets of linux', () => {
    const table = [
      'sl local_address rem_address st tx_queue rx_queue tr tm->when retrnsmt uid timeout inode',
      '0: 00000000:63DD 00000000:0000 0A 00000000:00000000 00:00000000 00000000 1000 0 111 1',
      '1: 0100007F:1F90 0100007F:9999 01 00000000:00000000 00:00000000 00000000 1000 0 222 1',
      '2: 0A01A8C0:1F91 00000000:0000 0A 00000000:00000000 00:00000000 00000000 1000 0 333 1'
    ].join('\n');

    // neither a connection nor one that only the network reaches
    expect(parseLinuxSockets(table, 'tcp')).toEqual([
      { protocol: 'tcp', port: 25565, inode: '111' }
    ]);
  });

  test('should read the ports of windows in any language', () => {
    const netstat = [
      '  Proto  Lokale Adresse         Remoteadresse          Status           PID',
      '  TCP    0.0.0.0:25565          0.0.0.0:0              ABHÖREN          42',
      '  TCP    [::]:25565             [::]:0                 ABHÖREN          42',
      '  TCP    127.0.0.1:5000         127.0.0.1:61000        HERGESTELLT      42',
      '  UDP    0.0.0.0:9600           *:*                                    43',
      '  UDP    0.0.0.0:5050           *:*                                    44'
    ].join('\r\n');
    const tasklist = [
      '"javaw.exe","42","Console","1","1.024 K"',
      '"acServer.exe","43","Console","1","1.024 K"',
      '"svchost.exe","44","Services","0","1.024 K"'
    ].join('\r\n');

    const ports = parseWindowsPorts(netstat, tasklist);

    expect(ports).toMatchObject([
      ...open('javaw', 42, ['tcp', 25565], ['tcp', 25565]),
      ...open('acServer', 43, ['udp', 9600]),
      ...open('svchost', 44, ['udp', 5050])
    ]);
    expect(ports.map(({ isSystemService }) => isSystemService)).toEqual([
      false,
      false,
      false,
      true
    ]);
  });

  test('should read the ports of macos', () => {
    const output = [
      'p42',
      'cjava',
      'f10',
      'PTCP',
      'n*:25565',
      'p43',
      'cgame',
      'f3',
      'PUDP',
      'n127.0.0.1:9600',
      'n10.0.0.2:5000->10.0.0.3:443'
    ].join('\n');

    expect(parseMacPorts(output)).toEqual([
      ...open('java', 42, ['tcp', 25565]),
      ...open('game', 43, ['udp', 9600])
    ]);
  });

  test.if(process.platform === 'linux')(
    'should recognize the command of a real java program',
    async () => {
      const program = Bun.spawn(['sleep', '30'], {
        argv0: 'java-minecraft'
      });
      const other = Bun.spawn(['sleep', '30']);
      const found = await findMinecraftPids([
        { pid: program.pid, process: 'java' },
        { pid: other.pid, process: 'java' }
      ]);

      program.kill();
      other.kill();
      expect([...found]).toEqual([program.pid]);
    }
  );

  test.if(process.platform === 'linux')(
    'should find a real program, but not itself',
    async () => {
      const server = createServer();

      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });

      const { port } = server.address() as AddressInfo;
      const has = (candidates: Awaited<ReturnType<typeof detectServices>>) =>
        candidates.some(({ ports }) =>
          ports.some((entry) => entry.port === port)
        );

      expect(has(await detectServices(new Set()))).toBe(true);
      expect(has(await detectServices(new Set([process.pid])))).toBe(false);

      server.close();
    }
  );
});
