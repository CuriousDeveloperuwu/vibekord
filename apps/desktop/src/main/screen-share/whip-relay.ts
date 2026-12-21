import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  Agent as HttpAgent,
  createServer,
  request as httpRequest,
  type IncomingMessage
} from 'node:http';
import { Agent as HttpsAgent, request as httpsRequest } from 'node:https';
import type { AddressInfo } from 'node:net';

const WHIP_PATH = '/whip/native';
const MAX_SDP_BYTES = 32 * 1024;
const REQUEST_TIMEOUT_MS = 6000;
const LOCAL_BODY_TIMEOUT_MS = 5000;
const RESOURCE_PATH =
  /^\/whip\/native\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

// Only the configured server origin is accepted. TLS errors are never bypassed.
const getWhipEndpoint = (serverUrl: string) => {
  const url = new URL(serverUrl);
  if (url.username || url.password) throw new Error('Invalid WHIP origin');
  if (
    url.protocol !== 'https:' &&
    !(
      url.protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    )
  ) {
    throw new Error('Native OBS requires HTTPS outside loopback');
  }
  // Do not let a modified hosts/DNS entry turn plain HTTP into a remote hop.
  if (url.protocol === 'http:' && url.hostname === 'localhost')
    url.hostname = '127.0.0.1';
  return new URL(WHIP_PATH, url.origin);
};

const getResource = (endpoint: URL, location: unknown) => {
  if (typeof location !== 'string') throw new Error('Invalid WHIP resource');
  const resource = new URL(location, endpoint);
  if (
    resource.origin !== endpoint.origin ||
    resource.username ||
    resource.password ||
    resource.search ||
    resource.hash ||
    !RESOURCE_PATH.test(resource.pathname)
  ) {
    throw new Error('Invalid WHIP resource');
  }
  return resource;
};

// A socket inactivity timeout alone can be extended indefinitely by a
// slow-drip body. Bound the total read duration, not just idle gaps.
const readBody = async (
  request: IncomingMessage,
  timeoutMs = REQUEST_TIMEOUT_MS
) => {
  const chunks: Buffer[] = [];
  let length = 0;
  const timer = setTimeout(
    () => request.destroy(new Error('WHIP body timed out')),
    timeoutMs
  );
  timer.unref();
  try {
    for await (const chunk of request) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      length += bytes.length;
      if (length > MAX_SDP_BYTES) throw new Error('WHIP body too large');
      chunks.push(bytes);
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
  }
};

// Node's request API does not follow redirects. No cookies, proxy headers,
// arbitrary request headers or renderer-supplied destination are forwarded.
const exchange = (
  url: URL,
  method: 'POST' | 'DELETE' | 'GET',
  token: string | undefined,
  body?: Buffer,
  onHeaders?: (status: number, location: unknown) => void,
  agent: HttpAgent | HttpsAgent | false = false,
  timeoutMs = REQUEST_TIMEOUT_MS
) =>
  new Promise<{
    status: number;
    location: unknown;
    contentType: unknown;
    body: Buffer;
  }>((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
      url,
      {
        method,
        agent,
        rejectUnauthorized: true,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body
            ? {
                'Content-Type': 'application/sdp',
                'Content-Length': body.length
              }
            : {})
        }
      },
      (response) => {
        try {
          // Record the resource even if its answer is later truncated, invalid
          // or times out. It can then be removed with the same scoped bearer.
          onHeaders?.(response.statusCode ?? 0, response.headers.location);
        } catch (error) {
          response.destroy();
          reject(error);
          return;
        }
        void readBody(response, timeoutMs).then(
          (bytes) =>
            resolve({
              status: response.statusCode ?? 0,
              location: response.headers.location,
              contentType: response.headers['content-type'],
              body: bytes
            }),
          (error) => {
            response.destroy();
            reject(error);
          }
        );
      }
    );
    const timer = setTimeout(
      () => request.destroy(new Error('WHIP request timed out')),
      timeoutMs
    );
    request.once('close', () => clearTimeout(timer));
    request.once('error', reject);
    request.end(body);
  });

const isSdp = (value: unknown) =>
  typeof value === 'string' &&
  value.split(';')[0]?.trim().toLowerCase() === 'application/sdp';

// A fresh local bearer is distinct from the server bearer. libobs can only
// reach this loopback listener; it never learns the actual server credential.
const createWhipRelay = async (
  serverUrl: string,
  serverToken: string,
  onResponse?: (
    method: 'POST' | 'DELETE',
    status: number,
    elapsedMs: number,
    whipId?: string
  ) => void,
  geometryTiming = { retryMs: 1000, maxRetryMs: 30_000, refreshMs: 30_000 }
) => {
  const endpoint = getWhipEndpoint(serverUrl);
  if (!/^[a-f0-9]{64}$/i.test(serverToken))
    throw new Error('Invalid WHIP bearer');
  const token = randomBytes(32).toString('hex');
  const authorization = Buffer.from(`Bearer ${token}`);
  let resource: URL | undefined;
  let used = false;
  let closing = false;
  let port = 0;
  let operation: Promise<void> | undefined;
  let closePromise: Promise<void> | undefined;
  let geometryInFlight = false;
  let geometryUnsupported = false;
  let geometryReady = false;
  let desiredGeometry: string | undefined;
  let retryMs = geometryTiming.retryMs;
  let geometryTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleGeometry = (delay: number) => {
    clearTimeout(geometryTimer);
    if (closing || !geometryReady || !desiredGeometry || geometryUnsupported)
      return;
    geometryTimer = setTimeout(() => void sendGeometry(), delay);
    geometryTimer.unref();
  };

  const sendGeometry = async () => {
    if (
      closing ||
      !resource ||
      !geometryReady ||
      geometryUnsupported ||
      geometryInFlight ||
      !desiredGeometry
    )
      return;
    const size = desiredGeometry;
    geometryInFlight = true;
    let acknowledged = false;
    try {
      const url = new URL(resource.href);
      url.pathname += `/geometry/${size}`;
      const reply = await exchange(url, 'POST', serverToken);
      acknowledged = reply.status === 204;
      if ([400, 401, 403, 404, 405, 501].includes(reply.status))
        geometryUnsupported = true;
    } catch {
      // Delivery is ambiguous: the server may have applied the update already.
    } finally {
      geometryInFlight = false;
      if (!closing && geometryReady && !geometryUnsupported) {
        if (desiredGeometry !== size) {
          // Coalesce any changes made during the request to the latest value.
          retryMs = geometryTiming.retryMs;
          scheduleGeometry(retryMs);
        } else if (acknowledged) {
          retryMs = geometryTiming.retryMs;
          // Reassert periodically in case a timed-out older write completes late.
          scheduleGeometry(geometryTiming.refreshMs);
        } else {
          scheduleGeometry(retryMs);
          retryMs = Math.min(retryMs * 2, geometryTiming.maxRetryMs);
        }
      }
    }
  };
  const setSourceGeometry = (width: number, height: number) => {
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      width > 32768 ||
      height > 32768 ||
      closing ||
      geometryUnsupported
    )
      return;
    const size = `${width}x${height}`;
    if (size === desiredGeometry) return;
    desiredGeometry = size;
    retryMs = geometryTiming.retryMs;
    clearTimeout(geometryTimer);
    void sendGeometry();
  };
  const removeResource = async () => {
    geometryReady = false;
    clearTimeout(geometryTimer);
    if (!resource) return;
    const current = resource;
    const started = Date.now();
    const reply = await exchange(current, 'DELETE', serverToken);
    onResponse?.(
      'DELETE',
      reply.status,
      Date.now() - started,
      current.pathname.slice(WHIP_PATH.length + 1)
    );
    if (![200, 204, 404].includes(reply.status))
      throw new Error('WHIP DELETE rejected');
    resource = undefined;
  };
  const server = createServer(
    { requestTimeout: 8000, headersTimeout: 5000 },
    (req, res) => {
      const auth = Buffer.from(req.headers.authorization ?? '');
      if (
        closing ||
        req.socket.remoteAddress !== '127.0.0.1' ||
        req.headers.host !== `127.0.0.1:${port}` ||
        auth.length !== authorization.length ||
        !timingSafeEqual(auth, authorization)
      ) {
        res.writeHead(403, { Connection: 'close' }).end();
        return;
      }
      if (operation) {
        res.writeHead(409, { Connection: 'close' }).end();
        return;
      }
      req.setTimeout(5000, () => req.destroy());
      const handle = async () => {
        if (
          req.method === 'POST' &&
          req.url === WHIP_PATH &&
          !used &&
          isSdp(req.headers['content-type'])
        ) {
          used = true;
          const body = await readBody(req, LOCAL_BODY_TIMEOUT_MS);
          if (!body.length || closing) throw new Error('Invalid WHIP offer');
          let answered = false;
          const started = Date.now();
          try {
            const reply = await exchange(
              endpoint,
              'POST',
              serverToken,
              body,
              (status, location) => {
                try {
                  if (status === 201)
                    resource = getResource(endpoint, location);
                } finally {
                  onResponse?.(
                    'POST',
                    status,
                    Date.now() - started,
                    resource?.pathname.slice(WHIP_PATH.length + 1)
                  );
                }
              }
            );
            if (reply.status !== 201 || !resource)
              throw new Error('WHIP POST rejected');
            if (!isSdp(reply.contentType) || !reply.body.length)
              throw new Error('Invalid WHIP answer');
            if (res.destroyed || closing)
              throw new Error('WHIP client disconnected');
            // Rewrite even an absolute Location so OBS cannot contact another host.
            res
              .writeHead(201, {
                'Content-Type': 'application/sdp',
                Location: `http://127.0.0.1:${port}${resource.pathname}`,
                'Cache-Control': 'no-store',
                Connection: 'close'
              })
              .end(reply.body);
            answered = true;
            geometryReady = true;
            void sendGeometry();
          } finally {
            // Do not wait for a failed helper's eventual exit if the upstream
            // resource is already known. close() retries a failed DELETE.
            if (!answered && resource)
              await removeResource().catch(() => undefined);
          }
        } else if (
          req.method === 'DELETE' &&
          resource &&
          req.url === resource.pathname
        ) {
          await removeResource();
          res.writeHead(200, { Connection: 'close' }).end();
        } else {
          res.writeHead(404, { Connection: 'close' }).end();
        }
      };
      operation = handle()
        .catch(() => {
          if (!res.destroyed && !res.headersSent)
            res.writeHead(502, { Connection: 'close' }).end();
        })
        .finally(() => {
          operation = undefined;
        });
    }
  );
  server.maxConnections = 8;
  server.keepAliveTimeout = 1000;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      port = (server.address() as AddressInfo).port;
      resolve();
    });
  });
  // reuse only the private, same-origin feedback connection.
  const feedbackAgent =
    endpoint.protocol === 'https:'
      ? new HttpsAgent({ keepAlive: true, maxSockets: 1, maxFreeSockets: 1 })
      : new HttpAgent({ keepAlive: true, maxSockets: 1, maxFreeSockets: 1 });
  let idleProbeMs: number | undefined;
  let idleProbeAt = -Infinity;
  const probeIdle = async () => {
    const url = new URL('/healthz', endpoint.origin);
    try {
      // warm up TLS first, then sample only before the WHIP offer is used.
      for (let attempt = 0; attempt < 2; attempt++) {
        if (closing || used) return;
        const started = performance.now();
        const reply = await exchange(
          url,
          'GET',
          undefined,
          undefined,
          undefined,
          feedbackAgent,
          1000
        );
        if (closing || used || reply.status !== 200) return;
        if (attempt === 1) {
          idleProbeAt = performance.now();
          idleProbeMs = Math.round(idleProbeAt - started);
        }
      }
    } catch {
      // feedback can still learn the baseline during the session.
    }
  };
  let feedbackUnsupported = false;
  let feedbackNotImplemented = false;
  const getFeedback = async (): Promise<unknown> => {
    if (closing || !resource || feedbackUnsupported) return;
    const url = new URL(resource.href);
    url.pathname += '/feedback';
    try {
      const started = performance.now();
      const reply = await exchange(
        url,
        'GET',
        serverToken,
        undefined,
        undefined,
        feedbackAgent,
        2500
      );
      const probeMs = Math.round(performance.now() - started);
      if ([401, 403, 404, 405, 501].includes(reply.status)) {
        feedbackUnsupported = true;
        feedbackNotImplemented = [404, 405, 501].includes(reply.status);
      }
      if (
        closing ||
        reply.status !== 200 ||
        reply.body.length > 1024 ||
        typeof reply.contentType !== 'string' ||
        !reply.contentType.startsWith('application/json')
      )
        return;
      const data: unknown = JSON.parse(reply.body.toString('utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      return {
        ...data,
        probeMs,
        idleProbeMs:
          performance.now() - idleProbeAt <= 30000 ? idleProbeMs : undefined
      };
    } catch {
      // unavailable feedback must not stop an otherwise working stream
    }
  };
  const close = () => {
    if (closePromise) return closePromise;
    closing = true;
    feedbackAgent.destroy();
    clearTimeout(geometryTimer);
    desiredGeometry = undefined;
    closePromise = (async () => {
      const stopped = new Promise<void>((resolve) =>
        server.close(() => resolve())
      );
      server.closeAllConnections();
      await operation;
      try {
        await removeResource();
      } finally {
        await stopped;
      }
    })();
    return closePromise;
  };
  server.on('error', () => {
    void close().catch(() => undefined);
  });
  return {
    port,
    token,
    close,
    getFeedback,
    probeIdle,
    setSourceGeometry,
    feedbackNotImplemented: () => feedbackNotImplemented
  };
};

export { createWhipRelay, getResource, getWhipEndpoint };
