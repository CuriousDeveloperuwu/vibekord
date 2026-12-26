// Set by the desktop app when it runs its own interface instead of the one the
// server ships. The page origin stays the server's in both cases.
const getBundledClientUrl = () =>
  typeof document === 'undefined'
    ? undefined
    : document.documentElement.dataset.vibekordClient;

const isBundledClient = () => getBundledClientUrl() !== undefined;

// for files in the public folder, which imports do not resolve
const getClientAssetUrl = (path: string) =>
  `${getBundledClientUrl() ?? '/'}${path}`;

export { getClientAssetUrl, isBundledClient };
