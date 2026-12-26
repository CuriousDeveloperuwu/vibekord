const onLoad = (ctx) => {
  const received = [];

  ctx.permissions.register([{ key: 'play', name: 'Play' }]);

  ctx.clients.onMessage(({ userId, data }) => {
    if (data === 'fail') throw new Error('broken handler');

    received.push({ userId, data });
  });

  ctx.actions.register({
    name: 'received',
    executes: async () => received
  });

  ctx.actions.register({
    name: 'other',
    rateLimit: { maxRequests: 5, windowMs: 10_000 },
    executes: async () => null
  });

  ctx.api.expose({ ping: () => 'pong' });
};

const onUnload = () => {};

export { onLoad, onUnload };
