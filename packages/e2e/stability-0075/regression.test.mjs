// Exercise the actual source modules in a fresh module scope, with only the
// React subscription hook and desktop notification boundary stubbed. No global
// Bun module mocks leaking into the ordinary workspace suite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { compileFunction } from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = new URL('../../../', import.meta.url);
function load(path, imports = {}) {
  const source = readFileSync(new URL(path, root), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  compileFunction(outputText, ['exports', 'module', 'require'], { filename: path })(module.exports, module, name => {
    if (!Object.hasOwn(imports, name)) throw Error(`Unexpected dependency: ${name}`);
    return imports[name];
  });
  return module.exports;
}
const protocol = load('packages/shared/src/vibekord-protocol.ts');
const requestGeneration = load('apps/client/src/lib/request-generation.ts');
const { createVibekordOffer, isVibekordEncodingCountAllowed, negotiateVibekord } = protocol;
const offer = createVibekordOffer();
const client = () => {
  const notifications = [];
  const api = load('apps/client/src/lib/vibekord-connection.ts', {
    './request-generation': requestGeneration,
    '@sharkord/shared': protocol,
    '@/helpers/desktop-api': { getDesktopApi: () => ({ setVibekordHandshake: value => notifications.push(value) }) },
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot() }
  });
  const begin = (hash, value = offer) => {
    const generation = api.resetVibekordConnection();
    api.rememberVibekordOffer(generation, hash, value);
    return api.getVibekordJoinAttempt(hash);
  };
  return { api, begin, notifications };
};
const server = () => load('apps/server/src/helpers/vibekord-negotiation.ts');
const lifecycle = load('apps/client/src/components/voice-provider/quick-stream-lifecycle.ts');

test('new handshake clears confirmed capabilities immediately', () => {
  const { api, begin, notifications } = client();
  api.finishVibekordJoin(begin('first'), offer);
  assert.equal(api.supportsVibekord('native-whip-v1'), true);
  const second = begin('second');
  assert.equal(api.useVibekordConnection(), null);
  assert.equal(api.supportsVibekord('native-whip-v1'), false);
  assert.equal(api.getVibekordJoinAttempt('first'), null);
  api.finishVibekordJoin(second, offer);
  assert.deepEqual(notifications, [false, true, false, true]);
});
test('late offer, old join result and duplicated acknowledgement cannot resurrect state', () => {
  const { api, begin, notifications } = client();
  const old = begin('same-hash');
  const current = begin('same-hash');
  api.rememberVibekordOffer(old.generation, 'same-hash', offer);
  assert.equal(api.getVibekordJoinAttempt('same-hash'), current);
  api.finishVibekordJoin(old, offer);
  assert.equal(api.useVibekordConnection(), null);
  api.finishVibekordJoin(current, offer);
  api.resetVibekordConnection();
  api.finishVibekordJoin(current, offer);
  assert.equal(api.useVibekordConnection(), null);
  assert.deepEqual(notifications, [false, false, true, false]);
});
test('missing, malformed and version-skewed offers cannot enable capabilities even with a valid acknowledgement', () => {
  const { api, begin, notifications } = client();
  const invalid = [null, {}, { ...offer, protocol: 999 }, { ...offer, capabilities: [true] }];
  for (const [i, value] of invalid.entries()) {
    api.finishVibekordJoin(begin(`invalid-${i}`, value), offer);
    assert.equal(api.useVibekordConnection(), null);
    assert.equal(api.supportsVibekord('single-encoding-v1'), false);
    assert.equal(isVibekordEncodingCountAllowed(api.useVibekordConnection(), 'video', 3), true);
  }
  const generation = api.resetVibekordConnection();
  api.rememberVibekordOffer(generation, 'absent', undefined);
  api.finishVibekordJoin(api.getVibekordJoinAttempt('absent'), offer);
  assert.equal(api.useVibekordConnection(), null);
  assert.ok(notifications.every(value => !value));
});
test('missing, malformed, version-skewed and overbroad acknowledgements fail closed', () => {
  const { api, begin } = client();
  for (const [i, reply] of [undefined, null, {}, { ...offer, protocol: 0 }, { ...offer, capabilities: [1] }].entries()) {
    api.finishVibekordJoin(begin(`reply-${i}`), reply);
    assert.equal(api.useVibekordConnection(), null);
  }
  const partial = { ...offer, capabilities: ['native-whip-v1'] };
  api.finishVibekordJoin(begin('partial', partial), offer);
  assert.equal(api.useVibekordConnection(), null);
  api.finishVibekordJoin(begin('partial', partial), partial);
  assert.equal(api.supportsVibekord('native-whip-v1'), true);
  assert.equal(api.supportsVibekord('single-encoding-v1'), false);
});
test('mixed socket sessions keep upstream simulcast independent of negotiated single encoding', () => {
  const { getConnectionNegotiation: get, setConnectionNegotiation: set } = server();
  const upstream = {}, fork = {};
  set(fork, offer);
  assert.equal(get(upstream), undefined);
  assert.equal(isVibekordEncodingCountAllowed(get(upstream), 'video', 3), true);
  assert.equal(isVibekordEncodingCountAllowed(get(fork), 'video', 3), false);
  set(fork, null);
  assert.equal(get(fork), undefined);
  assert.equal(isVibekordEncodingCountAllowed(get(fork), 'video', 3), true);
  assert.equal(isVibekordEncodingCountAllowed(get(upstream), 'audio', 2), false);
});
test('1000 alternating reconnects cannot transfer old offers or socket capabilities', () => {
  const { api, begin } = client();
  const { getConnectionNegotiation: get, setConnectionNegotiation: set } = server();
  let old = null;
  for (let i = 0; i < 1000; i++) {
    const socket = {};
    assert.equal(get(socket), undefined);
    const remote = i % 4 === 0 ? offer : i % 4 === 1 ? null : i % 4 === 2 ? { ...offer, protocol: 2 } : { ...offer, capabilities: [false] };
    const attempt = begin('reused-hash', remote);
    api.finishVibekordJoin(old, offer);
    assert.equal(api.useVibekordConnection(), null);
    const negotiated = negotiateVibekord(remote);
    set(socket, negotiated);
    api.finishVibekordJoin(attempt, negotiated);
    assert.equal(api.supportsVibekord('native-whip-v1'), i % 4 === 0);
    assert.equal(Boolean(get(socket)), i % 4 === 0);
    set(socket, null);
    assert.equal(get(socket), undefined);
    old = attempt;
  }
});
test('same channel after reconnect has a new transport and cannot revive old Quick Stream guard', () => {
  let channel = 5, transport = {};
  const oldTransport = transport;
  const guard = lifecycle.createQuickSessionGuard(() => channel, () => transport);
  assert.equal(guard.isCurrent(), true);
  transport = {};
  assert.equal(guard.isCurrent(), false);
  transport = oldTransport;
  assert.equal(guard.isCurrent(), false);
  channel = undefined;
  assert.equal(lifecycle.createQuickSessionGuard(() => channel, () => transport).isCurrent(), false);
});
test('late native stop completion cannot clear replacement owner; rejected stop retains old lease', async () => {
  const first = { captureId: 'old' }, replacement = { captureId: 'new' };
  let owner = first, finish;
  const pending = lifecycle.stopOwnedQuickNativeCapture(first, () => owner, () => { owner = undefined; }, id => {
    assert.equal(id, 'old');
    return new Promise(resolve => { finish = resolve; });
  });
  owner = replacement;
  finish(true);
  assert.equal(await pending, true);
  assert.equal(owner, replacement);
  await assert.rejects(lifecycle.stopOwnedQuickNativeCapture(replacement, () => owner, () => { owner = undefined; }, async () => { throw Error('fixture'); }));
  assert.equal(owner, replacement);
});
