const HIDE_DELAY_MS = 500;

type TVisibility = {
  intersecting: boolean;
  documentHidden: boolean;
  canObservePictureInPicture: boolean;
  pictureInPicture: boolean;
  inFullscreen: boolean;
};

const shouldShowStream = ({
  intersecting,
  documentHidden,
  canObservePictureInPicture,
  pictureInPicture,
  inFullscreen
}: TVisibility) =>
  pictureInPicture ||
  (intersecting &&
    inFullscreen &&
    (!documentHidden || !canObservePictureInPicture));

const observeStreamVisibility = (
  element: HTMLVideoElement,
  onChange: (visible: boolean) => void
) => {
  const doc = element.ownerDocument;
  const canObservePictureInPicture = 'pictureInPictureElement' in doc;
  // the observer of another window never reports an element in the voice popout
  const Observer =
    doc.defaultView?.IntersectionObserver ?? globalThis.IntersectionObserver;
  let intersecting = !Observer;
  let shown = false;
  let disposed = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const publish = (visible: boolean) => {
    if (shown === visible) return;
    shown = visible;
    onChange(visible);
  };

  const update = () => {
    if (disposed) return;
    const fullscreen = doc.fullscreenElement;
    const visible = shouldShowStream({
      intersecting,
      documentHidden: doc.visibilityState === 'hidden',
      canObservePictureInPicture,
      pictureInPicture: doc.pictureInPictureElement === element,
      inFullscreen: !fullscreen || fullscreen.contains(element)
    });

    if (visible) {
      clearTimeout(hideTimer);
      hideTimer = undefined;
      publish(true);
    } else if (shown && hideTimer === undefined) {
      // Do not keep postponing the pause on repeated hidden notifications.
      hideTimer = setTimeout(() => {
        hideTimer = undefined;
        if (!disposed) publish(false);
      }, HIDE_DELAY_MS);
    }
  };

  let observer: IntersectionObserver | undefined;
  if (Observer) {
    observer = new Observer((entries) => {
      for (const entry of entries) {
        if (entry.target === element) intersecting = entry.isIntersecting;
      }
      update();
    });
    observer.observe(element);
  }

  doc.addEventListener('visibilitychange', update);
  doc.addEventListener('fullscreenchange', update);
  element.addEventListener('enterpictureinpicture', update);
  element.addEventListener('leavepictureinpicture', update);
  update();

  return () => {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    clearTimeout(hideTimer);
    doc.removeEventListener('visibilitychange', update);
    doc.removeEventListener('fullscreenchange', update);
    element.removeEventListener('enterpictureinpicture', update);
    element.removeEventListener('leavepictureinpicture', update);
    publish(false);
  };
};

export { observeStreamVisibility, shouldShowStream };
