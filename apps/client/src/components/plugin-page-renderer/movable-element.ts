type TScroll = { top: number; left: number };

/**
 * An element that can move to another document. Everything inside loses its scroll
 * position there, and it can no longer be read once the old place is hidden, so it is
 * remembered while scrolling.
 */
const createMovableElement = () => {
  const element = document.createElement('div');
  const scrolled = new WeakMap<Node, TScroll>();

  element.addEventListener(
    'scroll',
    ({ target }) => {
      const { scrollTop, scrollLeft } = target as Element;

      scrolled.set(target as Element, { top: scrollTop, left: scrollLeft });
    },
    { capture: true, passive: true }
  );

  const moveTo = (parent: HTMLElement) => {
    if (element.parentElement === parent) return;

    parent.append(element);

    for (const node of [element, ...element.querySelectorAll('*')]) {
      const position = scrolled.get(node);

      if (position) node.scrollTo({ ...position, behavior: 'instant' });
    }
  };

  return { element, moveTo };
};

export { createMovableElement };
