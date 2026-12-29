import {
  isSameSharedServicePort,
  KNOWN_GAMES,
  SHARED_SERVICE_MAX_NAME_LENGTH,
  SHARED_SERVICE_MAX_PORTS,
  SHARED_SERVICE_MIN_PORT,
  type TSharedServicePort
} from '@sharkord/shared';
import { execFile } from 'node:child_process';
import { readdir, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { TServiceCandidate } from '../../shared/types';
import { findMinecraftPids } from './find-minecraft';

const run = promisify(execFile);
const RUN_OPTIONS = {
  timeout: 10_000,
  maxBuffer: 16 * 1024 * 1024,
  windowsHide: true
};

// udp ports above this belong to programs that connect somewhere, not to servers
const FIRST_TEMPORARY_PORT = 32_768;
const LINUX_LISTENING = '0A';
const LINUX_UNCONNECTED = '07';
// as linux writes them: any address and the loopback one, for ipv4 and ipv6
const LINUX_LOCAL_ADDRESSES = [
  '00000000',
  '0100007F',
  '00000000000000000000000000000000',
  '0000000000000000FFFF00000100007F'
];
// ssdp, web service discovery, minecraft worlds, mdns, llmnr and spotify connect.
// programs listen there to find others, nobody plays on them
const DISCOVERY_PORTS = [1900, 3702, 4445, 5353, 5355, 57621];
const MINECRAFT = KNOWN_GAMES.find(({ name }) => name === 'Minecraft');
const LOCAL_ADDRESSES = ['0.0.0.0', '127.0.0.1', '*', '[::]'];

type TOpenPort = TSharedServicePort & {
  pid: number;
  process: string;
  isSystemService?: boolean;
};

const splitAddress = (value: string) => {
  const at = value.lastIndexOf(':');

  return { address: value.slice(0, at), port: Number(value.slice(at + 1)) };
};

const parseLinuxSockets = (
  table: string,
  protocol: TSharedServicePort['protocol']
) => {
  const wanted = protocol === 'tcp' ? LINUX_LISTENING : LINUX_UNCONNECTED;

  return table
    .split('\n')
    .slice(1)
    .flatMap((line) => {
      const columns = line.trim().split(/\s+/);
      const [address = '', port = ''] = (columns[1] ?? '').split(':');
      const inode = columns[9];

      if (columns[3] !== wanted || !inode) return [];
      if (!LINUX_LOCAL_ADDRESSES.includes(address)) return [];

      return [{ protocol, port: parseInt(port, 16), inode }];
    });
};

const readLinuxPorts = async (): Promise<TOpenPort[]> => {
  const tables = await Promise.all(
    (['tcp', 'tcp6', 'udp', 'udp6'] as const).map(async (name) => {
      const table = await readFile(`/proc/net/${name}`, 'utf8').catch(() => '');

      return parseLinuxSockets(table, name.startsWith('tcp') ? 'tcp' : 'udp');
    })
  );
  const sockets = new Map(tables.flat().map((entry) => [entry.inode, entry]));
  const entries = await readdir('/proc');
  const pids = entries.filter((entry) => /^\d+$/.test(entry));

  const found = await Promise.all(
    pids.map(async (pid) => {
      // the processes of other users cannot be read, and nobody could share them
      const files = await readdir(`/proc/${pid}/fd`).catch(() => []);
      const targets = await Promise.all(
        files.map((file) => readlink(`/proc/${pid}/fd/${file}`).catch(() => ''))
      );
      const own = targets.flatMap((target) => {
        const [, inode = ''] = /^socket:\[(\d+)\]$/.exec(target) ?? [];
        const socket = sockets.get(inode);

        return socket ? [socket] : [];
      });

      if (own.length === 0) return [];

      const name = await readFile(`/proc/${pid}/comm`, 'utf8').catch(() => '');

      return own.map(({ protocol, port }) => ({
        protocol,
        port,
        pid: Number(pid),
        process: name.trim()
      }));
    })
  );

  return found.flat();
};

// the state is translated, but a listening socket has no other side
const parseWindowsPorts = (netstat: string, tasklist: string): TOpenPort[] => {
  const processes = new Map(
    tasklist.split(/\r?\n/).flatMap((line) => {
      const [, name, pid, session] =
        /^"([^"]*)","(\d+)","[^"]*","(\d+)"/.exec(line) ?? [];

      if (!name || !pid) return [];

      const details = {
        process: name.replace(/\.exe$/i, ''),
        // windows keeps its services in the first session, where nobody signs in
        isSystemService: session === '0'
      };

      return [[Number(pid), details] as const];
    })
  );

  return netstat.split(/\r?\n/).flatMap((line) => {
    const columns = line.trim().split(/\s+/);
    const [type = '', local = '', remote = ''] = columns;
    const pid = Number(columns.at(-1));
    const { address, port } = splitAddress(local);
    const isTcp = type === 'TCP' && /^(0\.0\.0\.0|\[::\]):0$/.test(remote);
    const isUdp = type === 'UDP' && remote === '*:*';

    if (!isTcp && !isUdp) return [];
    if (!LOCAL_ADDRESSES.includes(address)) return [];

    const { process = '', isSystemService = false } = processes.get(pid) ?? {};

    return [
      {
        protocol: isTcp ? ('tcp' as const) : ('udp' as const),
        port,
        pid,
        process,
        isSystemService
      }
    ];
  });
};

const readWindowsPorts = async () => {
  const folder = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const [netstat, tasklist] = await Promise.all([
    run(path.join(folder, 'netstat.exe'), ['-ano'], RUN_OPTIONS),
    run(path.join(folder, 'tasklist.exe'), ['/fo', 'csv', '/nh'], RUN_OPTIONS)
  ]);

  return parseWindowsPorts(netstat.stdout, tasklist.stdout);
};

// one field per line: p is the process, c its name, P the protocol and n the address
const parseMacPorts = (output: string): TOpenPort[] => {
  const ports: TOpenPort[] = [];
  let pid = 0;
  let name = '';
  let protocol = '';

  for (const line of output.split('\n')) {
    const value = line.slice(1);

    if (line.startsWith('p')) pid = Number(value);
    else if (line.startsWith('c')) name = value;
    else if (line.startsWith('P')) protocol = value.toLowerCase();
    else if (line.startsWith('n')) {
      const { address, port } = splitAddress(value);

      if (value.includes('->') || !LOCAL_ADDRESSES.includes(address)) continue;

      if (protocol === 'tcp' || protocol === 'udp') {
        ports.push({ protocol, port, pid, process: name });
      }
    }
  }

  return ports;
};

const readMacPorts = async () => {
  const { stdout } = await run(
    '/usr/sbin/lsof',
    ['-nP', '-iTCP', '-sTCP:LISTEN', '-iUDP', '-F', 'pcPn'],
    RUN_OPTIONS
  );

  return parseMacPorts(stdout);
};

const readOpenPorts = async (): Promise<TOpenPort[]> => {
  if (process.platform === 'linux') return readLinuxPorts();
  if (process.platform === 'win32') return readWindowsPorts();
  if (process.platform === 'darwin') return readMacPorts();

  return [];
};

// linux cuts the names of programs
const LINUX_NAME_LENGTH = 15;

const isProgramOf = (program: string, prefix: string) => {
  const name = program.toLowerCase();
  const start = prefix.toLowerCase();

  if (name.startsWith(start)) return true;

  return name.length === LINUX_NAME_LENGTH && start.startsWith(name);
};

/** the program tells more than the port, which several games can share */
const findGame = (entries: TOpenPort[]) => {
  const [first] = entries;
  const program = first?.process ?? '';
  const byProgram = KNOWN_GAMES.find(({ processes = [] }) =>
    processes.some((prefix) => isProgramOf(program, prefix))
  );

  if (byProgram) return byProgram;

  return KNOWN_GAMES.find(
    ({ hasOwnPort, ports: [port] }) =>
      hasOwnPort &&
      port &&
      entries.some((entry) => isSameSharedServicePort(entry, port))
  );
};

/** groups what is open by program, with the known games first */
const getCandidates = (
  openPorts: TOpenPort[],
  ownPids: ReadonlySet<number>,
  minecraftPids: ReadonlySet<number> = new Set()
): TServiceCandidate[] => {
  const isKnownPort = (port: TSharedServicePort) =>
    KNOWN_GAMES.some(({ ports }) =>
      ports.some((known) => isSameSharedServicePort(known, port))
    );
  const byPid = new Map<number, TOpenPort[]>();

  for (const entry of openPorts) {
    const { protocol, port, pid } = entry;
    const isTemporary = protocol === 'udp' && port >= FIRST_TEMPORARY_PORT;
    const isDiscovery = protocol === 'udp' && DISCOVERY_PORTS.includes(port);
    const isNoise = isTemporary || isDiscovery || entry.isSystemService;

    if (!Number.isInteger(port) || port < SHARED_SERVICE_MIN_PORT) continue;
    if (ownPids.has(pid) || (isNoise && !isKnownPort(entry))) continue;

    const others = byPid.get(pid) ?? [];
    const isListed = others.some((other) =>
      isSameSharedServicePort(other, entry)
    );

    // the same port for ipv4 and ipv6
    if (!isListed) byPid.set(pid, [...others, entry]);
  }

  const candidates = [...byPid].map(([pid, entries]) => {
    const known = minecraftPids.has(pid) ? MINECRAFT : findGame(entries);
    // a game with a port of its own choice, such as a minecraft world opened to lan
    const isOnlyPort = !!known && entries.length === 1;
    // the port to join comes first, those the game does not need come last
    const getRank = (port: TSharedServicePort) => {
      const rank = known?.ports.findIndex((entry) =>
        isSameSharedServicePort(entry, port)
      );

      return rank === undefined || rank === -1 ? Infinity : rank;
    };
    const process = entries[0]?.process ?? '';
    const ports = entries
      .map(({ protocol, port }) => ({
        protocol,
        port,
        // everything else could be a remote console, so the person has to pick it
        isSuggested: isOnlyPort || getRank({ protocol, port }) !== Infinity
      }))
      .sort((a, b) => {
        const [rankA, rankB] = [getRank(a), getRank(b)];

        return rankA === rankB ? a.port - b.port : rankA - rankB;
      })
      .slice(0, SHARED_SERVICE_MAX_PORTS);

    return {
      name: (known?.name ?? process).slice(0, SHARED_SERVICE_MAX_NAME_LENGTH),
      process,
      game: known?.name,
      ports
    };
  });

  return candidates.sort(
    (a, b) =>
      Number(!!b.game) - Number(!!a.game) || a.name.localeCompare(b.name)
  );
};

/** reads what the system lists. nothing is probed, and nothing leaves this computer */
const detectServices = async (ownPids: ReadonlySet<number>) => {
  const openPorts = await readOpenPorts();
  const minecraftPids = await findMinecraftPids(openPorts);

  return getCandidates(openPorts, ownPids, minecraftPids);
};

export {
  detectServices,
  getCandidates,
  parseLinuxSockets,
  parseMacPorts,
  parseWindowsPorts,
  readOpenPorts
};
export type { TOpenPort };
