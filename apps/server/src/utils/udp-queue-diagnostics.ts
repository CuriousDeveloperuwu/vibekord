import type { WebRtcServer } from 'mediasoup/types';
import { readFile } from 'node:fs/promises';
import { recordServerDiagnostic } from '../helpers/diagnostics';

const readUdpQueues = (table: string, port: number) => {
  const sockets = new Map<
    string,
    { txQueueBytes: number; rxQueueBytes: number; drops: number }
  >();
  for (const row of table.split('\n').slice(1)) {
    const fields = row.trim().split(/\s+/);
    const localPort = fields[1]?.split(':')[1];
    if (!localPort || Number.parseInt(localPort, 16) !== port) continue;
    const queue = fields[4];
    const inode = fields[9];
    const drops = Number(fields[12]);
    if (!queue || !inode || !Number.isSafeInteger(drops)) continue;
    const [tx, rx] = queue.split(':');
    if (!tx || !rx) continue;
    const txQueueBytes = Number.parseInt(tx, 16);
    const rxQueueBytes = Number.parseInt(rx, 16);
    if (!Number.isFinite(txQueueBytes) || !Number.isFinite(rxQueueBytes))
      continue;
    sockets.set(inode, { txQueueBytes, rxQueueBytes, drops });
  }
  return sockets;
};

const monitorUdpQueues = (server: WebRtcServer, port: number) => {
  if (process.platform !== 'linux') return;
  let previous: ReturnType<typeof readUdpQueues> = new Map();
  let risingSamples = 0;
  let lastWarning = -Infinity;
  let timer: ReturnType<typeof setTimeout>;
  const sample = async () => {
    const tables = await Promise.allSettled([
      readFile('/proc/net/udp', 'utf8'),
      readFile('/proc/net/udp6', 'utf8')
    ]);
    if (server.closed || tables.every((table) => table.status === 'rejected'))
      return;
    const current: typeof previous = new Map();
    let socketDrops = 0;
    let txQueueBytes = 0;
    let rxQueueBytes = 0;
    let growing = false;
    for (const table of tables) {
      if (table.status !== 'fulfilled') continue;
      for (const [inode, socket] of readUdpQueues(table.value, port)) {
        const before = previous.get(inode);
        if (before) {
          socketDrops += Math.max(0, socket.drops - before.drops);
          growing ||=
            socket.txQueueBytes >= 16384 &&
            socket.txQueueBytes > before.txQueueBytes;
        }
        txQueueBytes += socket.txQueueBytes;
        rxQueueBytes += socket.rxQueueBytes;
        current.set(inode, socket);
      }
    }
    previous = current;
    risingSamples = growing ? risingSamples + 1 : 0;
    const now = performance.now();
    if ((socketDrops || risingSamples >= 2) && now - lastWarning >= 5000) {
      lastWarning = now;
      recordServerDiagnostic('warn', 'media UDP queue pressure', {
        socketDrops,
        txQueueBytes,
        rxQueueBytes
      });
    }
    timer = setTimeout(sample, 2000);
    timer.unref();
  };
  timer = setTimeout(sample, 2000);
  timer.unref();
  server.observer.once('close', () => clearTimeout(timer));
};

export { monitorUdpQueues, readUdpQueues };
