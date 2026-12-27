type TKeyboardLock = {
  lock: (codes: string[]) => Promise<void>;
  unlock: () => void;
};

const ESCAPE_HOLD_MS = 700;
const activeDocuments = new WeakSet<Document>();

/**
 * Locks the pointer to a plugin element. Call directly from a click handler.
 * Pass the fullscreen container itself to also leave its fullscreen on Escape.
 * Returns a release function for plugin controls and component cleanup.
 */
const captureMouse = (element: HTMLElement): Promise<() => void> => {
  const doc = element.ownerDocument;
  const view = doc.defaultView;
  if (
    !view ||
    !element.isConnected ||
    doc.pointerLockElement ||
    activeDocuments.has(doc)
  ) {
    return Promise.reject(new Error('Pointer lock is unavailable'));
  }

  activeDocuments.add(doc);
  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    const keyboard = (
      view.navigator as Navigator & { keyboard?: TKeyboardLock }
    ).keyboard;
    const fullscreen = doc.fullscreenElement === element;
    let captured = false;
    let escapeTimer: number | undefined;

    const cancelEscape = () => {
      view.clearTimeout(escapeTimer);
      escapeTimer = undefined;
    };

    const release = () => {
      if (listeners.signal.aborted) return;
      listeners.abort();
      activeDocuments.delete(doc);
      cancelEscape();
      if (captured && fullscreen) keyboard?.unlock();
      if (captured && doc.pointerLockElement === element) doc.exitPointerLock();
    };

    const exit = () => {
      release();
      if (fullscreen && doc.fullscreenElement === element) {
        doc.exitFullscreen().catch(() => undefined);
      }
    };

    const fail = (error: unknown) => {
      release();
      reject(error);
    };

    doc.addEventListener(
      'pointerlockchange',
      () => {
        if (doc.pointerLockElement !== element) {
          if (captured) exit();
          return;
        }

        if (captured) return;
        captured = true;
        if (
          !element.isConnected ||
          (fullscreen && doc.fullscreenElement !== element)
        ) {
          fail(new Error('Plugin surface is no longer active'));
          return;
        }
        if (fullscreen) keyboard?.lock(['Escape']).catch(() => undefined);
        resolve(release);
      },
      options
    );

    doc.addEventListener(
      'pointerlockerror',
      () => {
        if (!captured) fail(new Error('Could not lock the pointer'));
      },
      options
    );

    view.addEventListener(
      'keydown',
      (event) => {
        if (!captured || event.code !== 'Escape') return;
        event.stopImmediatePropagation();
        if (event.repeat || escapeTimer !== undefined) return;
        escapeTimer = view.setTimeout(exit, ESCAPE_HOLD_MS);
      },
      options
    );

    view.addEventListener(
      'keyup',
      (event) => {
        if (event.code === 'Escape') cancelEscape();
      },
      options
    );

    if (fullscreen) {
      doc.addEventListener(
        'fullscreenchange',
        () => {
          if (captured && doc.fullscreenElement !== element) release();
        },
        options
      );
    }

    view.addEventListener('blur', cancelEscape, options);

    try {
      // older browsers report the result only through pointer lock events.
      const request = element.requestPointerLock();
      request?.catch(fail);
    } catch (error) {
      fail(error);
    }
  });
};

export { captureMouse };
