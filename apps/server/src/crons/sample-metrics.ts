import os from 'os';
import { getSettings } from '../db/queries/server';
import {
  startEventLoopMonitor,
  stopEventLoopMonitor,
  takeEventLoopLag
} from '../utils/event-loop-lag';
import { addMetricsSample } from '../utils/metrics-samples';
import { getOnlineUserCount } from '../utils/wss';
import {
  getVoiceLoad,
  getWorkerMemory,
  getWorkerUsage,
  toPercent
} from './helpers';

type TCpuTimes = {
  at: number;
  process: number;
  worker: number | null;
  systemBusy: number;
  systemTotal: number;
};

let previous: TCpuTimes | undefined;

const sampleMetrics = async () => {
  const { metricsEnabled } = await getSettings();

  if (!metricsEnabled) {
    previous = undefined;

    stopEventLoopMonitor();

    return;
  }

  startEventLoopMonitor();

  const [workerUsage, voiceLoad] = await Promise.all([
    getWorkerUsage(),
    getVoiceLoad()
  ]);

  const { user, system } = process.cpuUsage();
  const rss = process.memoryUsage.rss();
  let systemBusy = 0;
  let systemIdle = 0;

  // the chart only needs aggregate CPU time, so avoid per-core load reports
  // and the subprocess used by systeminformation on Linux.
  for (const { times } of os.cpus()) {
    systemBusy += times.user + times.nice + times.sys + times.irq;
    systemIdle += times.idle;
  }

  const current: TCpuTimes = {
    at: performance.now(),
    process: user + system,
    systemBusy,
    systemTotal: systemBusy + systemIdle,
    worker: workerUsage
      ? (workerUsage.ru_utime + workerUsage.ru_stime) * 1000
      : null
  };

  const last = previous;

  previous = current;

  if (!last) return;

  const elapsedMicros =
    (current.at - last.at) * 1000 * os.availableParallelism();

  let workerCpu: number | null = null;

  if (current.worker !== null && last.worker !== null) {
    workerCpu = toPercent(current.worker - last.worker, elapsedMicros);
  }

  const systemElapsed = current.systemTotal - last.systemTotal;
  const systemUsed = Math.max(0, current.systemBusy - last.systemBusy);

  addMetricsSample({
    timestamp: Date.now(),
    cpu: toPercent(current.process - last.process, elapsedMicros),
    memory: rss,
    systemCpu: systemElapsed > 0 ? toPercent(systemUsed, systemElapsed) : 0,
    systemMemoryUsed: os.totalmem() - os.freemem(),
    systemMemoryTotal: os.totalmem(),
    workerCpu,
    workerMemory: await getWorkerMemory(workerUsage),
    onlineUsers: getOnlineUserCount(),
    ...voiceLoad,
    eventLoopLag: takeEventLoopLag()
  });
};

export { sampleMetrics };
