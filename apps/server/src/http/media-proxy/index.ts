import { RateLimiter } from '@sharkord/shared';
import http from 'http';
import { pipeline } from 'stream/promises';
import { getSettings } from '../../db/queries/server';
import { fetchPublicUrl } from '../../helpers/fetch-public-url';
import type { getWsInfo } from '../../helpers/get-ws-info';
import { INLINE_MIME_TYPES } from '../../helpers/inline-mime-types';
import { MEDIA_PROXY_PATH, verifyMediaUrl } from '../../helpers/media-proxy';
import { getRateLimit } from '../../helpers/rate-limits';
import { logger } from '../../logger';
import { createRateLimiter } from '../../utils/rate-limiters/rate-limiter';
import { enforceHttpRateLimit, sendJsonError } from '../helpers';
import {
  createProxySlots,
  createSizeLimiter,
  getMimeType,
  getTotalSize
} from './helpers';

const mediaProxyRateLimiter = createRateLimiter({
  getLimit: () => getRateLimit(RateLimiter.MEDIA_PROXY)
});

// bound global upstream work independently of the per-client request rate
const reserveProxySlot = createProxySlots(64);

const mediaProxyRouteHandler = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  { url, info }: { url: URL; info: ReturnType<typeof getWsInfo> }
) => {
  const allowed = enforceHttpRateLimit(res, mediaProxyRateLimiter, info?.ip, {
    route: MEDIA_PROXY_PATH,
    message: 'Too many media requests. Please try again shortly.'
  });

  if (!allowed) return;

  const {
    storageMediaProxyEnabled,
    storageMediaProxyMaxSize,
    storageMediaProxyTimeoutSeconds,
    storageMediaProxyCacheSeconds,
    storageMediaProxyMaxRedirects
  } = await getSettings();

  if (!storageMediaProxyEnabled) {
    sendJsonError(res, 404, 'Not found');

    return;
  }

  const mediaUrl = url.searchParams.get('url');
  const signature = url.searchParams.get('signature');

  if (!mediaUrl || !signature || !verifyMediaUrl(mediaUrl, signature)) {
    sendJsonError(res, 403, 'Forbidden');

    return;
  }

  if (res.destroyed) return;

  const release = reserveProxySlot();
  if (!release) {
    res.setHeader('Retry-After', '1');
    sendJsonError(res, 503, 'Media proxy is busy. Please try again shortly.');
    return;
  }

  const controller = new AbortController();

  const abort = () => controller.abort();
  res.once('close', abort);
  const timeout = setTimeout(abort, storageMediaProxyTimeoutSeconds * 1000);

  try {
    const { range } = req.headers;
    const upstream = await fetchPublicUrl(mediaUrl, {
      headers: range ? { range } : undefined,
      maxRedirects: storageMediaProxyMaxRedirects,
      signal: controller.signal
    }).catch(() => undefined);

    if (!upstream) {
      sendJsonError(res, 502, 'Could not load media');

      return;
    }

    const mimeType = getMimeType(upstream.headers.get('content-type'));
    const totalSize = getTotalSize(upstream.headers);
    const { body } = upstream;

    if (!INLINE_MIME_TYPES.includes(mimeType)) {
      body.destroy();
      sendJsonError(res, 415, 'Unsupported media type');

      return;
    }

    if (totalSize !== undefined && totalSize > storageMediaProxyMaxSize) {
      body.destroy();
      sendJsonError(res, 413, 'Media is too large');

      return;
    }

    const headers: http.OutgoingHttpHeaders = {
      'Content-Type': mimeType,
      'Cache-Control': `public, max-age=${storageMediaProxyCacheSeconds}`,
      'Content-Security-Policy': "default-src 'none'; sandbox"
    };

    for (const name of ['content-length', 'content-range', 'accept-ranges']) {
      const value = upstream.headers.get(name);

      if (value) headers[name] = value;
    }

    res.writeHead(upstream.status, headers);

    try {
      await pipeline(body, createSizeLimiter(storageMediaProxyMaxSize), res, {
        signal: controller.signal
      });
    } catch (error) {
      logger.debug('Media proxy stream ended early: %s', error);
      res.destroy();
    }
  } finally {
    clearTimeout(timeout);
    res.off('close', abort);
    release();
  }
};

export { mediaProxyRouteHandler };
