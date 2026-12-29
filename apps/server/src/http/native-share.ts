import type http from 'http';
import { recordServerDiagnostic } from '../helpers/diagnostics';
import {
  NativeShareError,
  claimNativeShare,
  deleteNativeShare,
  endSession,
  getNativeShareFeedback,
  startNativeShare,
  updateNativeShareGeometry
} from '../helpers/native-share';
import { NativeShareSdpError } from '../helpers/native-share-sdp';
import { logger } from '../logger';
import { PayloadTooLargeError } from './errors';
import { getTextBody, isSecureRequest, sendJsonError } from './helpers';

const OFFER_TIMEOUT_MS = 8_000;
const NATIVE_SHARE_PATH = '/whip/native';
const secureOrLocal = (req: http.IncomingMessage) =>
  isSecureRequest(req) ||
  (/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(
    req.headers.host ?? ''
  ) &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(
      req.socket.remoteAddress ?? ''
    ));
const bearer = (req: http.IncomingMessage) =>
  /^Bearer ([a-f0-9]{64})$/i.exec(req.headers.authorization ?? '')?.[1];

const handleError = (res: http.ServerResponse, error: unknown) => {
  if (res.destroyed || res.headersSent) return;
  if (error instanceof NativeShareError)
    sendJsonError(res, error.status, error.message);
  else if (error instanceof NativeShareSdpError)
    sendJsonError(res, 400, error.message);
  else if (error instanceof PayloadTooLargeError) {
    res.setHeader('Connection', 'close');
    sendJsonError(res, 413, 'SDP offer too large');
  } else {
    // Do not log the untrusted SDP, token, or credentials from the worker.
    logger.warn('Native screen share negotiation failed');
    sendJsonError(res, 500, 'Native screen share negotiation failed');
  }
};

const nativeSharePost = async (
  req: http.IncomingMessage,
  res: http.ServerResponse
) => {
  if (!secureOrLocal(req))
    return sendJsonError(res, 403, 'HTTPS is required outside localhost');
  if (
    req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !==
    'application/sdp'
  )
    return sendJsonError(res, 415, 'Expected application/sdp');
  let session: ReturnType<typeof claimNativeShare> | undefined;
  try {
    session = claimNativeShare(bearer(req));
    const claimed = session;
    const onClose = () => {
      if (!res.writableFinished) endSession(claimed);
    };
    res.once('close', onClose);
    res.once('finish', () => {
      recordServerDiagnostic(
        res.statusCode >= 400 ? 'warn' : 'info',
        'whip response',
        { method: 'POST', status: res.statusCode, whipId: claimed.id }
      );
      logger.debug(
        '[OBS WHIP] HTTP response finished status=%d',
        res.statusCode
      );
    });
    res.once('close', () => {
      logger.debug(
        '[OBS WHIP] HTTP response closed finished=%s',
        res.writableFinished
      );
    });

    const offerTimeout = setTimeout(() => {
      req.destroy(new Error('WHIP offer deadline exceeded'));
    }, OFFER_TIMEOUT_MS);
    let offer: string;
    try {
      offer = await getTextBody(req, 32 * 1024);
    } finally {
      clearTimeout(offerTimeout);
    }
    const { answer, id } = await startNativeShare(session, offer);
    if (res.destroyed) {
      logger.debug('[OBS WHIP] Response destroyed before sending answer');
      endSession(session);
      return;
    }
    res.writeHead(201, {
      'Content-Type': 'application/sdp',
      Location: `${NATIVE_SHARE_PATH}/${id}`,
      'Cache-Control': 'no-store',
      'Access-Control-Expose-Headers': 'Location'
    });
    res.end(answer);
  } catch (error) {
    if (session) {
      logger.debug('[OBS WHIP] POST failed after claiming session');
      endSession(session);
    }
    handleError(res, error);
  }
};

const nativeShareGeometry = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  { pathname }: { pathname: string }
) => {
  if (!secureOrLocal(req))
    return sendJsonError(res, 403, 'HTTPS is required outside localhost');
  try {
    if (
      req.headers['transfer-encoding'] ||
      (req.headers['content-length'] && req.headers['content-length'] !== '0')
    ) {
      res.setHeader('Connection', 'close');
      throw new NativeShareError(
        400,
        'Geometry requests must not contain a body'
      );
    }
    const match =
      /^\/whip\/native\/([a-f0-9-]{36})\/geometry\/([1-9]\d{0,4})x([1-9]\d{0,4})$/.exec(
        pathname
      );
    if (!match) throw new NativeShareError(404, 'OBS session not found');
    const [, id, width, height] = match;
    if (!id) throw new NativeShareError(404, 'OBS session not found');
    updateNativeShareGeometry(bearer(req), id, Number(width), Number(height));
    res.writeHead(204, { 'Cache-Control': 'no-store' }).end();
  } catch (error) {
    handleError(res, error);
  }
};

const nativeShareDelete = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  { pathname }: { pathname: string }
) => {
  if (!secureOrLocal(req))
    return sendJsonError(res, 403, 'HTTPS is required outside localhost');
  try {
    const id = pathname.slice(NATIVE_SHARE_PATH.length + 1);
    if (!/^[a-f0-9-]{36}$/.test(id))
      throw new NativeShareError(404, 'OBS session not found');
    deleteNativeShare(bearer(req), id);
    res.writeHead(200, { 'Cache-Control': 'no-store' });
    res.end();
  } catch (error) {
    handleError(res, error);
  }
};

const nativeShareFeedback = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  { pathname }: { pathname: string }
) => {
  if (!secureOrLocal(req))
    return sendJsonError(res, 403, 'HTTPS is required outside localhost');
  try {
    const resource = pathname.slice(NATIVE_SHARE_PATH.length);
    const match = /^\/([a-f0-9-]{36})\/feedback$/.exec(resource);
    if (!match?.[1]) throw new NativeShareError(404, 'OBS session not found');
    const feedback = getNativeShareFeedback(bearer(req), match[1]);
    res.writeHead(feedback ? 200 : 204, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    });
    res.end(feedback ? JSON.stringify(feedback) : undefined);
  } catch (error) {
    handleError(res, error);
  }
};

const nativeShareOptions = (
  _req: http.IncomingMessage,
  res: http.ServerResponse
) => {
  res.writeHead(204, {
    Allow: 'POST, OPTIONS',
    'Accept-Post': 'application/sdp',
    'Cache-Control': 'no-store'
  });
  res.end();
};

export {
  NATIVE_SHARE_PATH,
  nativeShareDelete,
  nativeShareFeedback,
  nativeShareGeometry,
  nativeShareOptions,
  nativeSharePost
};
