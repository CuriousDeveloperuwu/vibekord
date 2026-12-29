import type { TDirectPeer } from './direct-peers';

const FRAME_BYTES = 9;
const HEADER_BYTES = 5;
const ACK_BYTES = 256 * 1024;
const ACK_DELAY_MS = 200;
const PING_INTERVAL_MS = 5_000;
// what may wait for a message that is still on the slower way
const MAX_EARLY_BYTES = 64 * 1024 * 1024;

enum FrameType {
  // numbered, arrives exactly once and in order
  STREAM = 0,
  // can get lost
  DATAGRAM = 1
}

/** on top of those between the ports, which use the numbers below. older apps skip them */
enum RouteMessage {
  FRAMES = 6,
  RECEIVED = 7,
  SIGNAL = 8,
  PING = 9,
  PONG = 10
}

enum Frames {
  UNDERSTOOD = 0,
  START = 1
}

type TCipher = {
  seal: (count: number, message: Buffer) => Buffer;
  open: (count: number, data: Buffer) => Buffer;
};

type TRoutesOptions = {
  stream: TCipher;
  datagram: TCipher;
  sendToServer: (data: Buffer) => void;
  onMessage: (message: Buffer) => void;
  /** the other app can connect directly, `sendSignal` works from here on */
  onSupported: () => void;
  onSignal: (signal: unknown) => void;
  onPing: () => void;
};

const createMessage = (type: RouteMessage, data: Buffer) => {
  const header = Buffer.alloc(HEADER_BYTES);

  header.writeUInt8(type);

  return Buffer.concat([header, data]);
};

const writeCount = (count: number) => {
  const data = Buffer.alloc(8);

  data.writeBigUInt64BE(BigInt(count));

  return data;
};

const readCount = (data: Buffer) => Number(data.readBigUInt64BE());

const createFrame = (type: FrameType, count: number, data: Buffer) =>
  Buffer.concat([Buffer.from([type]), writeCount(count), data]);

/**
 * Sends messages through the server or directly, and changes between the two without
 * losing one. Whatever the other side has not confirmed when the direct way ends goes
 * through the server again, and what arrives twice is dropped by its number.
 */
const createMessageRoutes = ({
  stream,
  datagram,
  sendToServer,
  onMessage,
  onSupported,
  onSignal,
  onPing
}: TRoutesOptions) => {
  let direct: TDirectPeer | undefined;
  let nextCount = 0;
  let nextDatagram = 0;
  let expected = 0;
  // both apps start without frames, as older ones know nothing else
  let sendsFrames = false;
  let receivesFrames = false;
  let unconfirmed: { count: number; frame: Buffer }[] = [];
  let earlyBytes = 0;
  let unreportedBytes = 0;
  let report: ReturnType<typeof setTimeout> | undefined;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let pingMs: number | undefined;
  const early = new Map<number, Buffer>();

  const send = (message: Buffer) => {
    const count = nextCount++;
    const data = stream.seal(count, message);

    if (!sendsFrames) {
      sendToServer(data);

      return;
    }

    const frame = createFrame(FrameType.STREAM, count, data);

    if (!direct) {
      sendToServer(frame);

      return;
    }

    unconfirmed.push({ count, frame });
    direct.send(frame, true);
  };

  const sendDatagram = (message: Buffer) => {
    if (!direct) {
      send(message);

      return;
    }

    const count = nextDatagram++;
    const data = datagram.seal(count, message);

    direct.send(createFrame(FrameType.DATAGRAM, count, data), false);
  };

  const ping = () =>
    sendDatagram(
      createMessage(
        RouteMessage.PING,
        writeCount(Math.round(performance.now()))
      )
    );

  const reportReceived = () => {
    clearTimeout(report);
    report = undefined;
    unreportedBytes = 0;

    // through the server nothing gets lost
    if (direct) {
      sendDatagram(createMessage(RouteMessage.RECEIVED, writeCount(expected)));
    }
  };

  const noteReceived = (bytes: number) => {
    unreportedBytes += bytes;

    if (unreportedBytes >= ACK_BYTES) {
      reportReceived();
    } else {
      report ??= setTimeout(reportReceived, ACK_DELAY_MS);
    }
  };

  const handleFrames = (step: number | undefined) => {
    if (step === Frames.START) {
      receivesFrames = true;

      return;
    }

    if (sendsFrames) return;

    send(createMessage(RouteMessage.FRAMES, Buffer.from([Frames.START])));
    sendsFrames = true;
    pingTimer = setInterval(ping, PING_INTERVAL_MS);
    ping();
    onSupported();
  };

  const handle = (message: Buffer) => {
    const type = message.readUInt8();
    const data = message.subarray(HEADER_BYTES);

    if (type === RouteMessage.FRAMES) handleFrames(data[0]);
    else if (type === RouteMessage.SIGNAL)
      onSignal(JSON.parse(data.toString()));
    else if (type === RouteMessage.PING)
      sendDatagram(createMessage(RouteMessage.PONG, data));
    else if (type === RouteMessage.PONG) {
      pingMs = Math.max(0, Math.round(performance.now()) - readCount(data));
      onPing();
    } else if (type === RouteMessage.RECEIVED) {
      const confirmed = readCount(data);

      unconfirmed = unconfirmed.filter(({ count }) => count >= confirmed);
    } else onMessage(message);
  };

  const receiveStream = (count: number, data: Buffer) => {
    if (count < expected || early.has(count)) return;

    if (count > expected) {
      earlyBytes += data.length;

      if (earlyBytes > MAX_EARLY_BYTES) throw new Error('Too much is missing');

      early.set(count, data);

      return;
    }

    let next: Buffer | undefined = data;

    while (next) {
      const message = stream.open(expected, next);

      expected += 1;
      handle(message);
      next = early.get(expected);

      if (next) {
        early.delete(expected);
        earlyBytes -= next.length;
      }
    }
  };

  /** throws when somebody changed it on the way */
  const receive = (data: Buffer, isDirect: boolean) => {
    if (!isDirect && !receivesFrames) {
      receiveStream(expected, data);

      return;
    }

    if (data.length < FRAME_BYTES) throw new Error('Message too short');

    const type = data.readUInt8();
    const count = readCount(data.subarray(1));
    const content = data.subarray(FRAME_BYTES);

    if (type === FrameType.STREAM) {
      receiveStream(count, content);

      if (isDirect) noteReceived(content.length);
    } else if (isDirect) {
      // the server could repeat them, the other computer has no reason to
      handle(datagram.open(count, content));
    }
  };

  const setDirect = (next: TDirectPeer | undefined) => {
    direct = next;
    pingMs = undefined;

    if (!next) {
      for (const { frame } of unconfirmed.splice(0)) sendToServer(frame);
    }

    ping();
  };

  return {
    start: () =>
      send(
        createMessage(RouteMessage.FRAMES, Buffer.from([Frames.UNDERSTOOD]))
      ),
    send,
    sendDatagram,
    sendSignal: (signal: unknown) =>
      send(
        createMessage(RouteMessage.SIGNAL, Buffer.from(JSON.stringify(signal)))
      ),
    receive,
    setDirect,
    isDirect: () => !!direct,
    getPing: () => pingMs,
    close: () => {
      clearInterval(pingTimer);
      clearTimeout(report);
      unconfirmed = [];
      early.clear();
    }
  };
};

export { createMessageRoutes, RouteMessage };
export type { TCipher };
