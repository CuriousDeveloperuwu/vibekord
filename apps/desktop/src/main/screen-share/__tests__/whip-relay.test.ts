import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createWhipRelay, getResource, getWhipEndpoint } from '../whip-relay';

const bearer = 'a'.repeat(64);
const resource = '/whip/native/01234567-89ab-cdef-0123-456789abcdef';
const listen = async (handler: RequestListener) => {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    close: () => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
};
const post = (
  relay: Awaited<ReturnType<typeof createWhipRelay>>,
  token = relay.token,
  body = 'v=0\r\n'
) =>
  fetch(`http://127.0.0.1:${relay.port}/whip/native`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/sdp'
    },
    body,
    redirect: 'manual'
  });

test('only HTTPS and literal loopback HTTP; resource stays on the exact origin', () => {
  assert.equal(
    getWhipEndpoint('https://example.test/other').href,
    'https://example.test/whip/native'
  );
  assert.equal(
    getWhipEndpoint('http://localhost:4991').href,
    'http://127.0.0.1:4991/whip/native'
  );
  for (const url of [
    'http://example.test',
    'file:///tmp/x',
    'https://user:pass@example.test'
  ]) {
    assert.throws(() => getWhipEndpoint(url));
  }
  const endpoint = getWhipEndpoint('https://example.test');
  assert.equal(
    getResource(endpoint, resource).href,
    `https://example.test${resource}`
  );
  for (const location of [
    `https://evil.test${resource}`,
    `http://example.test${resource}`,
    `https://example.test:444${resource}`,
    `${resource}?token=x`,
    `${resource}#x`,
    '/other'
  ]) {
    assert.throws(() => getResource(endpoint, location));
  }
});

test('relay substitutes a private token, rewrites Location, and deletes on exit', async () => {
  const methods: string[] = [];
  const diagnostics: [string, number, string | undefined][] = [];
  const authorizations: (string | undefined)[] = [];
  const upstream = await listen((req, res) => {
    methods.push(req.method ?? '');
    authorizations.push(req.headers.authorization);
    req.resume();
    req.once('end', () => {
      if (req.method === 'POST')
        res
          .writeHead(201, {
            'Content-Type': 'application/sdp',
            Location: resource
          })
          .end('v=0\r\n');
      else res.writeHead(204).end();
    });
  });
  const relay = await createWhipRelay(
    upstream.origin,
    bearer,
    (method, status, _elapsedMs, whipId) => {
      diagnostics.push([method, status, whipId]);
    }
  );
  try {
    assert.notEqual(relay.token, bearer);
    assert.equal((await post(relay, bearer)).status, 403);
    assert.equal(methods.length, 0);
    const reply = await post(relay);
    assert.equal(reply.status, 201);
    assert.equal(
      reply.headers.get('location'),
      `http://127.0.0.1:${relay.port}${resource}`
    );
    assert.equal(await reply.text(), 'v=0\r\n');
    assert.equal((await post(relay)).status, 404);
    await relay.close();
    assert.deepEqual(methods, ['POST', 'DELETE']);
    assert.deepEqual(diagnostics, [
      ['POST', 201, resource.split('/').at(-1)],
      ['DELETE', 204, resource.split('/').at(-1)]
    ]);
    assert.deepEqual(authorizations, [`Bearer ${bearer}`, `Bearer ${bearer}`]);
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('rejects redirects and cross-origin Location without sending the bearer there', async () => {
  let unexpectedRequests = 0;
  const target = await listen((_req, res) => {
    unexpectedRequests++;
    res.writeHead(200).end();
  });
  try {
    for (const status of [307, 201]) {
      const upstream = await listen((req, res) => {
        req.resume();
        res
          .writeHead(status, {
            'Content-Type': 'application/sdp',
            Location: `${target.origin}${resource}`
          })
          .end('v=0\r\n');
      });
      const relay = await createWhipRelay(upstream.origin, bearer);
      try {
        const reply = await post(relay);
        assert.equal(reply.status, 502);
        assert.equal(reply.headers.get('location'), null);
      } finally {
        await relay.close();
        await upstream.close();
      }
    }
    assert.equal(unexpectedRequests, 0);
  } finally {
    await target.close();
  }
});

test('explicit DELETE works with the OBS 200 response contract', async () => {
  let deletes = 0;
  const upstream = await listen((req, res) => {
    req.resume();
    if (req.method === 'POST')
      res
        .writeHead(201, {
          'Content-Type': 'application/sdp',
          Location: resource
        })
        .end('v=0\r\n');
    else {
      deletes++;
      res.writeHead(204).end();
    }
  });
  const relay = await createWhipRelay(upstream.origin, bearer);
  try {
    const reply = await post(relay);
    await reply.text();
    const result = await fetch(reply.headers.get('location')!, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${relay.token}` }
    });
    assert.equal(result.status, 200);
    await relay.close();
    assert.equal(deletes, 1);
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('rejects oversized offers before reaching the server', async () => {
  let requests = 0;
  const upstream = await listen((_req, res) => {
    requests++;
    res.writeHead(500).end();
  });
  const relay = await createWhipRelay(upstream.origin, bearer);
  try {
    // The local HTTP connection may be closed while rejecting the body.
    const response = await post(relay, relay.token, 'x'.repeat(32769)).catch(
      () => undefined
    );
    if (response) assert.equal(response.status, 502);
    assert.equal(requests, 0);
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('removes a known upstream resource when its SDP answer is invalid', async () => {
  let deletes = 0;
  const upstream = await listen((req, res) => {
    req.resume();
    if (req.method === 'POST')
      res
        .writeHead(201, { 'Content-Type': 'text/plain', Location: resource })
        .end('invalid');
    else {
      deletes++;
      res.writeHead(204).end();
    }
  });
  const relay = await createWhipRelay(upstream.origin, bearer);
  try {
    assert.equal((await post(relay)).status, 502);
    assert.equal(deletes, 1);
    await relay.close();
    assert.equal(deletes, 1);
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('removes a known resource even when the answer connection is truncated', async () => {
  let deletes = 0;
  const upstream = await listen((req, res) => {
    req.resume();
    if (req.method === 'POST') {
      res.writeHead(201, {
        'Content-Type': 'application/sdp',
        Location: resource,
        'Content-Length': 1024
      });
      res.write('v=0\r\n');
      setTimeout(() => res.destroy(), 100);
    } else {
      deletes++;
      res.writeHead(204).end();
    }
  });
  const relay = await createWhipRelay(upstream.origin, bearer);
  try {
    assert.equal((await post(relay)).status, 502);
    assert.equal(deletes, 1);
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('sends bounded source geometry on the validated WHIP resource without restarting media', async () => {
  const geometries: string[] = [];
  const authorizations: (string | undefined)[] = [];
  let offers = 0;
  const upstream = await listen((req, res) => {
    req.resume();
    req.once('end', () => {
      if (req.url === '/whip/native' && req.method === 'POST') {
        offers++;
        res
          .writeHead(201, {
            'Content-Type': 'application/sdp',
            Location: resource
          })
          .end('v=0\r\n');
      } else if (
        req.method === 'POST' &&
        req.url?.startsWith(resource + '/geometry/')
      ) {
        geometries.push(req.url);
        authorizations.push(req.headers.authorization);
        res.writeHead(204).end();
      } else {
        res.writeHead(200).end();
      }
    });
  });
  const relay = await createWhipRelay(upstream.origin, bearer);
  const until = async (count: number) => {
    for (let i = 0; geometries.length < count && i < 250; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(geometries.length, count);
  };
  try {
    const reply = await post(relay);
    assert.equal(reply.status, 201);
    await reply.text();
    relay.setSourceGeometry(3440, 1440);
    await until(1);
    relay.setSourceGeometry(1920, 1080);
    await until(2);
    relay.setSourceGeometry(1920, 1080);
    relay.setSourceGeometry(0, 1080);
    relay.setSourceGeometry(99999, 1080);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepEqual(geometries, [
      resource + '/geometry/3440x1440',
      resource + '/geometry/1920x1080'
    ]);
    assert.deepEqual(authorizations, [`Bearer ${bearer}`, `Bearer ${bearer}`]);
    assert.equal(offers, 1);
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('an older server rejecting the geometry extension does not interrupt WHIP', async () => {
  let geometryRequests = 0;
  let deletions = 0;
  const upstream = await listen((req, res) => {
    req.resume();
    req.once('end', () => {
      if (req.url === '/whip/native' && req.method === 'POST')
        res
          .writeHead(201, {
            'Content-Type': 'application/sdp',
            Location: resource
          })
          .end('v=0\r\n');
      else if (req.method === 'POST') {
        geometryRequests++;
        res.writeHead(404).end();
      } else {
        deletions++;
        res.writeHead(200).end();
      }
    });
  });
  const relay = await createWhipRelay(upstream.origin, bearer);
  try {
    const reply = await post(relay);
    assert.equal(reply.status, 201);
    await reply.text();
    relay.setSourceGeometry(3440, 1440);
    for (let i = 0; geometryRequests === 0 && i < 100; i++)
      await new Promise((resolve) => setTimeout(resolve, 10));
    await new Promise((resolve) => setTimeout(resolve, 50));
    relay.setSourceGeometry(1920, 1080);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(geometryRequests, 1);
  } finally {
    await relay.close();
    await upstream.close();
  }
  assert.equal(deletions, 1);
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (condition: () => boolean) => {
  for (let i = 0; !condition() && i < 300; i++) await sleep(10);
  assert.ok(condition(), 'geometry did not converge');
};
const fastGeometry = { retryMs: 15, maxRetryMs: 40, refreshMs: 100 };

test('geometry converges back to a previously acknowledged size after a lost response', async () => {
  let applied = '';
  let lastWideAck = 0;
  let receivedNarrow = false;
  const upstream = await listen((req, res) => {
    req.resume();
    if (req.url === '/whip/native') {
      res
        .writeHead(201, {
          'Content-Type': 'application/sdp',
          Location: resource
        })
        .end('v=0\r\n');
    } else if (req.method === 'POST') {
      applied = req.url!.split('/').at(-1)!;
      if (applied === '1920x1080') {
        receivedNarrow = true;
        res.destroy(); // Server applied the change; the acknowledgment was lost.
      } else {
        lastWideAck++;
        res.writeHead(204).end();
      }
    } else res.writeHead(204).end();
  });
  const relay = await createWhipRelay(
    upstream.origin,
    bearer,
    undefined,
    fastGeometry
  );
  try {
    relay.setSourceGeometry(3440, 1440); // May precede WHIP negotiation.
    await (await post(relay)).text();
    await waitFor(() => lastWideAck > 0);
    relay.setSourceGeometry(1920, 1080);
    await waitFor(() => receivedNarrow);
    relay.setSourceGeometry(3440, 1440);
    await waitFor(() => applied === '3440x1440' && lastWideAck >= 2);
    // An obsolete delayed server-side write is repaired without another resize.
    applied = '1920x1080';
    await waitFor(() => applied === '3440x1440');
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('geometry retries past four failures, coalesces changes and stops on close', async () => {
  let attempts = 0;
  let applied = '';
  let fail = true;
  const upstream = await listen((req, res) => {
    req.resume();
    if (req.url === '/whip/native') {
      res
        .writeHead(201, {
          'Content-Type': 'application/sdp',
          Location: resource
        })
        .end('v=0\r\n');
    } else if (req.method === 'POST') {
      attempts++;
      if (fail) res.writeHead(503).end();
      else {
        applied = req.url!.split('/').at(-1)!;
        res.writeHead(204).end();
      }
    } else res.writeHead(204).end();
  });
  const relay = await createWhipRelay(
    upstream.origin,
    bearer,
    undefined,
    fastGeometry
  );
  try {
    await (await post(relay)).text();
    relay.setSourceGeometry(3440, 1440);
    await waitFor(() => attempts >= 6);
    // Recover without a new geometry event.
    fail = false;
    await waitFor(() => applied === '3440x1440');
    relay.setSourceGeometry(1920, 1080);
    relay.setSourceGeometry(2560, 1440);
    relay.setSourceGeometry(3840, 2160);
    await waitFor(() => applied === '3840x2160');
    await relay.close();
    const count = attempts;
    await sleep(200);
    assert.equal(attempts, count);
  } finally {
    await relay.close();
    await upstream.close();
  }
});

test('measures idle feedback delay without sending the WHIP bearer to healthz', async () => {
  const authorizations: (string | undefined)[] = [];
  const upstream = await listen((req, res) => {
    if (req.url === '/healthz') {
      authorizations.push(req.headers.authorization);
      res.writeHead(200).end('ok');
    } else if (req.method === 'POST') {
      req.resume();
      req.once('end', () => {
        res
          .writeHead(201, {
            'Content-Type': 'application/sdp',
            Location: resource
          })
          .end('v=0\r\n');
      });
    } else if (req.url === resource + '/feedback') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          v: 1,
          at: 1000,
          packets: 500,
          nackRatio: 0,
          ingressKbps: 8000
        })
      );
    } else {
      res.writeHead(204).end();
    }
  });
  const relay = await createWhipRelay(upstream.origin, bearer);
  try {
    await relay.probeIdle();
    assert.deepEqual(authorizations, [undefined, undefined]);
    const response = await post(relay);
    assert.equal(response.status, 201);
    await response.text();
    const feedback = await relay.getFeedback();
    assert.ok(
      feedback && typeof feedback === 'object' && 'idleProbeMs' in feedback
    );
    assert.equal(typeof feedback.idleProbeMs, 'number');
  } finally {
    await relay.close();
    await upstream.close();
  }
});
