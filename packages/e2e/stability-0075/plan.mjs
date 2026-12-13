import { offerModes } from './signaling.mjs';
export const minimumSoakMinutes = 60;
export const minimumCycles = 10;
export const reconnectModes = ['absent', 'malformed', 'version-skewed', 'valid'];
const bounded = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
export function parsePlan(minutes = '60', cycles = '10', sampleSeconds = '60') {
  if (![minutes, cycles, sampleSeconds].every(value => typeof value === 'string' && /^\d+$/.test(value))) throw Error('Use integer duration, cycle count and sample interval');
  const plan = { minutes: Number(minutes), cycles: Number(cycles), sampleSeconds: Number(sampleSeconds) };
  if (!bounded(plan.minutes, 1, 480) || !bounded(plan.cycles, 4, 100) || !bounded(plan.sampleSeconds, 15, 120)) throw Error('Invalid soak plan');
  return plan;
}
export function summarizeSoak(plan, evidence) {
  const continuous = evidence.continuousSeconds >= plan.minutes * 60 && evidence.samples >= Math.ceil(plan.minutes * 60 / plan.sampleSeconds) && evidence.maxSampleGapSeconds <= plan.sampleSeconds + 30;
  const modes = new Set(evidence.reconnects.filter(row => row.pass === true && row.newSocket === true && row.offerVerified === true).map(row => row.mode));
  const cycles = evidence.completedCycles === plan.cycles;
  const allReconnects = evidence.reconnects.length === plan.cycles && evidence.reconnects.every((row, i) => row.mode === reconnectModes[i % reconnectModes.length] && row.pass && row.newSocket && row.offerVerified);
  const passed = evidence.status === 'pass' && continuous && cycles && allReconnects && offerModes.every(mode => modes.has(mode)) && evidence.cleanup === true;
  return { passed, fullDuration: passed && plan.minutes >= minimumSoakMinutes && plan.cycles >= minimumCycles,
    continuous, cycles, reconnects: allReconnects, modes: [...modes] };
}
