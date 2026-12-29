import type {
  TDesktopApi,
  TPerformanceOverlayApi,
  TShareServiceApi
} from '../shared/types';

declare global {
  interface Window {
    desktop: TDesktopApi;
    performanceOverlay: TPerformanceOverlayApi;
    shareService: TShareServiceApi;
  }
}
