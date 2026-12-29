import http from 'http';
import { findServiceIcon } from '../helpers/service-icons';
import { sendJsonError } from './helpers';

// an image element cannot sign in. the id is random and only sent to people who see
// the service
const serviceIconRouteHandler = (
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  { pathname }: { pathname: string }
) => {
  const [, , id = ''] = pathname.split('/');
  const icon = findServiceIcon(id);

  if (!icon) {
    sendJsonError(res, 404, 'Not found');

    return;
  }

  res.writeHead(200, {
    'Content-Type': icon.contentType,
    'Content-Length': icon.data.length,
    'Cache-Control': 'private, max-age=86400, immutable',
    'Content-Security-Policy': "default-src 'none'; sandbox"
  });
  res.end(icon.data);
};

export { serviceIconRouteHandler };
