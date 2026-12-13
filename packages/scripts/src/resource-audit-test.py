import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('resource_audit', Path(__file__).with_name('resource-audit.py'))
audit = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = audit
spec.loader.exec_module(audit)


def proc(pid, parent=0, start=1, ticks=0, rss=100):
    return audit.Process(pid, parent, start, ticks, rss)


class ResourceAuditTest(unittest.TestCase):
    def test_stat_comm_with_parenthesis(self):
        fields = ['S'] + ['0'] * 21
        fields[1], fields[11], fields[12], fields[19], fields[21] = '2', '15', '5', '70', '3'
        self.assertEqual(audit.parse_stat('10 (a) b) ' + ' '.join(fields), 4096),
                         proc(10, 2, 70, 20, 12288))
        fields[0] = 'Z'
        self.assertIsNone(audit.parse_stat('10 (z) ' + ' '.join(fields), 4096))

    def test_tree_cpu_and_reparented_child(self):
        processes = {10: proc(10), 11: proc(11, 10), 12: proc(12, 11)}
        sampler = audit.TreeSampler({'client': 10}, processes, lambda _: 40, 100)
        first = sampler.sample(processes, 1)['client']
        self.assertEqual(first['pssBytes'], 120)
        self.assertIsNone(first['cpuCorePercent'])
        second = sampler.sample({10: proc(10, ticks=100), 11: proc(11, 1, ticks=50),
                                 12: proc(12, 11, ticks=50)}, 2)['client']
        self.assertEqual(second['cpuCorePercent'], 200)
        self.assertEqual(second['cpuChurn'], 0)
        third = sampler.sample({11: proc(11, 1, ticks=60)}, 3)['client']
        self.assertFalse(third['rootAlive'])
        self.assertEqual(third['processCount'], 1)

    def test_pid_reuse_not_counted(self):
        processes = {10: proc(10), 11: proc(11, 10)}
        sampler = audit.TreeSampler({'client': 10}, processes, lambda _: None, 100)
        sampler.sample(processes, 1)
        result = sampler.sample({10: proc(10, start=2), 11: proc(11, 1, start=2)}, 2)['client']
        self.assertEqual(result['processCount'], 0)
        self.assertFalse(result['rootAlive'])
        self.assertIsNone(result['cpuCorePercent'])

    def test_missing_pss_is_not_zero(self):
        processes = {10: proc(10), 11: proc(11, 10)}
        sampler = audit.TreeSampler({'client': 10}, processes, lambda p: 40 if p.pid == 10 else None)
        result = sampler.sample(processes, 1)['client']
        self.assertIsNone(result['pssBytes'])
        self.assertEqual(result['pssCoverage'], 1)
        self.assertEqual(result['rssBytes'], 200)

    def test_overlap_rejected(self):
        processes = {10: proc(10), 11: proc(11, 10)}
        sampler = audit.TreeSampler({'client': 10, 'obs': 11}, processes)
        with self.assertRaisesRegex(ValueError, 'Overlapping'):
            sampler.sample(processes, 1)

    def test_gpu_unknown_and_zero(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            self.assertEqual(audit.gpu_samples(root), {})
            device = root / 'card0' / 'device'
            device.mkdir(parents=True)
            (device / 'gpu_busy_percent').write_text('0')
            self.assertEqual(audit.gpu_samples(root), {'drm:card0': {'busyPercent': 0, 'vramBytes': None}})

    def test_report_tail_delta_and_missing(self):
        def row(phase, rss, pss, churn=0):
            return {'phase': phase, 'groups': {'client': {'rootAlive': True,
                    'rssBytes': rss, 'pssBytes': pss, 'processCount': 1,
                    'cpuCorePercent': 20, 'cpuChurn': churn}}, 'gpu': {}}
        rows = [row('idle:0', 1000, 1000), row('idle:0', 100, 50), row('idle:0', 100, 50),
                row('active:1', 500, 300), row('cooldown:1', 150, 70, 1), row('cooldown:1', 150, None)]
        result = audit.summarize(rows, 2)['phases']
        self.assertEqual(result[0]['groups']['client']['peakRssBytes'], 1000)
        self.assertEqual(result[-1]['groupDeltaFromIdle']['client'],
                         {'rssBytes': 50, 'pssBytes': None, 'processCount': 0})
        self.assertEqual(result[-1]['groups']['client']['cpuCorePercentSamples'], 1)
        self.assertIsNone(audit.summarize(rows[:-1], 2)['phases'][-1]['groupDeltaFromIdle']['client']['rssBytes'])

    def test_phase_marker_validation(self):
        with tempfile.TemporaryDirectory() as folder:
            marker = Path(folder) / 'phase'
            marker.write_text('cooldown:4\n')
            self.assertEqual(audit.phase_name(marker), 'cooldown:4')
            marker.write_text('private name')
            with self.assertRaises(ValueError):
                audit.phase_name(marker)


if __name__ == '__main__':
    unittest.main()
