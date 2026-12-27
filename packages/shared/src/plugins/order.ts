type TOrderedPlugin = {
  /** where an admin put the plugin, `undefined` for one that was never arranged */
  position?: number;
  name: string;
};

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base'
});

/** Arranged plugins first, the rest by name behind them. */
export const comparePlugins = (a: TOrderedPlugin, b: TOrderedPlugin) => {
  const aPosition = a.position ?? Infinity;
  const bPosition = b.position ?? Infinity;

  if (aPosition !== bPosition) return aPosition - bPosition;

  return collator.compare(a.name, b.name);
};
