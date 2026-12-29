import type { TActivePluginPage } from '@/features/server/types';
import { describe, expect, test } from 'bun:test';
import {
  getMountedPages,
  getPageKey,
  MAX_HIDDEN_PAGES,
  type TMountedPage
} from '../mounted-pages';

const page = (pageId: string, keepAlive = true) => ({
  pluginId: 'a',
  pageId,
  label: pageId,
  keepAlive
});

// walks through a navigation the way the component does
const walk = (
  available: ReturnType<typeof page>[],
  steps: (TActivePluginPage | undefined)[]
) => {
  let mounted: TMountedPage[] = [];
  let previousKey: string | undefined;

  for (const active of steps) {
    mounted = getMountedPages(mounted, available, active, previousKey);
    previousKey = active && getPageKey(active);
  }

  return mounted.map(({ pageId }) => pageId);
};

const open = (pageId: string, params?: Record<string, string>) => ({
  pluginId: 'a',
  pageId,
  params
});

describe('getMountedPages', () => {
  test('should keep a page only when it asks for it', () => {
    const available = [page('game'), page('stats', false)];

    expect(walk(available, [open('game'), undefined])).toEqual(['game']);
    expect(walk(available, [open('stats'), undefined])).toEqual([]);
    expect(walk(available, [open('stats'), open('game')])).toEqual(['game']);
  });

  test('should not reorder pages when one is opened again', () => {
    const available = [page('one'), page('two')];

    expect(walk(available, [open('one'), open('two'), open('one')])).toEqual([
      'one',
      'two'
    ]);
  });

  test('should drop the hidden page left longest ago', () => {
    const ids = Array.from({ length: MAX_HIDDEN_PAGES + 2 }, (_, i) => `p${i}`);
    const available = ids.map((id) => page(id));
    const [first, second, ...rest] = ids;
    const steps = [first!, second!, first!, ...rest].map((id) => open(id));

    expect(walk(available, steps)).toEqual([first!, ...rest]);
  });

  test('should drop a page the user can no longer open', () => {
    const mounted = getMountedPages(
      [],
      [page('game')],
      open('game'),
      undefined
    );

    expect(getMountedPages(mounted, [], open('game'), 'a:game')).toEqual([]);
  });

  test('should hold on to the params of a hidden page', () => {
    const available = [page('one'), page('two')];
    const first = getMountedPages(
      [],
      available,
      open('one', { id: '1' }),
      undefined
    );
    const second = getMountedPages(
      first,
      available,
      open('two', { id: '2' }),
      'a:one'
    );

    expect(second.map(({ params }) => params)).toEqual([
      { id: '1' },
      { id: '2' }
    ]);
    expect(getMountedPages(second, available, undefined, 'a:two')).toBe(second);
  });

  test('should keep a page that is live in its own window', () => {
    const available = [page('game', false), page('stats', false)];
    const live = [open('game')];
    const first = getMountedPages([], available, open('game'), undefined);
    const second = getMountedPages(
      first,
      available,
      open('stats'),
      'a:game',
      live
    );

    expect(second.map(({ pageId }) => pageId)).toEqual(['game', 'stats']);
    expect(
      getMountedPages(second, available, open('stats'), 'a:stats', live)
    ).toBe(second);

    const closed = getMountedPages(second, available, open('stats'), 'a:stats');

    expect(closed.map(({ pageId }) => pageId)).toEqual(['stats']);
  });

  test('should bring a live page back after its plugin was gone', () => {
    const live = [open('game')];
    const available = [page('game', false)];
    const gone = getMountedPages([], [], undefined, undefined, live);
    const back = getMountedPages(gone, available, undefined, undefined, live);

    expect(gone).toEqual([]);
    expect(back.map(({ pageId }) => pageId)).toEqual(['game']);
  });
});
