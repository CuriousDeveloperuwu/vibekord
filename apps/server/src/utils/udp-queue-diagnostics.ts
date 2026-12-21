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

const trackUdpQueuePressure = () => {
  let previous: ReturnType<typeof readUdpQueues> = new Map();
  let risingSamples = 0;
  let highSamples = 0;
  let pendingDrops = 0;
  let lastWarning = -Infinity;
  return (current: typeof previous, now: number) => {
    let txQueueBytes = 0;
    let rxQueueBytes = 0;
    let growing = false;
    let high = false;
    for (const [inode, socket] of current) {
      const before = previous.get(inode);
      if (before) {
        pendingDrops += Math.max(0, socket.drops - before.drops);
        growing ||=
          socket.txQueueBytes >= 16384 &&
          socket.txQueueBytes > before.txQueueBytes;
      }
      high ||= socket.txQueueBytes >= 16384;
      txQueueBytes += socket.txQueueBytes;
      rxQueueBytes += socket.rxQueueBytes;
    }
    previous = current;
    risingSamples = growing ? risingSamples + 1 : 0;
    highSamples = high ? highSamples + 1 : 0;
    const queueGrowing = risingSamples >= 2;
    const queueSustained = highSamples >= 3;
    if (
      (!pendingDrops && !queueGrowing && !queueSustained) ||
      now - lastWarning < 5000
    )
      return;
    const socketDrops = pendingDrops;
    pendingDrops = 0;
    lastWarning = now;
    return {
      socketDrops,
      txQueueBytes,
      rxQueueBytes,
      queueGrowing,
      queueSustained
    };
  };
};

const monitorUdpQueues = (server: WebRtcServer, port: number) => {
  if (process.platform !== 'linux') return;
  const observe = trackUdpQueuePressure();
  let timer: ReturnType<typeof setTimeout>;
  const sample = async () => {
    const tables = await Promise.allSettled([
      readFile('/proc/net/udp', 'utf8'),
      readFile('/proc/net/udp6', 'utf8')
    ]);
    if (server.closed || tables.every((table) => table.status === 'rejected'))
      return;
    const sockets = new Map(
      tables.flatMap((table) =>
        table.status === 'fulfilled'
          ? [...readUdpQueues(table.value, port)]
          : []
      )
    );
    const pressure = observe(sockets, performance.now());
    if (pressure)
      recordServerDiagnostic('warn', 'media UDP queue pressure', pressure);
    timer = setTimeout(sample, 2000);
    timer.unref();
  };
  timer = setTimeout(sample, 2000);
  timer.unref();
  server.observer.once('close', () => clearTimeout(timer));
};

export { monitorUdpQueues, readUdpQueues, trackUdpQueuePressure };
