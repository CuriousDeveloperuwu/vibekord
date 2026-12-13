import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandshakeFault, offerModes } from './signaling.mjs';
const offer = { product: 'vibekord', protocol: 1, capabilities: ['native-whip-v1', 'single-encoding-v1'] };
const request = JSON.stringify({ id: 7, method: 'query', params: { path: 'others.handshake' } });
const response = JSON.stringify({ id: 7, result: { type: 'data', data: { handshakeHash: 'fixture', hasPassword: false, serverVersion: 'fixture', vibekordOffer: offer } } });
for (const mode of offerModes) test(`only the optional offer changes: ${mode}`, () => {
  const fault = createHandshakeFault(mode);
  assert.equal(fault.outbound(request), request);
  const result = JSON.parse(fault.inbound(response));
  const data = result.result.data;
  assert.equal(data.handshakeHash, 'fixture');
  assert.equal(data.serverVersion, 'fixture');
  assert.equal(data.hasPassword, false);
  if (mode === 'absent') assert.equal(Object.hasOwn(data, 'vibekordOffer'), false);
  if (mode === 'malformed') assert.deepEqual(data.vibekordOffer.capabilities, [true]);
  if (mode === 'version-skewed') assert.equal(data.vibekordOffer.protocol, 999);
  if (mode === 'valid') assert.deepEqual(data.vibekordOffer, offer);
  assert.deepEqual(fault.evidence(), { mode, requests: 1, replies: 1, validOffers: 1, joinRequests: 0, joinOffers: 0, joinReplies: 0, joinConfirmations: 0 });
  assert.equal(fault.inbound(response), response, 'duplicate reply must not be rewritten');
});
test('unrelated RPC, unsolicited reply, keepalive and binary are untouched', () => {
  const fault = createHandshakeFault('absent');
  assert.equal(fault.inbound(response), response);
  for (const frame of ['PING', 'PONG', 'bad JSON', Buffer.from('binary'), '{"id":7,"method":"query","params":{"path":"others.joinServer"}}']) {
    assert.equal(fault.outbound(frame), frame);
    assert.equal(fault.inbound(frame), frame);
  }
  assert.equal(fault.evidence().requests, 0);
});
test('batched frames preserve other results and only rewrite matching IDs', () => {
  const fault = createHandshakeFault('absent');
  const unrelated = { id: 8, result: { data: { vibekordOffer: offer } } };
  fault.outbound(JSON.stringify([JSON.parse(request), { id: 8, method: 'query', params: { path: 'other' } }]));
  const result = JSON.parse(fault.inbound(JSON.stringify([unrelated, JSON.parse(response)])));
  assert.deepEqual(result[0], unrelated);
  assert.equal(Object.hasOwn(result[1].result.data, 'vibekordOffer'), false);
});
test('missing or errored server response is not a verified injected offer', () => {
  const fault = createHandshakeFault('absent');
  fault.outbound(request);
  const error = '{"id":7,"error":{"message":"fixture"}}';
  assert.equal(fault.inbound(error), error);
  assert.equal(fault.evidence().validOffers, 0);
  const next = createHandshakeFault('valid');
  assert.equal(next.inbound(response), response);
  assert.equal(next.evidence().replies, 0);
  assert.throws(() => createHandshakeFault('unknown'));
});

test('observes actual join request and confirmation without editing either', () => {
  const fault = createHandshakeFault('valid');
  const join = JSON.stringify({ id: 8, method: 'query', params: { path: 'others.joinServer', input: { vibekordOffer: offer } } });
  const reply = JSON.stringify({ id: 8, result: { data: { vibekord: offer } } });
  assert.equal(fault.outbound(join), join);
  assert.equal(fault.inbound(reply), reply);
  assert.equal(fault.evidence().joinRequests, 1);
  assert.equal(fault.evidence().joinOffers, 1);
  assert.equal(fault.evidence().joinReplies, 1);
  assert.equal(fault.evidence().joinConfirmations, 1);
});

test('route closes the old connection, preserves forwarding and uses the next offer mode', async () => {
  const { routeSignaling } = await import('./signaling.mjs');
  let handler;
  const page = { routeWebSocket: async (match, cb) => {
    assert.equal(match(new URL('ws://127.0.0.1:8804/')), true);
    assert.equal(match(new URL('ws://127.0.0.1:47821/')), false);
    assert.equal(match(new URL('ws://127.0.0.1:8804/other')), false);
    handler = cb;
  } };
  function socket() {
    const sent = [], closes = [];
    return { sent, closes, send: value => sent.push(value), close: async value => closes.push(value),
      onMessage(fn) { this.message = fn; }, onClose(fn) { this.closed = fn; } };
  }
  function connect() {
    const route = socket(), server = socket();
    route.connectToServer = () => server;
    handler(route);
    return { route, server };
  }
  const signaling = await routeSignaling(page, 'http://127.0.0.1:8804');
  const first = connect();
  first.route.message(request); first.server.message(response);
  assert.deepEqual(first.server.sent, [request]);
  assert.deepEqual(first.route.sent, [response]);
  const previous = await signaling.disconnect('absent');
  assert.equal(previous, 1);
  assert.deepEqual(first.route.closes, [{ code: 1012 }]);
  assert.deepEqual(first.server.closes, [{ code: 1012 }]);
  const second = connect();
  first.server.closed(1012, '');
  second.route.message(request); second.server.message(response);
  assert.equal(signaling.current().ordinal, 2);
  assert.equal(signaling.current().closed, false);
  assert.equal(signaling.current().mode, 'absent');
  assert.equal(Object.hasOwn(JSON.parse(second.route.sent[0]).result.data, 'vibekordOffer'), false);
});
