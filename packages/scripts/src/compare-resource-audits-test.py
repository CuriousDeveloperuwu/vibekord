#!/usr/bin/env python3
"""Offline regression tests for the 0083 resource comparison."""

import copy
import importlib.util
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    'compare_resource_audits', Path(__file__).with_name('compare-resource-audits.py'))
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def report(cpu=10, rss=1000):
    group = {'rootAlive': True, 'cpuCorePercent': cpu, 'rssBytes': rss,
             'pssBytes': None, 'processCount': 3, 'cpuCorePercentSamples': 5,
             'rssBytesSamples': 5, 'pssBytesSamples': 0, 'processCountSamples': 5}
    phase = {'phase': 'idle:0', 'samples': 10, 'tailSamples': 5,
             'groups': {'client': group}, 'gpu': {}}
    active = copy.deepcopy(phase)
    active['phase'] = 'active:1'
    return {'version': 1, 'settledTailSamples': 5, 'phases': [phase, active]}


def metric(result, key):
    return result['phases'][0]['groups']['client'][key]


class ComparisonTests(unittest.TestCase):
    def test_signed_delta_and_percent(self):
        result = MODULE.compare_reports(report(), report(cpu=5, rss=1200))
        self.assertEqual(metric(result, 'cpuCorePercent')['delta'], -5)
        self.assertEqual(metric(result, 'cpuCorePercent')['percentChange'], -50)
        self.assertEqual(metric(result, 'rssBytes')['delta'], 200)
        self.assertEqual(metric(result, 'rssBytes')['percentChange'], 20)

    def test_zero_and_missing_values_not_confused(self):
        result = MODULE.compare_reports(report(cpu=0), report(cpu=10))
        self.assertEqual(metric(result, 'cpuCorePercent')['delta'], 10)
        self.assertIsNone(metric(result, 'cpuCorePercent')['percentChange'])
        self.assertEqual(metric(result, 'pssBytes')['status'], 'insufficient-evidence')
        self.assertIsNone(metric(result, 'pssBytes')['delta'])

    def test_missing_samples_and_exited_roots(self):
        candidate = report()
        candidate['phases'][0]['groups']['client']['cpuCorePercentSamples'] = 4
        result = MODULE.compare_reports(report(), candidate)
        self.assertIsNone(metric(result, 'cpuCorePercent')['delta'])
        self.assertEqual(metric(result, 'rssBytes')['delta'], 0)
        candidate['phases'][0]['groups']['client']['rootAlive'] = False
        result = MODULE.compare_reports(report(), candidate)
        self.assertIsNone(metric(result, 'rssBytes')['delta'])

    def test_short_tail_is_not_comparable(self):
        candidate = report()
        candidate['phases'][0].update(samples=2, tailSamples=2)
        result = MODULE.compare_reports(report(), candidate)
        self.assertIsNone(metric(result, 'rssBytes')['delta'])

    def test_missing_gpu_does_not_create_zero(self):
        baseline = report()
        baseline['phases'][0]['gpu']['device-a'] = {'busyPercent': 30,
                                                  'busyPercentSamples': 5}
        result = MODULE.compare_reports(baseline, report())
        gpu = result['phases'][0]['gpu']['device-a']['busyPercent']
        self.assertIsNone(gpu['delta'])

    def test_rejects_mismatched_phase_order_labels_and_tail(self):
        for mutate in (
            lambda r: r['phases'].reverse(),
            lambda r: r['phases'][1].update(phase='cooldown:1'),
            lambda r: r['phases'][1].update(phase='idle:0'),
            lambda r: r['phases'][0].update(groups={'server': {}}),
            lambda r: r.update(settledTailSamples=6),
        ):
            candidate = report()
            mutate(candidate)
            with self.assertRaises(ValueError):
                MODULE.compare_reports(report(), candidate)

    def test_rejects_invalid_report_and_nonfinite_metric(self):
        with self.assertRaises(ValueError):
            MODULE.compare_reports({}, report())
        candidate = report(cpu=float('nan'))
        result = MODULE.compare_reports(report(), candidate)
        self.assertIsNone(metric(result, 'cpuCorePercent')['delta'])


if __name__ == '__main__':
    unittest.main()
