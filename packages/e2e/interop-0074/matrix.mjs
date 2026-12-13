// Test-only manifest: no production credentials, hostnames or SDP in reports.
export const products = ['sharkord', 'vibekord'];
export const browsers = ['chromium', 'firefox'];
export const stages = ['login', 'voice', 'mono', 'display-denied', 'stereo', 'video', 'screen-stop', 'voice-after-stop'];
const exact = (object, keys) => object && typeof object === 'object' &&
  !Array.isArray(object) && Object.keys(object).length === keys.length &&
  keys.every(key => Object.hasOwn(object, key));
const revision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 120;
const envName = value => typeof value === 'string' && /^INTEROP_[A-Z0-9_]+$/.test(value);
const fail = label => { throw Error(`Invalid interop manifest: ${label}`); };
function origin(value) {
  let url;
  try { url = new URL(value); } catch { fail('origin'); }
  if (!['http:', 'https:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    fail('origin must be loopback HTTP(S) without path, credentials or query');
  return url.origin;
}
export function validateManifest(value) {
  if (!exact(value, ['version', 'disposable', 'servers', 'clients']) ||
      value.version !== 1 || value.disposable !== true ||
      !exact(value.servers, products) || !exact(value.clients, products)) fail('root');
  const clients = {}, servers = {}, origins = new Set();
  for (const product of products) {
    const client = value.clients[product];
    const server = value.servers[product];
    if (!exact(client, ['revision', 'origins']) || !revision(client.revision) ||
        !exact(client.origins, products)) fail('client revision/origins');
    clients[product] = { revision: client.revision, origins: {} };
    for (const target of products) {
      const address = origin(client.origins[target]);
      if (origins.has(address)) fail('four distinct origins required');
      origins.add(address);
      clients[product].origins[target] = address;
    }
    if (!exact(server, ['revision', 'channel', 'accounts']) || !revision(server.revision) ||
        !text(server.channel) || !Array.isArray(server.accounts) || server.accounts.length !== 2)
      fail('server');
    const accounts = server.accounts.map(account => {
      if (!exact(account, ['identity', 'passwordEnv', 'id']) || !text(account.identity) ||
          !envName(account.passwordEnv) || !Number.isSafeInteger(account.id) || account.id < 1)
        fail('account');
      return { ...account };
    });
    if (accounts[0].identity === accounts[1].identity || accounts[0].id === accounts[1].id)
      fail('distinct accounts required');
    servers[product] = { revision: server.revision, channel: server.channel, accounts };
  }
  return { clients, servers };
}
export function buildMatrix() {
  return products.flatMap(server => products.flatMap(sender => products.flatMap(receiver =>
    browsers.flatMap(sendBrowser => browsers.map(receiveBrowser => ({
      id: `${server}:${sender}:${sendBrowser}:${receiver}:${receiveBrowser}`,
      server, sender, receiver, sendBrowser, receiveBrowser
    }))))));
}
export function summarize(results) {
  const expected = new Set(buildMatrix().map(row => row.id));
  const seen = new Set();
  let passed = 0, failed = 0, incomplete = 0;
  for (const row of results) {
    if (!expected.has(row.id) || seen.has(row.id)) throw Error('Unknown or duplicate case');
    seen.add(row.id);
    if (row.status === 'pass' && Array.isArray(row.stages) &&
        row.stages.length === stages.length && stages.every((stage, i) => row.stages[i] === stage)) passed++;
    else if (row.status === 'fail') failed++;
    else incomplete++;
  }
  return { expected: expected.size, passed, failed, incomplete, missing: expected.size - seen.size,
    complete: passed === expected.size };
}
