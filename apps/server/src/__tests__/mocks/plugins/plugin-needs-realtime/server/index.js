const onLoad = (ctx) => {
  // available in onLoad already, because the dependency has finished loading
  if (ctx.api.get('plugin-realtime').ping() !== 'pong') {
    throw new Error('The dependency did not answer.');
  }
};

const onUnload = () => {};

export { onLoad, onUnload };
