import { afterEach, describe, expect, test } from 'bun:test';
import { randomBytes } from 'crypto';
import { createSocket } from 'dgram';
import { createStunResponse, startStunServer } from '../stun-server';

const createRequest = () =>
  Buffer.concat([Buffer.from('000100002112a442', 'hex'), randomBytes(12)]);

// the other way round than the server does it
const readAddress = (response: Buffer) => ({
  port: response.readUInt16BE(26) ^ 0x2112,
  address: [0x21, 0x12, 0xa4, 0x42]
    .map((byte, index) => byte ^ response.readUInt8(28 + index))
    .join('.')
});

describe('stun server', () => {
  const cleanups: (() => void)[] = [];

  const start = async (publicAddress?: string, isEnabled = true) => {
    const server = await startStunServer({
      port: 0,
      publicAddress,
      isEnabled: () => isEnabled
    });

    if (!server) throw new Error('Could not listen');

    cleanups.push(server.close);

    return server.port;
  };

  const ask = async (port: number, request: Buffer) => {
    const socket = createSocket('udp4');
    const answers: Buffer[] = [];

    cleanups.push(() => socket.close());
    socket.on('message', (answer) => answers.push(answer));
    await new Promise<void>((resolve) => {
      socket.bind(0, '127.0.0.1', resolve);
    });
    socket.send(request, port, '127.0.0.1');
    await Bun.sleep(50);

    return { answer: answers[0], ownPort: socket.address().port };
  };

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });

  test('should answer as in the example of rfc 5769', () => {
    const id = 'b7e7a701bc34d686fa87dfae';
    const request = Buffer.from(`000100002112a442${id}`, 'hex');
    const response = createStunResponse(request, '192.0.2.1', 32853);

    expect(response?.toString('hex')).toBe(
      `0101000c2112a442${id}002000080001a147e112a643`
    );
  });

  test('should tell where a request comes from', async () => {
    const request = createRequest();
    const { answer, ownPort } = await ask(await start(), request);

    expect(answer?.subarray(4, 20)).toEqual(request.subarray(4, 20));
    expect(readAddress(answer!)).toEqual({
      address: '127.0.0.1',
      port: ownPort
    });
  });

  test('should name the public address to somebody in its own network', async () => {
    const port = await start('8.8.4.4');
    const { answer, ownPort } = await ask(port, createRequest());

    expect(readAddress(answer!)).toEqual({ address: '8.8.4.4', port: ownPort });
  });

  test('should ignore everything else, and all of it while turned off', async () => {
    const port = await start();
    const wrongType = createRequest();
    const wrongCookie = createRequest();

    wrongType.writeUInt16BE(0x0101, 0);
    wrongCookie.writeUInt32BE(1, 4);

    for (const request of [
      Buffer.from('hello'),
      wrongType,
      wrongCookie,
      Buffer.concat([createRequest(), Buffer.alloc(4)])
    ]) {
      const { answer } = await ask(port, request);

      expect(answer).toBeUndefined();
    }

    const disabled = await ask(await start(undefined, false), createRequest());

    expect(disabled.answer).toBeUndefined();
  });

  test('should do without it when the port is taken', async () => {
    const port = await start();
    const options = { port, publicAddress: undefined, isEnabled: () => true };

    expect(await startStunServer(options)).toBeUndefined();
  });
});
