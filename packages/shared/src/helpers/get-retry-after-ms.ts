/**
 * How long to wait after the server refused a call for coming too often.
 * `undefined` when the call failed for any other reason.
 */
export const getRetryAfterMs = (error: unknown): number | undefined => {
  if (!error || typeof error !== 'object' || !('data' in error)) return;

  const { data } = error;

  if (!data || typeof data !== 'object' || !('retryAfterMs' in data)) return;

  const { retryAfterMs } = data;

  return typeof retryAfterMs === 'number' ? retryAfterMs : undefined;
};
