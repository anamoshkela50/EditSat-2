const LS_CUSTOM_API_BASE_URL = 'editsat_live_api_url_v1';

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

export function validateLiveServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    // Block temporary AI Studio preview/dev hosts that fail DNS outside AI Studio
    if (host.startsWith('ais-pre-') || host.startsWith('ais-dev-')) {
      return '';
    }
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getNativeApiBaseUrl(): string {
  // 1) Prefer build-time VITE_API_BASE_URL from GitHub Actions / environment
  const configured =
    typeof import.meta.env.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL.trim()
      : '';
  const validEnv = validateLiveServerUrl(configured);
  if (validEnv) return validEnv;

  // 2) Fallback to owner-saved published HTTPS server URL (avoids rebuilding APK just to change URL)
  try {
    const saved = localStorage.getItem(LS_CUSTOM_API_BASE_URL) || '';
    const validSaved = validateLiveServerUrl(saved);
    if (validSaved) return validSaved;
  } catch {
    // ignore storage errors
  }

  return '';
}

export function saveNativeApiBaseUrl(rawUrl: string): boolean {
  const valid = validateLiveServerUrl(rawUrl);
  if (!valid) return false;
  try {
    localStorage.setItem(LS_CUSTOM_API_BASE_URL, valid);
    return true;
  } catch {
    return false;
  }
}

export function clearNativeApiBaseUrl(): void {
  try {
    localStorage.removeItem(LS_CUSTOM_API_BASE_URL);
  } catch {
    // ignore
  }
}

export function isNativeApiConfigured(): boolean {
  if (!isNativeCapacitorRuntime()) return true;
  return Boolean(getNativeApiBaseUrl());
}

let bridgeInstalled = false;

/**
 * Inside the packaged Capacitor Android APK, the WebView serves static files from
 * https://localhost (with no local Express server). This bridge dynamically
 * forwards relative /api/* requests to the published HTTPS backend configured via
 * VITE_API_BASE_URL or saved once by the owner inside the app.
 */
export function installNativeApiBridge(): void {
  if (bridgeInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  if (!isNativeCapacitorRuntime()) {
    return;
  }
  bridgeInstalled = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const baseUrl = getNativeApiBaseUrl();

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
                'هذه الميزة السحابية تتطلب ربط التطبيق برابط خادم عام (HTTPS) من خيار «ربط خادم (اختياري)» في دخول المالك.',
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
