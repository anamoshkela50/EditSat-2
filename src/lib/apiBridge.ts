const DEFAULT_LIVE_API_BASE_URL =
  'https://ais-pre-u6tc7hsm72cn2zv3n4rlx7-779456208092.europe-west3.run.app';

type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
};

export function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
  if (cap?.isNativePlatform?.() === true) return true;
  if (window.location.protocol === 'capacitor:') return true;
  return false;
}

export function getNativeApiBaseUrl(): string {
  const configured =
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL.trim()
      : '';
  const base = configured && /^https:\/\//i.test(configured) ? configured : DEFAULT_LIVE_API_BASE_URL;
  return base.replace(/\/+$/, '');
}

let bridgeInstalled = false;

/**
 * Inside the packaged Capacitor Android APK, the WebView serves static files from
 * https://localhost (with no local Express server). This bridge transparently
 * forwards relative /api/* requests to the live deployed server so owner login,
 * access codes, AI search, and cloud sync work identically to the web app.
 */
export function installNativeApiBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  if (!isNativeCapacitorRuntime()) {
    return;
  }
  bridgeInstalled = true;

  const baseUrl = getNativeApiBaseUrl();
  const originalFetch = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      if (typeof input === 'string') {
        if (input.startsWith('/api/')) {
          return originalFetch(`${baseUrl}${input}`, init);
        }
        return originalFetch(input, init);
      }

      if (input instanceof URL) {
        if (input.origin === window.location.origin && input.pathname.startsWith('/api/')) {
          return originalFetch(`${baseUrl}${input.pathname}${input.search}`, init);
        }
        return originalFetch(input, init);
      }

      if (typeof Request !== 'undefined' && input instanceof Request) {
        const parsed = new URL(input.url);
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')) {
          const targetUrl = `${baseUrl}${parsed.pathname}${parsed.search}`;
          const clonedReq = new Request(targetUrl, input);
          return originalFetch(clonedReq, init);
        }
      }
    } catch {
      // Fall through to original fetch if URL parsing fails
    }

    return originalFetch(input, init);
  };
}
