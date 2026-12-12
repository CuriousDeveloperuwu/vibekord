// Best-effort browser preference, not a bypass of congestion control. Text
// and detail shares retain the browser's existing quality policy.
export const preferScreenShareFrameRate = async (
  sender: Pick<RTCRtpSender, 'getParameters' | 'setParameters'> | undefined,
  contentHint: string
) => {
  if (!sender || contentHint !== 'motion') return false;
  const parameters = sender.getParameters();
  if (!parameters.encodings.length) return false;
  parameters.degradationPreference = 'maintain-framerate';
  await sender.setParameters(parameters);
  return sender.getParameters().degradationPreference === 'maintain-framerate';
};
