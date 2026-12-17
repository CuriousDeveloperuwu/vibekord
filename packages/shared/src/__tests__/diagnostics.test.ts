import { test } from 'bun:test';
import assert from 'node:assert/strict';
import {
  createDiagnosticEvent,
  diagnosticLevelEnabled,
  diagnosticPrefix,
  diagnosticRef,
  parseBrowserDiagnostic,
  parseDiagnosticEvent,
  type TDiagnosticSource
} from '../diagnostics';

const mediaId = 'c65e391b-84e7-4a2d-991d-4c1c04b92013';
const secret = 'private@example.test/token';

test('keeps only safe scalars and replaces random media IDs with matching references', () => {
  const browser = createDiagnosticEvent(
    'browser',
    'info',
    'consumer: created',
    {
      producerId: mediaId,
      remoteId: 123,
      label: secret,
      error: secret,
      sdp: secret,
      address: '192.168.1.1',
      settings: { width: 1920, height: 1080, deviceId: secret },
      codec: 'video/H264',
      frameRate: 60,
      arbitrary: { username: secret },
      reason: secret,
      code: secret,
      bitrateKbps: NaN
    },
    1000
  )!;
  const server = createDiagnosticEvent(
    'server',
    'info',
    'producer created',
    {
      producerId: mediaId
    },
    1000
  )!;
  assert.deepEqual(browser.data, {
    width: 1920,
    height: 1080,
    frameRate: 60,
    codec: 'video/H264',
    producerRef: diagnosticRef(mediaId)
  });
  assert.equal(browser.data.producerRef, server.data.producerRef);
  assert.equal(JSON.stringify(browser).includes(mediaId), false);
  assert.equal(JSON.stringify(browser).includes(secret), false);
  assert.deepEqual(parseDiagnosticEvent(browser), browser);
  assert.equal(diagnosticRef('123'), undefined);
  assert.equal(diagnosticRef(mediaId.toUpperCase()), diagnosticRef(mediaId));
});

test('rejects unknown events, untrusted console payloads and invalid fields', () => {
  assert.equal(createDiagnosticEvent('obs', 'info', secret), undefined);
  assert.equal(
    createDiagnosticEvent(
      'constructor' as TDiagnosticSource,
      'info',
      'starting'
    ),
    undefined
  );
  assert.equal(parseDiagnosticEvent({ v: 1, source: '__proto__' }), undefined);
  assert.equal(parseBrowserDiagnostic(diagnosticPrefix + '{'), undefined);
  assert.equal(
    parseBrowserDiagnostic(diagnosticPrefix + 'x'.repeat(5000)),
    undefined
  );
  const event = createDiagnosticEvent('server', 'info', 'producer created')!;
  assert.equal(
    parseBrowserDiagnostic(diagnosticPrefix + JSON.stringify(event)),
    undefined
  );
  const raw = createDiagnosticEvent(
    'browser',
    'warn',
    'screen: switch failed'
  )!;
  const message =
    diagnosticPrefix +
    JSON.stringify({
      ...raw,
      data: {
        errorName: 'NotAllowedError',
        sourceKind: secret,
        producerRef: secret,
        code: '0x887a0005'
      },
      token: secret
    });
  assert.deepEqual(parseBrowserDiagnostic(message), {
    ...raw,
    data: { errorName: 'NotAllowedError', code: '0x887a0005' }
  });
  assert.equal(parseBrowserDiagnostic(JSON.stringify(raw)), undefined);
});

test('filters levels in severity order', () => {
  assert.equal(diagnosticLevelEnabled('debug', 'info'), false);
  assert.equal(diagnosticLevelEnabled('info', 'info'), true);
  assert.equal(diagnosticLevelEnabled('warn', 'error'), false);
  assert.equal(diagnosticLevelEnabled('error', 'warn'), true);
});
