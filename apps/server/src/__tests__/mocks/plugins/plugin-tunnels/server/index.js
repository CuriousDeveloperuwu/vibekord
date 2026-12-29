const onLoad = (ctx) => {
  const tunnels = new Map();
  const blocked = new Set();

  ctx.actions.register({
    name: 'create',
    executes: async (_invoker, options) => {
      const tunnel = ctx.tunnels.create({
        name: 'Session',
        canConnect: ({ userId }) => !blocked.has(userId),
        ...options
      });

      tunnels.set(tunnel.id, tunnel);
    }
  });

  ctx.actions.register({
    name: 'close',
    executes: async (_invoker, id) => tunnels.get(id).close()
  });

  ctx.actions.register({
    name: 'disconnect',
    executes: async (_invoker, { id, userId }) =>
      tunnels.get(id).disconnect(userId)
  });

  ctx.actions.register({
    name: 'block',
    executes: async (_invoker, userId) => blocked.add(userId)
  });
};

const onUnload = () => {};

export { onLoad, onUnload };
