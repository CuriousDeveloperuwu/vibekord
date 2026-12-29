type TPipeWireNode = Record<string, string>;

type TAudioProcess = {
  binary: string;
  pid: string;
  name: string;
};

type TChromiumAudioSelection = 'system' | TAudioProcess;

const isSafeLabel = (value: string | undefined): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= 256 &&
  // eslint-disable-next-line no-control-regex -- reject control characters in local picker labels
  !/[\x00-\x1f\x7f]/.test(value);

const getAudioProcesses = (
  nodes: TPipeWireNode[],
  ownNodes: TPipeWireNode[]
): TAudioProcess[] => {
  const processes = new Map<string, TAudioProcess>();

  for (const node of nodes) {
    const binary = node['application.process.binary'];
    const pid = node['application.process.id'];
    const name = node['application.name'];
    if (
      node['media.class'] !== 'Stream/Output/Audio' ||
      !isSafeLabel(binary) ||
      typeof pid !== 'string' ||
      !/^[1-9][0-9]{0,9}$/.test(pid) ||
      ownNodes.some((rule) =>
        Object.entries(rule).every(([key, value]) => node[key] === value)
      )
    ) {
      continue;
    }

    const key = `${pid}:${binary}`;
    if (!processes.has(key) || isSafeLabel(name)) {
      processes.set(key, {
        binary,
        pid,
        name: isSafeLabel(name) ? name : binary
      });
    }
  }

  return [...processes.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.pid.localeCompare(b.pid)
  );
};

const getProcessAudioRule = ({
  binary,
  pid
}: TAudioProcess): TPipeWireNode => ({
  'media.class': 'Stream/Output/Audio',
  'node.link-group': '',
  'application.process.binary': binary,
  'application.process.id': pid
});

const sameAudioProcess = (a: TAudioProcess, b: TAudioProcess) =>
  a.pid === b.pid && a.binary === b.binary;

// apps that play into a virtual output (easyeffects, a filter chain) never reach a speaker
// themselves, so the default rules skip them and the share is silent
const ALL_OUTPUTS_RULES = {
  // venmic reads a missing property as empty, so this skips loopback and filter chain nodes:
  // their output already carries the apps feeding them, our own voices included
  include: [{ 'media.class': 'Stream/Output/Audio', 'node.link-group': '' }],
  only_speakers: false,
  only_default_speakers: false
};

const DEFAULT_SPEAKER_RULES = {
  include: [],
  only_speakers: true,
  only_default_speakers: true
};

const getSystemAudioRules = (allOutputs: boolean) =>
  allOutputs ? ALL_OUTPUTS_RULES : DEFAULT_SPEAKER_RULES;

export {
  ALL_OUTPUTS_RULES,
  getAudioProcesses,
  getProcessAudioRule,
  getSystemAudioRules,
  sameAudioProcess
};
export type { TAudioProcess, TChromiumAudioSelection, TPipeWireNode };
