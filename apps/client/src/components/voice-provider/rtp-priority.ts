// Best effort: Chromium can prioritize the bundled microphone sender over
// screen/video traffic. Engines or OS/network stacks may ignore DSCP.
export const setRtpPriority = async (
  sender: RTCRtpSender | undefined,
  priority: 'high' | 'medium' | 'low'
) => {
  if (!sender || typeof sender.getParameters !== 'function') return false;
  try {
    const parameters = sender.getParameters();
    if (!parameters.encodings.length) return false;
    for (const encoding of parameters.encodings)
      Object.assign(encoding, { priority, networkPriority: priority });
    await sender.setParameters(parameters);
    return true;
  } catch {
    // Older senders may support relative priority but not network priority.
    try {
      const fallback = sender.getParameters();
      if (!fallback.encodings.length) return false;
      for (const encoding of fallback.encodings)
        Object.assign(encoding, { priority });
      await sender.setParameters(fallback);
      return true;
    } catch {
      return false;
    }
  }
};
