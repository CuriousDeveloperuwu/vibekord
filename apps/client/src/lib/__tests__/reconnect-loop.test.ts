import { expect, test } from 'bun:test';
import {
  createReconnectLoop,
  RECONNECT_DELAYS_MS,
  type TAttemptResult
} from '../reconnect-loop';

const waitFor = async (condition: () => boolean) => {
  const end = Date.now() + 1500;
  while (!condition()) {
    if (Date.now() >= end) throw new Error('Reconnect test timed out');
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
};

const deferred = () => {
  let resolve!: (value: TAttemptResult) => void;
  const promise = new Promise<TAttemptResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test('simultaneous close/rejected handshake only consumes one attempt', async () => {
  const scheduled: number[] = [];
  const started: number[] = [];
  const settled: string[] = [];
  const first = deferred();
  let calls = 0;
  const loop = createReconnectLoop(
    {
      attempt: () =>
        ++calls === 1 ? first.promise : Promise.resolve('connected'),
      onTimeout: () => 'retry',
      onScheduled: (attempt) => scheduled.push(attempt),
      onStarted: (attempt) => started.push(attempt),
      onSettled: (outcome) => settled.push(outcome)
    },
    [2, 4, 8],
    1000
  );

  try {
    expect(loop.start()).toBe(true);
    expect(loop.start()).toBe(false);
    await waitFor(() => calls === 1);
    expect(loop.start()).toBe(false);
    expect(scheduled).toEqual([1]);
    first.resolve('retry');
    await waitFor(() => settled.length === 1);
    expect(scheduled).toEqual([1, 2]);
    expect(started).toEqual([1, 2]);
    expect(settled).toEqual(['connected']);
    expect(loop.active).toBe(false);
  } finally {
    loop.cancel();
  }
});

test('one stalled attempt times out; its late result cannot affect the next attempt', async () => {
  const first = deferred();
  const second = deferred();
  const settled: string[] = [];
  const scheduled: number[] = [];
  let calls = 0;
  let timeouts = 0;
  let firstCurrent: (() => boolean) | undefined;
  const loop = createReconnectLoop(
    {
      attempt: (isCurrent) => {
        if (++calls === 1) {
          firstCurrent = isCurrent;
          return first.promise;
        }
        return second.promise;
      },
      onTimeout: () => {
        timeouts++;
        return 'retry';
      },
      onScheduled: (attempt) => scheduled.push(attempt),
      onStarted: () => {},
      onSettled: (result) => settled.push(result)
    },
    [1, 1, 1],
    40
  );

  try {
    loop.start();
    await waitFor(() => calls === 2);
    expect(timeouts).toBe(1);
    expect(firstCurrent?.()).toBe(false);
    first.resolve('connected');
    second.resolve('connected');
    await waitFor(() => settled.length === 1);
    expect(scheduled).toEqual([1, 2]);
    expect(settled).toEqual(['connected']);
  } finally {
    loop.cancel();
  }
});

test('cancel invalidates pending work and the next connection starts at one', async () => {
  const first = deferred();
  const scheduled: number[] = [];
  const settled: string[] = [];
  let calls = 0;
  const loop = createReconnectLoop(
    {
      attempt: () =>
        ++calls === 1 ? first.promise : Promise.resolve('interaction'),
      onTimeout: () => 'retry',
      onScheduled: (attempt) => scheduled.push(attempt),
      onStarted: () => {},
      onSettled: (outcome) => settled.push(outcome)
    },
    [1, 2, 4],
    1000
  );

  try {
    loop.start();
    await waitFor(() => calls === 1);
    loop.cancel();
    first.resolve('retry');
    loop.start();
    await waitFor(() => settled.length === 1);
    expect(scheduled).toEqual([1, 1]);
    expect(settled).toEqual(['interaction']);
  } finally {
    loop.cancel();
  }
});

test('five retries exhaust once, terminal errors stop immediately', async () => {
  const scheduled: number[] = [];
  const settled: string[] = [];
  let terminal = false;
  const loop = createReconnectLoop(
    {
      attempt: async () => (terminal ? 'terminal' : 'retry'),
      onTimeout: () => 'retry',
      onScheduled: (attempt) => scheduled.push(attempt),
      onStarted: () => {},
      onSettled: (outcome) => settled.push(outcome)
    },
    [1, 1, 1, 1, 1],
    1000
  );

  try {
    loop.start();
    await waitFor(() => settled.length === 1);
    expect(scheduled).toEqual([1, 2, 3, 4, 5]);
    expect(settled).toEqual(['exhausted']);
    terminal = true;
    loop.start();
    await waitFor(() => settled.length === 2);
    expect(scheduled).toEqual([1, 2, 3, 4, 5, 1]);
    expect(settled).toEqual(['exhausted', 'terminal']);
  } finally {
    loop.cancel();
  }
});

test('five default retries span at least one minute', () => {
  expect(RECONNECT_DELAYS_MS.length).toBe(5);
  expect(RECONNECT_DELAYS_MS.reduce((total, ms) => total + ms, 0)).toBe(60_000);
});
