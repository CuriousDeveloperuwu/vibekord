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

export { getAudioProcesses, getProcessAudioRule, sameAudioProcess };
export type { TAudioProcess, TChromiumAudioSelection, TPipeWireNode };
