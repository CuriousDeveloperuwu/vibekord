import type { TBundledClientEntry } from '../shared/bundled-client';

const ROOT_IDS = ['root', 'portal', 'imagePortal'];

const addLink = (rel: string, href: string) => {
  const link = document.createElement('link');

  link.rel = rel;
  link.href = href;
  link.crossOrigin = 'anonymous';
  document.head.append(link);

  return link;
};

const waitForStyle = (link: HTMLLinkElement) =>
  new Promise<void>((resolve) => {
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
  });

const mount = async (entry: TBundledClientEntry) => {
  for (const tag of document.querySelectorAll(
    'link[rel="stylesheet"], link[rel="modulepreload"], script[src]'
  )) {
    tag.remove();
  }

  document.body.replaceChildren(
    ...ROOT_IDS.map((id) => {
      const element = document.createElement('div');
      element.id = id;
      return element;
    })
  );

  for (const href of [...entry.scripts, ...entry.preloads]) {
    addLink('modulepreload', href);
  }

  await Promise.all(
    entry.styles.map((href) => waitForStyle(addLink('stylesheet', href)))
  );

  for (const src of entry.scripts) {
    const script = document.createElement('script');

    script.type = 'module';
    script.crossOrigin = 'anonymous';
    script.src = src;
    document.body.append(script);
  }
};

// Runs before the page's own scripts, which the main process blocks.
const installBundledClient = (entry: TBundledClientEntry) => {
  const start = () => {
    document.documentElement.dataset.vibekordClient = entry.baseUrl;
    void mount(entry);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
};

export { installBundledClient };
