import { describe, expect, test } from 'bun:test';
import {
  getAudioProcesses,
  getProcessAudioRule,
  getSystemAudioRules,
  sameAudioProcess
} from '../chromium-audio-processes';

const output = (pid: string, binary = 'wine64-preloader', name = '') => ({
  'application.process.id': pid,
  'application.process.binary': binary,
  'application.name': name,
  'media.class': 'Stream/Output/Audio'
});

describe('system audio', () => {
  test('covers every app when none of them reaches the speaker itself', () => {
    expect(getSystemAudioRules(true)).toMatchObject({
      include: [
        { 'media.class': 'Stream/Output/Audio', 'node.link-group': '' }
      ],
      only_speakers: false
    });
    expect(getSystemAudioRules(false)).toMatchObject({
      include: [],
      only_default_speakers: true
    });
  });
});

describe('Chromium application audio', () => {
  test('keeps different processes with the same executable separate', () => {
    const processes = getAudioProcesses(
      [output('10', undefined, 'Game A'), output('11', undefined, 'Game B')],
      []
    );
    expect(processes).toHaveLength(2);
    expect(sameAudioProcess(processes[0]!, processes[1]!)).toBe(false);
    expect(getProcessAudioRule(processes[0]!)).toEqual({
      'media.class': 'Stream/Output/Audio',
      'node.link-group': '',
      'application.process.binary': 'wine64-preloader',
      'application.process.id': '10'
    });
  });

  test('deduplicates multiple outputs belonging to one process', () => {
    expect(
      getAudioProcesses([output('10'), output('10', undefined, 'Game')], [])
    ).toEqual([{ pid: '10', binary: 'wine64-preloader', name: 'Game' }]);
  });

  test('excludes own output, microphone and missing process identity', () => {
    expect(
      getAudioProcesses(
        [
          output('10', 'vibekord'),
          output('11', 'electron'),
          { ...output('12'), 'media.class': 'Stream/Input/Audio' },
          output(''),
          output('13', '')
        ],
        [
          { 'application.process.binary': 'vibekord' },
          { 'application.process.id': '11' }
        ]
      )
    ).toEqual([]);
  });
});
