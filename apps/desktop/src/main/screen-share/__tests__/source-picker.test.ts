import { describe, expect, test } from 'bun:test';
import type { DesktopCapturerSource, WebContents } from 'electron';
import { IpcChannel } from '../../../shared/constants';
import type { TSourcePickRequest } from '../../../shared/types';
import { createSourcePicker } from '../source-picker';

const JPEG = Buffer.from('jpeg');
const THUMBNAIL = `data:image/jpeg;base64,${JPEG.toString('base64')}`;

const createSource = (id: string, name: string) =>
  ({
    id,
    name,
    thumbnail: { isEmpty: () => false, toJPEG: () => JPEG }
  }) as unknown as DesktopCapturerSource;

const SCREEN = createSource('screen:0:0', 'Entire screen');
const WINDOW = createSource('window:42:0', 'Terminal');

const createPicker = (refreshMs = 1500) => {
  const sent: TSourcePickRequest[] = [];
  const openStates: boolean[] = [];

  const shellContents = {
    send: (channel: string, request: TSourcePickRequest) => {
      if (channel === IpcChannel.SOURCE_PICK_REQUESTED) {
        sent.push(request);
      }
    }
  } as unknown as WebContents;

  const picker = createSourcePicker(
    shellContents,
    (open) => openStates.push(open),
    refreshMs
  );

  return { picker, sent, openStates };
};

describe('source picker', () => {
  test('offers every source to the shell with its kind and a thumbnail', () => {
    const { picker, sent, openStates } = createPicker();

    picker.pick([SCREEN, WINDOW]);

    expect(openStates).toEqual([true]);
    expect(sent).toEqual([
      {
        requestId: 1,
        sources: [
          {
            id: 'screen:0:0',
            name: 'Entire screen',
            kind: 'screen',
            thumbnail: THUMBNAIL
          },
          {
            id: 'window:42:0',
            name: 'Terminal',
            kind: 'window',
            thumbnail: THUMBNAIL
          }
        ]
      }
    ]);
  });

  test('shares the source the user picked and closes the picker', async () => {
    const { picker, openStates } = createPicker();
    const picked = picker.pick([SCREEN, WINDOW]);

    picker.answer(1, 'window:42:0');

    expect(await picked).toBe('window:42:0');
    expect(openStates).toEqual([true, false]);
  });

  test('offers an approved window even when a thumbnail is unavailable', async () => {
    const { picker, sent } = createPicker();
    const window = {
      ...WINDOW,
      thumbnail: { isEmpty: () => true } as Electron.NativeImage
    };
    const picked = picker.pick([window]);

    expect(sent[0].sources[0].thumbnail).toBe('');
    picker.answer(1, window.id);
    expect(await picked).toBe(window.id);
  });

  test('shares nothing when the user cancels', async () => {
    const { picker } = createPicker();
    const picked = picker.pick([SCREEN, WINDOW]);

    picker.answer(1, null);

    expect(await picked).toBeNull();
  });

  test('shares nothing for a source that was never offered', async () => {
    const { picker } = createPicker();
    const picked = picker.pick([SCREEN, WINDOW]);

    picker.answer(1, 'screen:9:0');

    expect(await picked).toBeNull();
  });

  test('ignores an answer to another request', async () => {
    const { picker } = createPicker();
    const picked = picker.pick([SCREEN, WINDOW]);

    picker.answer(7, 'screen:0:0');
    picker.answer(1, 'window:42:0');

    expect(await picked).toBe('window:42:0');
  });

  test('a newer request cancels the one still open', async () => {
    const { picker, sent } = createPicker();
    const first = picker.pick([SCREEN, WINDOW]);
    const second = picker.pick([SCREEN, WINDOW]);

    expect(await first).toBeNull();

    picker.answer(2, 'screen:0:0');

    expect(await second).toBe('screen:0:0');
    expect(sent.map(({ requestId }) => requestId)).toEqual([1, 2]);
  });

  test('cancelling, as when the shell reloads, shares nothing and closes the picker', async () => {
    const { picker, openStates } = createPicker();
    const picked = picker.pick([SCREEN, WINDOW]);

    picker.cancel();

    expect(await picked).toBeNull();
    expect(openStates).toEqual([true, false]);
  });

  test('aborting a native choice closes it and rejects a late answer', async () => {
    const { picker, openStates } = createPicker();
    const controller = new AbortController();
    const picked = picker.pick([SCREEN, WINDOW], controller.signal);

    controller.abort();
    picker.answer(1, WINDOW.id);

    expect(await picked).toBeNull();
    expect(openStates).toEqual([true, false]);
  });

  test('aborting an old native choice leaves the replacement picker open', async () => {
    const { picker } = createPicker();
    const controller = new AbortController();
    const first = picker.pick([SCREEN], controller.signal);
    const second = picker.pick([WINDOW]);

    controller.abort();
    picker.answer(2, WINDOW.id);

    expect(await first).toBeNull();
    expect(await second).toBe(WINDOW.id);
  });

  test('audio selection only accepts an offered source in the current request', async () => {
    const { picker, sent } = createPicker();
    const source = {
      id: 'audio:0',
      name: 'Game',
      kind: 'audio' as const,
      thumbnail: ''
    };
    const picked = picker.pickAudio([source]);
    expect(sent[0]).toEqual({ requestId: 1, sources: [source], audio: true });
    picker.answer(1, 'audio:system');
    expect(await picked).toBeNull();

    const next = picker.pickAudio([source]);
    picker.answer(1, 'audio:0');
    picker.answer(2, 'audio:0');
    expect(await next).toBe('audio:0');
  });
});

test('live refresh offers new windows under the same request and stops when picked', async () => {
  const { picker, sent } = createPicker(5);
  const added = createSource('window:99:0', 'League');
  let refreshes = 0;
  const picked = picker.pick([SCREEN], undefined, async () => {
    refreshes++;
    return [SCREEN, added];
  });
  for (let tries = 0; sent.length < 2 && tries < 100; tries++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  expect(sent.length).toBeGreaterThanOrEqual(2);
  expect(sent.at(-1)?.requestId).toBe(1);
  expect(sent.at(-1)?.sources.map(({ id }) => id)).toEqual([
    SCREEN.id,
    added.id
  ]);
  picker.answer(1, added.id);
  expect(await picked).toBe(added.id);
  const last = refreshes;
  await new Promise((resolve) => setTimeout(resolve, 30));
  expect(refreshes).toBe(last);
});

test('a late enumeration cannot replace a newer picker or re-open a cancelled one', async () => {
  const { picker, sent } = createPicker(5);
  let resolveRefresh!: (sources: DesktopCapturerSource[]) => void;
  let entered = false;
  const first = picker.pick([SCREEN], undefined, () => {
    entered = true;
    return new Promise((resolve) => {
      resolveRefresh = resolve;
    });
  });
  for (let tries = 0; !entered && tries < 100; tries++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  expect(entered).toBe(true);
  const second = picker.pick([WINDOW]);
  expect(await first).toBeNull();
  resolveRefresh([SCREEN, createSource('window:99:0', 'Late')]);
  await new Promise((resolve) => setTimeout(resolve, 15));
  expect(sent.map(({ requestId }) => requestId)).toEqual([1, 2]);
  picker.answer(2, WINDOW.id);
  expect(await second).toBe(WINDOW.id);
});

test('unchanged refreshes reuse JPEGs and avoid sending the same list', async () => {
  const { picker, sent } = createPicker(5);
  let encodes = 0;
  let refreshes = 0;
  const source = {
    ...WINDOW,
    thumbnail: {
      isEmpty: () => false,
      toJPEG: () => {
        encodes++;
        return JPEG;
      }
    }
  } as unknown as DesktopCapturerSource;
  const picked = picker.pick([source], undefined, async () => {
    refreshes++;
    return [{ ...source }];
  });
  for (let i = 0; refreshes < 3 && i < 100; i++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  expect(refreshes).toBeGreaterThanOrEqual(3);
  expect(encodes).toBe(1);
  expect(sent.length).toBe(1);
  picker.cancel();
  expect(await picked).toBeNull();
});
