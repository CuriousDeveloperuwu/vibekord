const getFrameDocument = (frame: HTMLIFrameElement) => {
  try {
    return frame.contentDocument;
  } catch {
    return null;
  }
};

// Mutes everything that plays or starts to play inside the element. The returned function
// unmutes it again, except for what the page had muted itself. Sandboxed frames and Web
// Audio cannot be reached from here, a plugin handles those with usePageVisible.
const muteMedia = (root: HTMLElement) => {
  const muted = new Set<HTMLMediaElement>();
  const cleanups: (() => void)[] = [];
  const watched = new WeakSet<Node>();

  const mute = (media: HTMLMediaElement) => {
    if (media.muted) return;

    media.muted = true;
    muted.add(media);
  };

  const watch = (node: HTMLElement | Document) => {
    if (watched.has(node)) return;

    watched.add(node);

    const scan = () => {
      node.querySelectorAll<HTMLMediaElement>('audio, video').forEach(mute);
      node.querySelectorAll('iframe').forEach((frame) => {
        const content = getFrameDocument(frame);

        if (content) watch(content);
      });
    };
    const observer = new MutationObserver(scan);

    observer.observe(node, { childList: true, subtree: true });
    // load does not bubble: a frame that finished loading has a new document
    node.addEventListener('load', scan, true);
    node.addEventListener('play', scan, true);
    cleanups.push(() => {
      observer.disconnect();
      node.removeEventListener('load', scan, true);
      node.removeEventListener('play', scan, true);
    });
    scan();
  };

  watch(root);

  return () => {
    cleanups.forEach((cleanup) => cleanup());
    muted.forEach((media) => {
      media.muted = false;
    });
  };
};

export { muteMedia };
