// The voice popout is a window of its own, with its own classes and observers. While the
// main window is minimized, only those of the popout still run.
export const getOwnerWindow = (element: Element) =>
  element.ownerDocument.defaultView ?? window;

// instanceof is false for everything from another window
export const isElement = (target: EventTarget | null): target is Element =>
  !!target && 'closest' in target;
