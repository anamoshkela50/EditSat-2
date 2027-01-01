import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

declare const __APP_BUILD_ID__: string | undefined;

const VERSION_CHECK_INTERVAL_MS = 2 * 60 * 1000; // Every 2 minutes
const SW_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Every 5 minutes

interface VersionPayload {
  version?: string;
  builtAt?: string;
}

async function fetchRemoteVersion(): Promise<string | null> {
  const ts = Date.now();
  const endpoints = [`/api/app-version?t=${ts}`, `/version.json?t=${ts}`];
  for (const url of endpoints) {
    try {
      const resp = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!resp.ok) continue;
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) continue;
      const data = (await resp.json()) as VersionPayload;
      if (typeof data?.version === 'string' && data.version.trim()) {
        return data.version.trim();
      }
    } catch {
      // Ignore network/offline errors cleanly
    }
  }
  return null;
}

export const AppUpdateBanner: React.FC = () => {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);

  const initialVersionRef = useRef<string | null>(
    import.meta.env.PROD && typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
      ? __APP_BUILD_ID__.trim()
      : null
  );
  const latestSeenVersionRef = useRef<string | null>(null);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const isMountedRef = useRef(true);

  const triggerBanner = useCallback((remoteVersion?: string) => {
    if (!isMountedRef.current) return;
    if (remoteVersion && remoteVersion !== latestSeenVersionRef.current) {
      latestSeenVersionRef.current = remoteVersion;
      setDismissed(false);
    }
    setUpdateAvailable(true);
  }, []);

  const checkVersion = useCallback(async () => {
    const remote = await fetchRemoteVersion();
    if (!remote || !isMountedRef.current) return;

    if (!initialVersionRef.current) {
      initialVersionRef.current = remote;
      return;
    }

    if (remote !== initialVersionRef.current) {
      triggerBanner(remote);
    }
  }, [triggerBanner]);

  useEffect(() => {
    isMountedRef.current = true;

    let swInterval: number | undefined;
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        if (import.meta.env.PROD) {
          const updateSW = registerSW({
            immediate: true,
            onNeedRefresh() {
              triggerBanner();
            },
            onRegisteredSW(_swUrl, registration) {
              if (!registration) return;
              swInterval = window.setInterval(() => {
                registration.update().catch(() => {});
              }, SW_CHECK_INTERVAL_MS);
            },
          });
          updateSwRef.current = updateSW;
        } else {
          // Ensure dev preview never serves a stale production service worker
          navigator.serviceWorker
            .getRegistrations()
            .then((regs) => {
              for (const reg of regs) reg.unregister().catch(() => {});
            })
            .catch(() => {});
        }
      } catch {
        // Ignore SW errors inside restricted frames
      }
    }

    const startupTimer = window.setTimeout(() => {
      void checkVersion();
    }, 3500);

    const versionInterval = window.setInterval(() => {
      void checkVersion();
    }, VERSION_CHECK_INTERVAL_MS);

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void checkVersion();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    return () => {
      isMountedRef.current = false;
      window.clearTimeout(startupTimer);
      window.clearInterval(versionInterval);
      if (swInterval !== undefined) window.clearInterval(swInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, [checkVersion, triggerBanner]);

  const handleApplyUpdate = async () => {
    if (updating) return;
    setUpdating(true);

    try {
      // 1. Activate waiting service worker if present
      if (updateSwRef.current) {
        await Promise.race([
          updateSwRef.current(false).catch(() => {}),
          new Promise((resolve) => window.setTimeout(resolve, 1800)),
        ]);
      }

      // 2. Clear stale CacheStorage assets (preserves localStorage/sessionStorage & login state!)
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
      }
    } catch {
      // Always proceed smoothly to reload even if cache clearing is blocked
    }

    // 3. Smooth in-app reload keeping the exact current page, tab, and active session
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('_u', String(Date.now()));
    window.location.replace(nextUrl.toString());
  };

  if (!updateAvailable || dismissed) return null;

  return (
    <div
      dir="rtl"
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 z-[120] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 rounded-2xl border border-blue-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-md dark:border-blue-500/40 dark:bg-slate-900/95"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 dark:text-slate-50">
            يوجد تحديث جديد للتطبيق
          </p>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            حدّث الآن داخلياً للحصول على آخر التحسينات بدون تسجيل خروج.
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleApplyUpdate()}
              disabled={updating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-70"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${updating ? 'animate-spin' : ''}`} />
              {updating ? 'جارٍ التحديث...' : 'تحديث الآن'}
            </button>
            {!updating && (
              <button
                type="button"
                onClick={() => setDismissed(true)}
                className="rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                لاحقاً
              </button>
            )}
          </div>
        </div>
        {!updating && (
          <button
            type="button"
            aria-label="إغلاق إشعار التحديث"
            onClick={() => setDismissed(true)}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
};
