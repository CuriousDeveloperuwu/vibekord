// Fixed helper protocol. Cancellation and failure must remain distinct.
const parseSourceSwitchReply = (line: string) => {
  const match =
    /^managed\tsource-switch\t(\d{1,10})\t(ok|failed|cancelled)$/.exec(line);
  if (!match || match[0] !== line) return;
  return {
    id: match[1],
    success: match[2] === 'ok',
    cancelled: match[2] === 'cancelled'
  };
};

export { parseSourceSwitchReply };
