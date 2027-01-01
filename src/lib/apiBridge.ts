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
  if (!configured || !/^https:\/\//i.test(configured)) {
    return '';
  }
  // Never route native APK traffic to non-public AI Studio preview/dev hosts that fail DNS externally
  try {
    const host = new URL(configured).hostname.toLowerCase();
    if (host.startsWith('ais-pre-') || host.startsWith('ais-dev-')) {
      return '';
    }
  } catch {
    return '';
  }
  return configured.replace(/\/+$/, '');
}

export function isNativeApiConfigured(): boolean {
  if (!isNativeCapacitorRuntime()) return true;
  return Boolean(getNativeApiBaseUrl());
}

let bridgeInstalled = false;

/**
 * Inside the packaged Capacitor Android APK, the WebView serves static files from
 * https://localhost (with no local Express server). This bridge transparently
 * forwards relative /api/* requests to the published HTTPS backend configured via
 * VITE_API_BASE_URL during build time.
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
    if (!baseUrl) {
      const isApiString = typeof input === 'string' && input.startsWith('/api/');
      const isApiUrl =
        input instanceof URL &&
        input.origin === window.location.origin &&
        input.pathname.startsWith('/api/');
      const isApiReq =
        typeof Request !== 'undefined' &&
        input instanceof Request &&
        (() => {
          try {
            const p = new URL(input.url);
            return p.origin === window.location.origin && p.pathname.startsWith('/api/');
          } catch {
            return false;
          }
        })();

      if (isApiString || isApiUrl || isApiReq) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error:
                'لم يتم ضبط رابط الخادم المنشور (VITE_API_BASE_URL) في هذه النسخة. يرجى نشر الخادم وتحديث الرابط ثم إعادة بناء التطبيق.',
              code: 'API_BASE_URL_MISSING',
            }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            }
          )
        );
      }
      return originalFetch(input, init);
    }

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
