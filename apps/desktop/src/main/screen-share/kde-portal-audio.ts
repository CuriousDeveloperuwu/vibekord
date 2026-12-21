import { execFile } from 'node:child_process';
import { open } from 'node:fs/promises';
import {
  getAudioProcesses,
  type TAudioProcess,
  type TPipeWireNode
} from './chromium-audio-processes';

// KWin's ScreenCastManager::streamWindow names the stream after desktopFileName;
// ScreenCastStream::createStream uses "kwin-screencast-" + that object name.
// Only examine the exact node returned by this portal Start, not active windows.
// The graph is local and stays local; never log window names or graph contents.
type TProperties = Record<string, unknown>;
type TGraphObject = {
  id: number;
  type: string;
  info?: { props?: TProperties };
};

const isObject = (value: unknown): value is TGraphObject =>
  !!value &&
  typeof value === 'object' &&
  typeof (value as TGraphObject).id === 'number' &&
  typeof (value as TGraphObject).type === 'string';

const props = (value?: TGraphObject): TProperties => value?.info?.props ?? {};
const isKWin = (value: unknown) => value === 'kwin_wayland';
const nodeType = 'PipeWire:Interface:Node';
const clientType = 'PipeWire:Interface:Client';
const namePrefix = 'kwin-screencast-';
const validId = /^[a-zA-Z0-9._-]{1,150}$/;

const findKdeWindowAppId = (
  graph: unknown,
  nodeId: number
): string | undefined => {
  if (
    !Array.isArray(graph) ||
    !Number.isInteger(nodeId) ||
    nodeId <= 0 ||
    nodeId > 0xffffffff
  )
    return;
  const objects = graph.filter(isObject);
  const matching = objects.filter(
    (object) => object.id === nodeId && object.type === nodeType
  );
  if (matching.length !== 1) return;
  const p = props(matching[0]);
  const name = p['media.name'];
  if (
    p['media.class'] !== 'Stream/Output/Video' ||
    typeof name !== 'string' ||
    !name.startsWith(namePrefix)
  )
    return;
  const clientId = p['client.id'];
  const client = objects.find(
    (object) =>
      object.type === clientType &&
      (typeof clientId === 'number' || typeof clientId === 'string') &&
      String(object.id) === String(clientId)
  );
  // Some PipeWire versions keep process properties only on the owning client.
  // Never rely on a display label alone.
  if (
    !isKWin(p['application.process.binary']) &&
    !isKWin(props(client)['application.process.binary'])
  )
    return;
  const id = name.slice(namePrefix.length);
  return validId.test(id) ? id : undefined;
};

// Never use substring, edit-distance or current focus. Prefer explicit
// application IDs, then exact desktop/binary identities. Only a single audio
// process is accepted. Desktop IDs often omit ".desktop"; Wine exe names are
// case-insensitive, unlike general Linux desktop IDs.
const normalized = (value: string) => value.replace(/\.desktop$/, '');
const exactBinary = (binary: string, appId: string) =>
  binary === appId ||
  (/\.exe$/i.test(binary) &&
    /\.exe$/i.test(appId) &&
    binary.toLowerCase() === appId.toLowerCase());

const matchKdeAudioProcess = (
  appId: string,
  nodes: TPipeWireNode[],
  ownNodes: TPipeWireNode[]
): TAudioProcess[] => {
  if (!validId.test(appId)) return [];
  const id = normalized(appId);
  const explicit = getAudioProcesses(
    nodes.filter(
      (n) =>
        typeof n['application.id'] === 'string' &&
        normalized(n['application.id']) === id
    ),
    ownNodes
  );
  if (explicit.length) return explicit;
  // Do not collapse reverse-DNS IDs to arbitrary last components.
  return getAudioProcesses(
    nodes.filter(
      (n) =>
        typeof n['application.process.binary'] === 'string' &&
        exactBinary(n['application.process.binary'], id)
    ),
    ownNodes
  );
};

const readGraph = (signal: AbortSignal): Promise<unknown> =>
  new Promise((resolve) => {
    execFile(
      'pw-dump',
      [],
      { encoding: 'utf8', timeout: 1800, maxBuffer: 4 * 1024 * 1024, signal },
      (error, stdout) => {
        if (error) return resolve(undefined);
        try {
          resolve(JSON.parse(stdout));
        } catch {
          resolve(undefined);
        }
      }
    );
  });

const isKdeDesktop = () =>
  process.platform === 'linux' &&
  (/(^|:)(KDE|Plasma)(:|$)/i.test(process.env.XDG_CURRENT_DESKTOP ?? '') ||
    process.env.KDE_FULL_SESSION === 'true');

const resolveKdeWindowAppId = async (nodeId: number, signal: AbortSignal) => {
  if (!isKdeDesktop() || signal.aborted || !nodeId) return;
  const graph = await readGraph(signal);
  if (!signal.aborted) return findKdeWindowAppId(graph, nodeId);
};

// Steam/Proton may use the desktop ID steam_app_<id>, but Pulse/PipeWire
// labels the Wine process with its .exe. Only compare the exact SteamAppId of
// an already enumerated audio PID. Read just a bounded prefix, no logging,
// never retain or return the rest of the environment.
const readSteamAppId = async (pid: string): Promise<string | undefined> => {
  if (!/^[1-9][0-9]{0,9}$/.test(pid)) return;
  try {
    const file = await open(`/proc/${pid}/environ`, 'r');
    try {
      const buffer = Buffer.alloc(64 * 1024);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      // Discard a potentially truncated final entry.
      const fields = buffer.subarray(0, bytesRead).toString().split('\0');
      fields.pop();
      const entry = fields.find((value) =>
        /^SteamAppId=[1-9][0-9]{0,9}$/.test(value)
      );
      return entry?.slice('SteamAppId='.length);
    } finally {
      await file.close();
    }
  } catch {
    return;
  }
};

const matchSteamAudioProcess = async (
  appId: string,
  processes: TAudioProcess[],
  signal: AbortSignal,
  readAppId = readSteamAppId
): Promise<TAudioProcess[]> => {
  const match = /^steam_app_([1-9][0-9]{0,9})(?:\.desktop)?$/.exec(appId);
  if (!match || signal.aborted) return [];
  // Do not expand an unbounded local graph into file reads.
  if (processes.length > 64) return [];
  const candidates = await Promise.all(
    processes.map(async (candidate) =>
      !signal.aborted && (await readAppId(candidate.pid)) === match[1]
        ? candidate
        : undefined
    )
  );
  return signal.aborted
    ? []
    : candidates.filter((candidate): candidate is TAudioProcess => !!candidate);
};

export {
  findKdeWindowAppId,
  isKdeDesktop,
  matchKdeAudioProcess,
  matchSteamAudioProcess,
  resolveKdeWindowAppId
};
