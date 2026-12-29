// the same port can only be open once per address. macos has the first one only
const ADDRESSES = ['127.0.0.1', '127.0.0.2', '127.0.0.3', '127.0.0.4'] as const;

// the one that programs on this computer already use
const [LOCALHOST] = ADDRESSES;

export { ADDRESSES, LOCALHOST };
