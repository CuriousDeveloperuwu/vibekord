const isCurrentMainFrame = <T>(
  frame: T | null | undefined,
  mainFrame: T | null | undefined
): boolean => frame != null && mainFrame != null && frame === mainFrame;

// URL.origin is "null" for the custom shell scheme, so compare protocol and
// host explicitly. Only the configured shell (or its configured dev origin)
// may invoke the privileged management routes.
const isTrustedShellUrl = (expected: string, actual: string): boolean => {
  try {
    const shell = new URL(expected);
    const sender = new URL(actual);
    return (
      ['sharkord-shell:', 'http:', 'https:'].includes(shell.protocol) &&
      shell.host !== '' &&
      sender.protocol === shell.protocol &&
      sender.host === shell.host &&
      !sender.username &&
      !sender.password
    );
  } catch {
    return false;
  }
};

export { isCurrentMainFrame, isTrustedShellUrl };
