import { describe, expect, test } from 'bun:test';
import {
  findKdeWindowAppId,
  matchKdeAudioProcess,
  matchSteamAudioProcess
} from '../kde-portal-audio';

const client = {
  id: 8,
  type: 'PipeWire:Interface:Client',
  info: { props: { 'application.process.binary': 'kwin_wayland' } }
};
const node = (id: number, name: string, extra = {}) => ({
  id,
  type: 'PipeWire:Interface:Node',
  info: {
    props: {
      'media.class': 'Stream/Output/Video',
      'client.id': 8,
      'media.name': name,
      ...extra
    }
  }
});
const audio = (binary: string, pid: string, appId?: string) => ({
  'media.class': 'Stream/Output/Audio',
  'application.process.binary': binary,
  'application.process.id': pid,
  ...(appId ? { 'application.id': appId } : {})
});

describe('KWin selected PipeWire identity', () => {
  test('uses the exact selected node, not an unrelated stream', () => {
    expect(
      findKdeWindowAppId(
        [
          client,
          node(11, 'kwin-screencast-firefox'),
          node(12, 'kwin-screencast-steam_app_2694490')
        ],
        12
      )
    ).toBe('steam_app_2694490');
  });
  test('requires compositor owner and video output', () => {
    expect(
      findKdeWindowAppId([node(11, 'kwin-screencast-firefox')], 11)
    ).toBeUndefined();
    expect(
      findKdeWindowAppId(
        [
          client,
          node(11, 'kwin-screencast-firefox', {
            'media.class': 'Stream/Output/Audio'
          })
        ],
        11
      )
    ).toBeUndefined();
    expect(
      findKdeWindowAppId([client, node(11, 'kwin-screencast-')], 11)
    ).toBeUndefined();
    expect(
      findKdeWindowAppId([client, node(11, 'kwin-screencast-fire fox')], 11)
    ).toBeUndefined();
    expect(
      findKdeWindowAppId([client, node(11, 'kwin-screencast-firefox')], 12)
    ).toBeUndefined();
  });
  test('matches exact explicit application identity or binary, not a similar label', () => {
    const nodes = [
      audio('firefox', '42', 'org.mozilla.firefox'),
      audio('firefox-helper', '43'),
      audio('other', '44')
    ];
    expect(
      matchKdeAudioProcess('org.mozilla.firefox.desktop', nodes, []).map(
        (p) => p.pid
      )
    ).toEqual(['42']);
    expect(
      matchKdeAudioProcess('firefox', nodes, []).map((p) => p.pid)
    ).toEqual(['42']);
    expect(matchKdeAudioProcess('org.example.firefox', nodes, [])).toEqual([]);
    expect(
      matchKdeAudioProcess('firefox', nodes, [
        { 'application.process.id': '42' }
      ])
    ).toEqual([]);
  });
  test('does not silently select among same-name audio processes', () => {
    expect(
      matchKdeAudioProcess(
        'PathOfExileSteam.exe',
        [
          audio('pathofexilesteam.exe', '42'),
          audio('PathOfExileSteam.exe', '43')
        ],
        []
      )
    ).toHaveLength(2);
  });
  test('Steam desktop identity maps only to exact SteamAppId', async () => {
    const processes = [
      { binary: 'PathOfExileSteam.exe', pid: '42', name: 'Path of Exile' },
      { binary: 'firefox', pid: '43', name: 'Firefox' }
    ];
    const read = async (pid: string) => (pid === '42' ? '2694490' : undefined);
    expect(
      await matchSteamAudioProcess(
        'steam_app_2694490',
        processes,
        new AbortController().signal,
        read
      )
    ).toEqual([processes[0]]);
    expect(
      await matchSteamAudioProcess(
        'steam_app_269449',
        processes,
        new AbortController().signal,
        read
      )
    ).toEqual([]);
    expect(
      await matchSteamAudioProcess(
        'steam_app_2694490',
        processes,
        AbortSignal.abort(),
        read
      )
    ).toEqual([]);
  });
});
