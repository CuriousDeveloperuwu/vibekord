import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  clearBrowserDiagnosticReport,
  getBrowserDiagnosticReport,
  recordBrowserDiagnostic
} from '../browser-diagnostics';

test('keeps a bounded sanitized diagnostic history and can clear it', () => {
  clearBrowserDiagnosticReport();
  for (let i = 0; i < 1100; i++) {
    recordBrowserDiagnostic('info', 'screen sender sample', {
      framesEncoded: i,
      deviceId: 'private-device'
    });
  }
  const report = getBrowserDiagnosticReport();
  assert.equal(report.events.length, 1000);
  assert.equal(report.events[0]?.data.framesEncoded, 100);
  assert.equal(report.events.at(-1)?.data.framesEncoded, 1099);
  assert.equal(JSON.stringify(report).includes('private-device'), false);
  clearBrowserDiagnosticReport();
  assert.deepEqual(getBrowserDiagnosticReport().events, []);
});
