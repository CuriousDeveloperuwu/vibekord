import {
  createDiagnosticEvent,
  diagnosticPrefix,
  type TDiagnosticEvent,
  type TDiagnosticLevel
} from '@sharkord/shared';

const MAX_EVENTS = 1000;
const events: TDiagnosticEvent[] = [];

export const recordBrowserDiagnostic = (
  level: TDiagnosticLevel,
  event: string,
  data?: unknown
) => {
  try {
    const record = createDiagnosticEvent('browser', level, event, data);
    if (!record) return;
    if (events.length === MAX_EVENTS) events.shift();
    events.push(record);
    // the desktop listens to this narrow protocol, not arbitrary page logs.
    // standalone web keeps the same bounded report in memory.
    if (typeof window !== 'undefined')
      console.info(diagnosticPrefix + JSON.stringify(record));
  } catch {
    // diagnostics must never interfere with a media operation
  }
};

export const clearBrowserDiagnosticReport = () => {
  events.length = 0;
};

const browserInfo = () => {
  if (typeof navigator === 'undefined') return {};
  const agent = navigator.userAgent;
  const match = /(?:Firefox|Chrome|Chromium|Version)\/(\d{1,4})/.exec(agent);
  let browser = 'other';
  if (/Firefox\//.test(agent)) browser = 'firefox';
  else if (/(Chrome|Chromium)\//.test(agent)) browser = 'chromium';
  else if (/Safari\//.test(agent)) browser = 'webkit';
  let platform = 'other';
  if (/Android/.test(agent)) platform = 'android';
  else if (/Windows/.test(agent)) platform = 'win32';
  else if (/(iPhone|iPad)/.test(agent)) platform = 'ios';
  else if (/Macintosh/.test(agent)) platform = 'darwin';
  else if (/Linux/.test(agent)) platform = 'linux';
  return { browser, major: match ? Number(match[1]) : undefined, platform };
};

export const getBrowserDiagnosticReport = () => ({
  version: 1,
  capturedAt: Date.now(),
  ...browserInfo(),
  events: [...events]
});

export const initializeBrowserDiagnostics = () => {
  window.addEventListener('error', (event) => {
    recordBrowserDiagnostic('error', 'page unhandled error', {
      errorName: event.error instanceof Error ? event.error.name : undefined
    });
  });
  window.addEventListener('unhandledrejection', (event) => {
    recordBrowserDiagnostic('error', 'page unhandled rejection', {
      errorName: event.reason instanceof Error ? event.reason.name : undefined
    });
  });
};
