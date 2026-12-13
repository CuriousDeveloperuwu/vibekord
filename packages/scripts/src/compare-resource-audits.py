#!/usr/bin/env python3
"""Compare settled, matching phases of two 0069 resource-audit reports."""

import argparse
import json
import math
import re
from pathlib import Path

GROUP_METRICS = ('cpuCorePercent', 'rssBytes', 'pssBytes', 'processCount')
GPU_METRICS = ('busyPercent', 'vramBytes')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def is_number(value):
    return (type(value) in (int, float) and math.isfinite(value)
            and value >= 0)


def read_phases(report):
    require(isinstance(report, dict) and report.get('version') == 1,
            'Expected version 1 resource-audit report')
    tail = report.get('settledTailSamples')
    require(type(tail) is int and tail >= 2, 'Invalid settled tail size')
    phases = report.get('phases')
    require(isinstance(phases, list) and phases, 'Missing phases')
    names = []
    for phase in phases:
        require(isinstance(phase, dict), 'Invalid phase')
        name = phase.get('phase')
        require(isinstance(name, str) and
                re.fullmatch(r'(idle|active|cooldown):\d{1,4}', name),
                'Invalid phase name')
        require(name not in names, 'Repeated phase: ' + name)
        names.append(name)
        count, settled = phase.get('samples'), phase.get('tailSamples')
        require(type(count) is int and count > 0 and type(settled) is int and
                settled == min(count, tail), 'Inconsistent sample counts: ' + name)
        for kind in ('groups', 'gpu'):
            entries = phase.get(kind)
            require(isinstance(entries, dict) and
                    all(isinstance(item, dict) for item in entries.values()),
                    'Invalid ' + kind + ': ' + name)
        require(bool(phase['groups']), 'No process groups: ' + name)
    require(names[0] == 'idle:0', 'Both runs must start with idle:0')
    return tail, phases, names


def compare_metric(before, after, key, tail, complete):
    a, b = before.get(key), after.get(key)
    valid = (complete and before.get(key + 'Samples') == tail and
             after.get(key + 'Samples') == tail and
             is_number(a) and is_number(b))
    if not valid:
        return {'before': None, 'after': None, 'delta': None,
                'percentChange': None, 'status': 'insufficient-evidence'}
    delta = b - a
    return {'before': a, 'after': b, 'delta': delta,
            'percentChange': 100 * delta / a if a != 0 else None,
            'status': 'compared'}


def compare_reports(before, after):
    tail, left, names = read_phases(before)
    other_tail, right, other_names = read_phases(after)
    require(tail == other_tail, 'Settled tail sizes differ')
    require(names == other_names, 'Phase order or labels differ')
    phases = []
    for a, b in zip(left, right):
        require(set(a['groups']) == set(b['groups']),
                'Process group labels differ: ' + a['phase'])
        complete = a['tailSamples'] == b['tailSamples'] == tail
        groups = {}
        for name in sorted(a['groups']):
            ag, bg = a['groups'][name], b['groups'][name]
            alive = ag.get('rootAlive') is True and bg.get('rootAlive') is True
            groups[name] = {key: compare_metric(ag, bg, key, tail, complete and alive)
                            for key in GROUP_METRICS}
        gpu = {}
        for name in sorted(set(a['gpu']) | set(b['gpu'])):
            ag, bg = a['gpu'].get(name, {}), b['gpu'].get(name, {})
            gpu[name] = {key: compare_metric(ag, bg, key, tail, complete)
                         for key in GPU_METRICS}
        phases.append({'phase': a['phase'], 'beforeSamples': a['samples'],
                       'afterSamples': b['samples'], 'groups': groups, 'gpu': gpu})
    return {
        'version': 1, 'settledTailSamples': tail, 'phases': phases,
        'note': ('Negative deltas mean lower measured values, not necessarily an improvement. '
                 'Compare only identical hardware, settings, workloads and sampling intervals. '
                 'GPU values are device-wide. Missing or incomplete windows are not zeros. '
                 'A cooldown delta alone neither proves nor disproves a leak.')
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before', type=Path, help='0069 baseline summary JSON')
    parser.add_argument('after', type=Path, help='0069 candidate summary JSON')
    args = parser.parse_args()
    try:
        before = json.loads(args.before.read_text(encoding='utf-8'))
        after = json.loads(args.after.read_text(encoding='utf-8'))
        print(json.dumps(compare_reports(before, after), indent=2, allow_nan=False))
    except (OSError, ValueError, OverflowError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
