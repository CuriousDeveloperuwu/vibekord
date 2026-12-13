import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildMatrix, validateManifest, summarize, stages } from './matrix.mjs';
const example = () => JSON.parse(readFileSync(new URL('./manifest.example.json', import.meta.url), 'utf8'));
test('all 32 directed product/browser pairs on both servers are unique', () => {
  const cases = buildMatrix();
  assert.equal(cases.length, 32);
  assert.equal(new Set(cases.map(row => row.id)).size, 32);
  assert.equal(cases.filter(row => row.sender !== row.receiver).length, 16);
  assert.equal(cases.filter(row => row.sendBrowser !== row.receiveBrowser).length, 16);
});
test('example manifest is valid', () => assert.equal(validateManifest(example()).servers.sharkord.accounts.length, 2));
test('only disposable loopback environments with separate origins', () => {
  for (const address of ['https://example.com', 'http://user:pass@localhost:8801', 'http://localhost:8801/path', 'http://localhost:8801?token=x', 'file:///tmp/test', 'http://localhost:8801#x', 'http://127.0.0.1:8802']) {
    const input = example(); input.clients.sharkord.origins.sharkord = address;
    assert.throws(() => validateManifest(input));
  }
  const input = example(); input.disposable = false;
  assert.throws(() => validateManifest(input));
});
test('requires exact revision hashes and distinct accounts', () => {
  const input = example(); input.clients.sharkord.revision = 'development';
  assert.throws(() => validateManifest(input));
  const other = example(); other.servers.sharkord.accounts[1].id = 1;
  assert.throws(() => validateManifest(other));
});
test('no inline credentials or arbitrary extra properties', () => {
  const input = example(); input.servers.sharkord.accounts[0].password = 'secret';
  assert.throws(() => validateManifest(input));
  const other = example(); other.servers.sharkord.accounts[0].passwordEnv = 'PATH';
  assert.throws(() => validateManifest(other));
});
test('missing or incomplete cases cannot become a full matrix pass', () => {
  const all = buildMatrix().map(row => ({ id: row.id, status: 'pass', stages: [...stages] }));
  assert.equal(summarize(all).complete, true);
  assert.equal(summarize(all.slice(1)).missing, 1);
  assert.equal(summarize(all.slice(1)).complete, false);
  all[0].stages.pop();
  assert.equal(summarize(all).incomplete, 1);
  assert.equal(summarize(all).complete, false);
  all[0].status = 'fail'; assert.equal(summarize(all).failed, 1);
});
test('duplicate and invented case IDs rejected', () => {
  const row = { id: buildMatrix()[0].id, status: 'fail' };
  assert.throws(() => summarize([row, row]));
  assert.throws(() => summarize([{ id: 'unknown', status: 'pass' }]));
});
