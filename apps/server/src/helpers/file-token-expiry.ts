// Signed file URLs use a decimal millisecond timestamp. Reject partial,
// noncanonical or unsafe values rather than interpreting only a prefix.
const parseFileTokenExpiry = (value: string): number | undefined => {
  if (!/^[1-9][0-9]*$/.test(value)) return;

  const expiresAt = Number(value);
  if (Number.isSafeInteger(expiresAt) && String(expiresAt) === value) {
    return expiresAt;
  }
};

export { parseFileTokenExpiry };
