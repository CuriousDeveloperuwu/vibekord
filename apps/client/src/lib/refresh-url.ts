// Use a new same-origin document URL, not a reload of the potentially cached
// HTML entry. Preserve login/query state and the fragment, replace old nonce.
const SERVER_REFRESH_PARAM = '_vibekord_refresh';

const serverRefreshUrl = (href: string, nonce = Date.now()) => {
  const url = new URL(href);
  url.searchParams.set(SERVER_REFRESH_PARAM, String(nonce));
  return url.href;
};

export { SERVER_REFRESH_PARAM, serverRefreshUrl };
