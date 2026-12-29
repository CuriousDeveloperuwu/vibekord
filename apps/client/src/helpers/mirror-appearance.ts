const STYLES = 'style, link[rel="stylesheet"]';

/** gives a window of its own the look of this one. returns what stops following it */
const mirrorAppearance = (target: Document) => {
  const source = document.documentElement;
  const copyAttributes = () => {
    for (const { name, value } of source.attributes) {
      target.documentElement.setAttribute(name, value);
    }
  };

  copyAttributes();
  target.title = document.title;
  target.body.className = document.body.className;

  const copyStyle = (node: Node) => {
    if (!(node instanceof HTMLElement) || !node.matches(STYLES)) return;

    const copy = target.importNode(node, true);

    // a new window has no address of its own to resolve a relative one against
    if (node instanceof HTMLLinkElement) copy.setAttribute('href', node.href);
    target.head.append(copy);
  };

  document.querySelectorAll(STYLES).forEach(copyStyle);

  const observer = new MutationObserver(copyAttributes);
  observer.observe(source, { attributes: true });

  // parts of the client load their styles on first use, such as the emoji picker
  const styleObserver = new MutationObserver((mutations) => {
    for (const { addedNodes } of mutations) addedNodes.forEach(copyStyle);
  });
  styleObserver.observe(document.head, { childList: true });

  return () => {
    observer.disconnect();
    styleObserver.disconnect();
  };
};

export { mirrorAppearance };
