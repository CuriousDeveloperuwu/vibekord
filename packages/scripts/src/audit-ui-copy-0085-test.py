#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    'copy_audit', Path(__file__).with_name('audit-ui-copy-0085.py')
)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class CopyContractTests(unittest.TestCase):
    def test_interpolation_order_can_change(self):
        base = {'x': {'label': '{{from}} to {{to}}'}}
        other = {'x': {'label': '{{to}} / {{from}}'}}
        self.assertEqual(audit.compare_keys(base, other, ['x.label']), [])

    def test_missing_and_empty_text_are_reported(self):
        self.assertEqual(
            audit.compare_keys({'a': 'A', 'b': 'B'}, {'a': ' '}, ['a', 'b']),
            ['missing/empty: a', 'missing/empty: b'],
        )

    def test_missing_english_reference_is_reported(self):
        self.assertEqual(
            audit.compare_keys({}, {'a': 'A'}, ['a']),
            ['English reference missing: a'],
        )

    def test_lost_or_renamed_placeholder_is_reported(self):
        for other in ('expired', '{{wrong}}', '{{time}} {{time}}'):
            self.assertEqual(
                audit.compare_keys({'a': '{{time}}'}, {'a': other}, ['a']),
                ['interpolation mismatch: a'],
            )

    def test_duplicate_keys_are_rejected(self):
        with self.assertRaises(ValueError):
            audit.unique_object([('a', 'first'), ('a', 'second')])


if __name__ == '__main__':
    unittest.main()
