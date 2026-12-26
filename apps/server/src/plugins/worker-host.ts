/**
 * Runs in a process of its own, started with `bun -e`, so the compiled server needs no
 * extra file for it.
 *
 * The guard lives in a thread, because the code of the plugin can block the main one. It
 * ends the process above the memory limit, and when the server is gone.
 */
const GUARD_SOURCE = `
  setInterval(() => {
    if (process.ppid !== PARENT || process.memoryUsage.rss() > LIMIT) {
      process.kill(process.pid, 'SIGKILL');
    }
  }, 50);

  postMessage('ready');
`;

const WORKER_HOST_SOURCE = `
  const [entry, limit] = process.argv.slice(-2);
  const constants = 'const LIMIT = ' + Number(limit) + ', PARENT = ' + process.ppid + ';';
  const guard = new Worker(
    URL.createObjectURL(new Blob([constants, ${JSON.stringify(GUARD_SOURCE)}]))
  );

  await new Promise((resolve) => { guard.onmessage = resolve; });

  process.on('disconnect', () => process.exit());

  try {
    const { default: run } = await import(entry);

    if (typeof run !== 'function') {
      throw new Error('A worker file needs a function as its default export.');
    }

    process.on('message', async ({ id, input }) => {
      try {
        process.send({ id, result: await run(input) });
      } catch (error) {
        process.send({ id, error: String(error?.message ?? error) });
      }
    });

    process.send({ ready: true });
  } catch (error) {
    process.send({ failed: String(error?.message ?? error) });
  }
`;

type TWorkerHostMessage =
  | { ready: true }
  | { failed: string }
  | { id: number; result?: unknown; error?: string };

export { WORKER_HOST_SOURCE };
export type { TWorkerHostMessage };
