// One revocable native startup at a time. Successful startup detaches the
// cancellation signal, so ordinary view changes never stop a running share.
export const createQuickNativeStart = () => {
  let active: AbortController | undefined;
  const begin = () => {
    if (active) return undefined;
    const controller = new AbortController();
    active = controller;
    return {
      signal: controller.signal,
      finish: () => {
        if (active === controller) active = undefined;
      }
    };
  };
  const cancel = () => active?.abort();
  return { begin, cancel, busy: () => active !== undefined };
};
