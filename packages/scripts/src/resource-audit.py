#!/usr/bin/env python3
"""Opt-in Linux process-tree resource sampler; no command lines or media data."""
import argparse
import json
import math
import os
import re
import statistics
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Process:
    pid: int
    parent: int
    start: int
    ticks: int
    rss: int

    @property
    def identity(self):
        return self.pid, self.start


def parse_stat(line, page_size):
    # comm can contain spaces and closing parentheses; fields after it are fixed.
    left, right = line.rsplit(')', 1)
    fields = right.split()
    if fields[0] in ('Z', 'X'):
        return None
    return Process(int(left.split(' ', 1)[0]), int(fields[1]), int(fields[19]),
                   int(fields[11]) + int(fields[12]), max(0, int(fields[21])) * page_size)


def read_processes(proc=Path('/proc')):
    result = {}
    for directory in proc.iterdir():
        if not directory.name.isdecimal():
            continue
        try:
            entry = parse_stat((directory / 'stat').read_text(), os.sysconf('SC_PAGE_SIZE'))
            if entry is not None:
                result[entry.pid] = entry
        except (OSError, ValueError, IndexError):
            # Process disappeared, is restricted, or has an invalid stat record.
            continue
    return result


def read_pss(entry, proc=Path('/proc')):
    try:
        directory = proc / str(entry.pid)
        for line in (directory / 'smaps_rollup').read_text().splitlines():
            if line.startswith('Pss:'):
                # Check that the PID was not reused during the read.
                current = parse_stat((directory / 'stat').read_text(), os.sysconf('SC_PAGE_SIZE'))
                if current is not None and current.identity == entry.identity:
                    return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        pass
    return None


class TreeSampler:
    def __init__(self, roots, processes, pss_reader=read_pss, ticks_per_second=None):
        if not roots or any(pid not in processes for pid in roots.values()):
            raise ValueError('Each root PID must be visible and alive at startup')
        self.roots = {name: processes[pid].identity for name, pid in roots.items()}
        self.known = {name: {identity} for name, identity in self.roots.items()}
        self.previous = {}
        self.at = None
        self.pss_reader = pss_reader
        self.hz = ticks_per_second or os.sysconf('SC_CLK_TCK')

    def sample(self, processes, now):
        if self.at is not None and now <= self.at:
            raise ValueError('Sample time must increase')
        children = {}
        for entry in processes.values():
            children.setdefault(entry.parent, []).append(entry)
        selected = {}
        owners = {}
        for name, identities in self.known.items():
            # Keep observed children even if they were reparented to init.
            queue = [entry for entry in processes.values() if entry.identity in identities]
            current = {}
            while queue:
                entry = queue.pop()
                if entry.identity in current:
                    continue
                if entry.identity in owners:
                    raise ValueError(f'Overlapping process trees: {owners[entry.identity]} and {name}')
                owners[entry.identity] = name
                current[entry.identity] = entry
                queue.extend(children.get(entry.pid, []))
            selected[name] = current
        elapsed = None if self.at is None else now - self.at
        result = {}
        for name, current in selected.items():
            previous = self.previous.get(name, {})
            common = current.keys() & previous.keys()
            deltas = [current[key].ticks - previous[key].ticks for key in common]
            # New/exited processes have unobservable CPU time between samples.
            cpu = (100 * sum(deltas) / self.hz / elapsed
                   if elapsed and common and all(delta >= 0 for delta in deltas) else None)
            pss = [self.pss_reader(entry) for entry in current.values()]
            result[name] = {
                'rootAlive': self.roots[name] in current,
                'processCount': len(current),
                'rssBytes': sum(entry.rss for entry in current.values()),
                'pssBytes': sum(pss) if all(value is not None for value in pss) else None,
                'pssCoverage': sum(value is not None for value in pss),
                'cpuCorePercent': cpu,
                'cpuChurn': len(current.keys() ^ previous.keys()),
            }
            # Drop exited identities to bound memory and reject PID reuse.
            self.known[name] = set(current)
        self.previous = selected
        self.at = now
        return result


def read_number(path):
    try:
        value = float(path.read_text().strip())
        return value if math.isfinite(value) and value >= 0 else None
    except (OSError, ValueError):
        return None


def gpu_samples(drm=Path('/sys/class/drm'), nvidia=False):
    result = {}
    for card in sorted(drm.glob('card[0-9]*')):
        if not re.fullmatch(r'card\d+', card.name):
            continue
        device = card / 'device'
        # AMD amdgpu device-wide counters; unsupported drivers remain unknown.
        busy = read_number(device / 'gpu_busy_percent')
        used = read_number(device / 'mem_info_vram_used')
        if busy is not None or used is not None:
            result[f'drm:{card.name}'] = {'busyPercent': busy if busy is not None and busy <= 100 else None,
                                          'vramBytes': used}
    if nvidia:
        try:
            output = subprocess.run(['nvidia-smi', '--query-gpu=index,utilization.gpu,memory.used',
                                     '--format=csv,noheader,nounits'], capture_output=True,
                                    text=True, timeout=2, check=True).stdout
            for row in output.splitlines():
                index, busy, memory = (part.strip() for part in row.split(','))
                if not index.isdecimal():
                    continue
                def number(value):
                    try:
                        parsed = float(value)
                        return parsed if math.isfinite(parsed) and parsed >= 0 else None
                    except ValueError:
                        return None
                busy, memory = number(busy), number(memory)
                result[f'nvidia:{index}'] = {'busyPercent': busy if busy is not None and busy <= 100 else None,
                                             'vramBytes': memory * 1024**2 if memory is not None else None}
        except (OSError, subprocess.SubprocessError, ValueError):
            pass
    return result


def phase_name(path):
    value = path.read_text().strip()
    if not re.fullmatch(r'(idle|active|cooldown):\d{1,4}', value):
        raise ValueError('Phase marker must be idle:N, active:N or cooldown:N')
    return value


def med(values):
    known = [value for value in values if value is not None]
    return statistics.median(known) if known else None


def summarize(rows, tail=5):
    """Use contiguous phases; compare settled cooldowns against the initial idle."""
    if tail < 2 or not rows:
        raise ValueError('Need samples and a tail of at least two')
    phases = []
    for row in rows:
        if not phases or phases[-1][0] != row['phase']:
            phases.append((row['phase'], []))
        phases[-1][1].append(row)
    output = []
    for name, phase in phases:
        window = phase[-tail:]
        groups = {}
        for group in phase[0]['groups']:
            samples = [row['groups'][group] for row in window]
            values = {}
            for key in ('rssBytes', 'pssBytes', 'processCount', 'cpuCorePercent'):
                valid = [item[key] for item in samples
                         if key != 'cpuCorePercent' or item['cpuChurn'] == 0]
                values[key] = med(valid)
                values[key + 'Samples'] = sum(value is not None for value in valid)
            values['rootAlive'] = all(item['rootAlive'] for item in samples)
            values['peakRssBytes'] = max(row['groups'][group]['rssBytes'] for row in phase)
            groups[group] = values
        cards = {}
        for card in sorted({card for row in phase for card in row['gpu']}):
            cards[card] = {}
            for key in ('busyPercent', 'vramBytes'):
                values = [row['gpu'].get(card, {}).get(key) for row in window]
                cards[card][key] = med(values)
                cards[card][key + 'Samples'] = sum(value is not None for value in values)
        output.append({'phase': name, 'samples': len(phase), 'tailSamples': len(window),
                       'groups': groups, 'gpu': cards})
    baseline = output[0] if output[0]['phase'] == 'idle:0' else None
    for phase in output:
        if not baseline or not phase['phase'].startswith('cooldown:'):
            continue
        def differences(current, initial, keys):
            return {key: (current[key] - initial[key]
                          if phase['tailSamples'] == tail and baseline['tailSamples'] == tail
                          and current[key + 'Samples'] == tail and initial[key + 'Samples'] == tail
                          else None) for key in keys}
        phase['groupDeltaFromIdle'] = {
            name: differences(values, baseline['groups'][name], ('rssBytes', 'pssBytes', 'processCount'))
            if values['rootAlive'] and baseline['groups'][name]['rootAlive'] else None
            for name, values in phase['groups'].items()}
        phase['gpuDeltaFromIdle'] = {name: differences(values, baseline['gpu'][name], ('vramBytes',))
                                     for name, values in phase['gpu'].items() if name in baseline['gpu']}
    return {'version': 1, 'settledTailSamples': tail, 'phases': output,
            'note': 'Retained resources are a leak investigation hint, not proof; GPU is device-wide.'}


def sample(args):
    roots = {}
    for spec in args.root:
        name, pid = spec.split('=', 1)
        if not re.fullmatch(r'[a-z][a-z0-9_-]{0,31}', name) or name in roots or int(pid) <= 0:
            raise ValueError('Use unique labels and positive root PIDs')
        roots[name] = int(pid)
    processes = read_processes()
    sampler = TreeSampler(roots, processes, pss_reader=read_pss if args.pss else lambda _: None)
    start = time.monotonic()
    # Exclusive creation prevents accidental destruction of earlier measurements.
    with args.out.open('x') as out:
        try:
            while time.monotonic() - start < args.seconds:
                phase = phase_name(args.phase_file)
                at = time.monotonic()
                groups = sampler.sample(read_processes(), at)
                row = {'version': 1, 'elapsedSeconds': at - start, 'phase': phase,
                       'groups': groups, 'gpu': gpu_samples(nvidia=args.nvidia)}
                out.write(json.dumps(row, allow_nan=False) + '\n')
                out.flush()
                time.sleep(max(0, args.interval - (time.monotonic() - at)))
        except KeyboardInterrupt:
            pass


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    collect = commands.add_parser('sample')
    collect.add_argument('--root', action='append', required=True, metavar='LABEL=PID')
    collect.add_argument('--phase-file', type=Path, required=True)
    collect.add_argument('--out', type=Path, required=True)
    collect.add_argument('--seconds', type=int, default=600)
    collect.add_argument('--interval', type=float, default=2)
    collect.add_argument('--pss', action='store_true')
    collect.add_argument('--nvidia', action='store_true')
    report = commands.add_parser('report')
    report.add_argument('input', type=Path)
    report.add_argument('--tail', type=int, default=5)
    args = parser.parse_args()
    try:
        if args.command == 'sample':
            if not 1 <= args.seconds <= 86400 or not 1 <= args.interval <= 60:
                raise ValueError('Seconds must be 1..86400 and interval 1..60 seconds')
            sample(args)
        else:
            with args.input.open() as source:
                rows = [json.loads(line) for line in source if line.strip()]
            print(json.dumps(summarize(rows, args.tail), indent=2, allow_nan=False))
    except (ValueError, OSError, KeyError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
