import { doc, onSnapshot } from 'firebase/firestore';
import { CheckCircle2, Download, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { isNativeCapacitorRuntime } from '../lib/apiBridge';
import { isStandaloneApkMode } from '../lib/localApkAuth';
import {
  APP_VERSION,
  compareVersions,
  isSafeHttpUrl,
  normalizeVersion,
} from '../lib/appVersion';
import { db } from '../lib/firebase';
import type { AppUpdateNotice } from '../types';

declare const __APP_BUILD_ID__: string | undefined;

const VERSION_CHECK_INTERVAL_MS = 2 * 60 * 1000; // Every 2 minutes
const SW_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Every 5 minutes
const LS_DISMISSED_UPDATE_KEY = 'editsat_dismissed_update_version_v1';
const LS_LAST_SEEN_VERSION_KEY = 'editsat_last_seen_app_version_v1';
const LS_LAST_SEEN_BUILD_ID_KEY = 'editsat_last_seen_build_id_v1';

interface VersionPayload {
  version?: string;
  builtAt?: string;
}

function readDismissedVersion(): string {
  try {
    return localStorage.getItem(LS_DISMISSED_UPDATE_KEY) || '';
  } catch {
    return '';
  }
}

function saveDismissedVersion(version: string): void {
  try {
    localStorage.setItem(LS_DISMISSED_UPDATE_KEY, normalizeVersion(version));
  } catch {
    // ignore storage errors
  }
}

function readLastSeenVersion(): string {
  try {
    return localStorage.getItem(LS_LAST_SEEN_VERSION_KEY) || '';
  } catch {
    return '';
  }
}

function saveLastSeenVersion(version: string): void {
  try {
    localStorage.setItem(LS_LAST_SEEN_VERSION_KEY, normalizeVersion(version));
  } catch {
    // ignore storage errors
  }
}

function readLastSeenBuildId(): string {
  try {
    return localStorage.getItem(LS_LAST_SEEN_BUILD_ID_KEY) || '';
  } catch {
    return '';
  }
}

function saveLastSeenBuildId(buildId: string): void {
  try {
    localStorage.setItem(LS_LAST_SEEN_BUILD_ID_KEY, buildId.trim());
  } catch {
    // ignore storage errors
  }
}

function parseNoticePayload(raw: unknown): AppUpdateNotice | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const latestVersion =
    typeof obj.latestVersion === 'string' ? normalizeVersion(obj.latestVersion) : '';
  if (!latestVersion) return null;
  const downloadUrl =
    typeof obj.downloadUrl === 'string' && isSafeHttpUrl(obj.downloadUrl)
      ? obj.downloadUrl.trim()
      : '';
  return {
    enabled: Boolean(obj.enabled),
    latestVersion,
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : 'يتوفر تحديث جديد لتطبيق EditSat',
    changelog: typeof obj.changelog === 'string' ? obj.changelog.trim() : '',
    downloadUrl,
    required: Boolean(obj.required),
    publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt : '',
  };
}

function pickNewerNotice(a: AppUpdateNotice | null, b: AppUpdateNotice | null): AppUpdateNotice | null {
  const validA = a && a.enabled ? a : null;
  const validB = b && b.enabled ? b : null;
  if (validA && validB) {
    const cmp = compareVersions(validA.latestVersion, validB.latestVersion);
    if (cmp > 0) return validA;
    if (cmp < 0) return validB;
    const tA = Date.parse(validA.publishedAt || '') || 0;
    const tB = Date.parse(validB.publishedAt || '') || 0;
    return tA >= tB ? validA : validB;
  }
  return validA || validB || null;
}

async function fetchServerAppUpdate(): Promise<AppUpdateNotice | null> {
  if (isStandaloneApkMode()) return null;
  try {
    const resp = await fetch(`/api/app-update?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!resp.ok) return null;
    const ct = resp.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    const data = await resp.json();
    return parseNoticePayload(data);
  } catch {
    return null;
  }
}

async function fetchRemoteBuildVersion(): Promise<string | null> {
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
  // 1) Owner-broadcast Release / APK Update Notice (Server + Firestore real-time)
  const [serverNotice, setServerNotice] = useState<AppUpdateNotice | null>(null);
  const [firestoreNotice, setFirestoreNotice] = useState<AppUpdateNotice | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string>(() => readDismissedVersion());

  // 2) Web PWA Service Worker / Bundle Refresh Banner
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);
  const [pwaDismissed, setPwaDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [showJustUpdated, setShowJustUpdated] = useState(false);

  const initialVersionRef = useRef<string | null>(
    import.meta.env.PROD && typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
      ? __APP_BUILD_ID__.trim()
      : null
  );
  const latestSeenBuildRef = useRef<string | null>(null);
  const updateSwRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const isMountedRef = useRef(true);
  const isNative = useMemo(() => isNativeCapacitorRuntime(), []);

  const triggerPwaBanner = useCallback((remoteVersion?: string) => {
    if (!isMountedRef.current || isNative) return;
    if (remoteVersion && remoteVersion !== latestSeenBuildRef.current) {
      latestSeenBuildRef.current = remoteVersion;
      setPwaDismissed(false);
    }
    setPwaUpdateAvailable(true);
  }, [isNative]);

  const checkAllUpdates = useCallback(async () => {
    const notice = await fetchServerAppUpdate();
    if (isMountedRef.current && notice) {
      setServerNotice(notice);
    }

    if (!isNative) {
      const remoteBuild = await fetchRemoteBuildVersion();
      if (!remoteBuild || !isMountedRef.current) return;
      if (!initialVersionRef.current) {
        initialVersionRef.current = remoteBuild;
        return;
      }
      if (remoteBuild !== initialVersionRef.current) {
        triggerPwaBanner(remoteBuild);
      }
    }
  }, [isNative, triggerPwaBanner]);

  // Real-time Firestore listener so installed APKs & web users get instant broadcasts from Owner Panel
  useEffect(() => {
    let unsub: (() => void) | undefined;
    try {
      const ref = doc(db, 'appUpdates', 'latest');
      unsub = onSnapshot(
        ref,
        (snap) => {
          if (!isMountedRef.current) return;
          if (!snap.exists()) {
            setFirestoreNotice(null);
            return;
          }
          const parsed = parseNoticePayload(snap.data());
          setFirestoreNotice(parsed);
        },
        () => {
          // Silently ignore listener permission/offline errors; server polling continues
        }
      );
    } catch {
      // Ignore if Firestore is unavailable
    }
    return () => {
      if (unsub) unsub();
    };
  }, []);

  // Show a one-time confirmation message when the user opens a newly updated version or APK build
  useEffect(() => {
    const prevVersion = readLastSeenVersion();
    const prevBuildId = readLastSeenBuildId();
    const currentBuildId =
      import.meta.env.PROD && typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
        ? __APP_BUILD_ID__.trim()
        : '';

    const versionIncreased = Boolean(prevVersion && compareVersions(APP_VERSION, prevVersion) > 0);
    const buildChanged = Boolean(prevBuildId && currentBuildId && currentBuildId !== prevBuildId);

    saveLastSeenVersion(APP_VERSION);
    if (currentBuildId) {
      saveLastSeenBuildId(currentBuildId);
    }

    if (!versionIncreased && !buildChanged) return;
    setShowJustUpdated(true);
    const hideTimer = window.setTimeout(() => {
      setShowJustUpdated(false);
    }, 9000);
    return () => window.clearTimeout(hideTimer);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;

    let swInterval: number | undefined;
    if (!isNative && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        if (import.meta.env.PROD) {
          const updateSW = registerSW({
            immediate: true,
            onNeedRefresh() {
              triggerPwaBanner();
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

    // Immediate startup check (works on APK launch & web open)
    const startupTimer = window.setTimeout(() => {
      void checkAllUpdates();
    }, 1200);

    const interval = window.setInterval(() => {
      void checkAllUpdates();
    }, VERSION_CHECK_INTERVAL_MS);

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void checkAllUpdates();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    return () => {
      isMountedRef.current = false;
      window.clearTimeout(startupTimer);
      window.clearInterval(interval);
      if (swInterval !== undefined) window.clearInterval(swInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, [checkAllUpdates, isNative, triggerPwaBanner]);

  const activeReleaseNotice = useMemo(() => {
    const picked = pickNewerNotice(serverNotice, firestoreNotice);
    if (!picked || !picked.enabled) return null;
    if (compareVersions(picked.latestVersion, APP_VERSION) <= 0) return null;
    return picked;
  }, [serverNotice, firestoreNotice]);

  const showReleaseModal = Boolean(
    activeReleaseNotice &&
      (activeReleaseNotice.required || dismissedVersion !== activeReleaseNotice.latestVersion)
  );

  // Block Escape key when mandatory update is active
  useEffect(() => {
    if (!showReleaseModal || !activeReleaseNotice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeReleaseNotice.required) {
        saveDismissedVersion(activeReleaseNotice.latestVersion);
        setDismissedVersion(activeReleaseNotice.latestVersion);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showReleaseModal, activeReleaseNotice]);

  const handleDismissOptional = () => {
    if (!activeReleaseNotice || activeReleaseNotice.required) return;
    saveDismissedVersion(activeReleaseNotice.latestVersion);
    setDismissedVersion(activeReleaseNotice.latestVersion);
  };

  const handleApplyWebRefresh = async () => {
    if (updating) return;
    setUpdating(true);
    try {
      if (updateSwRef.current) {
        await Promise.race([
          updateSwRef.current(false).catch(() => {}),
          new Promise((resolve) => window.setTimeout(resolve, 1800)),
        ]);
      }
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)));
      }
    } catch {
      // Always proceed smoothly to reload even if cache clearing is blocked
    }
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('_u', String(Date.now()));
    window.location.replace(nextUrl.toString());
  };

  if (showReleaseModal && activeReleaseNotice) {
    const changelogLines = activeReleaseNotice.changelog
      .split('\n')
      .map((l) => l.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);
    const hasDownloadLink = Boolean(
      activeReleaseNotice.downloadUrl && isSafeHttpUrl(activeReleaseNotice.downloadUrl)
    );

    return (
      <div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-update-modal-title"
        className={`fixed inset-0 z-[200] flex items-center justify-center p-4 ${
          activeReleaseNotice.required ? 'bg-slate-950/85 backdrop-blur-md' : 'bg-black/60 backdrop-blur-sm'
        }`}
        onClick={() => {
          if (!activeReleaseNotice.required) handleDismissOptional();
        }}
      >
        <div
          className="w-full max-w-md rounded-3xl border border-[var(--sat-border)] bg-[var(--sat-surface)] text-[var(--sat-text)] shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Branded Header */}
          <div
            className={`p-5 flex items-start justify-between gap-3 ${
              activeReleaseNotice.required
                ? 'bg-gradient-to-l from-red-600 to-rose-700 text-white'
                : 'bg-gradient-to-l from-[#0B57D0] to-[#1D4ED8] text-white'
            }`}
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                {activeReleaseNotice.required ? (
                  <ShieldAlert className="w-6 h-6 text-white" />
                ) : (
                  <Sparkles className="w-6 h-6 text-white" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold opacity-90">
                  {activeReleaseNotice.required ? 'تحديث إجباري للمتابعة' : 'تحديث اختياري جديد'}
                </div>
                <h2 id="app-update-modal-title" className="text-base sm:text-lg font-extrabold leading-snug mt-0.5">
                  {activeReleaseNotice.title}
                </h2>
              </div>
            </div>
            {!activeReleaseNotice.required && (
              <button
                type="button"
                aria-label="إغلاق"
                onClick={handleDismissOptional}
                className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            )}
          </div>

          <div className="p-5 space-y-4">
            {/* Version Comparison Row */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] p-3 text-center">
                <div className="text-[11px] font-semibold text-[var(--sat-text-muted)]">الإصدار الحالي</div>
                <div dir="ltr" className="font-mono-data text-base font-extrabold mt-0.5">
                  v{APP_VERSION}
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--sat-primary)]/35 bg-[var(--sat-primary-soft)] p-3 text-center">
                <div className="text-[11px] font-bold sat-text-primary">الإصدار الجديد</div>
                <div dir="ltr" className="font-mono-data text-base font-extrabold sat-text-primary mt-0.5">
                  v{activeReleaseNotice.latestVersion}
                </div>
              </div>
            </div>

            {/* Changelog */}
            {changelogLines.length > 0 && (
              <div className="rounded-2xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/60 p-3.5">
                <ul className="space-y-1.5 text-sm leading-relaxed text-[var(--sat-text)] max-h-40 overflow-y-auto pr-1">
                  {changelogLines.map((line, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[var(--sat-primary)] shrink-0" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center gap-2.5 pt-1">
              {hasDownloadLink ? (
                <a
                  href={activeReleaseNotice.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex-1 min-h-[46px] px-4 rounded-xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition hover:brightness-95 active:scale-[0.99] ${
                    activeReleaseNotice.required
                      ? 'bg-red-600 text-white'
                      : 'sat-btn-primary'
                  }`}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>تحديث الآن</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleApplyWebRefresh()}
                  disabled={updating}
                  className={`flex-1 min-h-[46px] px-4 rounded-xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition hover:brightness-95 active:scale-[0.99] disabled:opacity-70 cursor-pointer ${
                    activeReleaseNotice.required
                      ? 'bg-red-600 text-white'
                      : 'sat-btn-primary'
                  }`}
                >
                  <RefreshCw className={`w-4 h-4 shrink-0 ${updating ? 'animate-spin' : ''}`} />
                  <span>{updating ? 'جارٍ التحديث...' : 'تحديث الآن'}</span>
                </button>
              )}

              {!activeReleaseNotice.required && (
                <button
                  type="button"
                  onClick={handleDismissOptional}
                  className="min-h-[46px] px-4 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-bold text-[var(--sat-text)] hover:brightness-95 transition cursor-pointer"
                >
                  لاحقاً
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Subtle one-time confirmation banner after upgrading to a newer version
  const shouldShowJustUpdated = showJustUpdated && !showReleaseModal;
  const shouldShowPwaBanner = pwaUpdateAvailable && !pwaDismissed && !isNative;

  if (!shouldShowPwaBanner && !shouldShowJustUpdated) return null;

  if (shouldShowJustUpdated && !shouldShowPwaBanner) {
    return (
      <div
        dir="rtl"
        role="status"
        aria-live="polite"
        className="fixed top-3 left-1/2 z-[120] w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 rounded-2xl border border-emerald-200 bg-white/95 px-4 py-3 shadow-xl backdrop-blur-md dark:border-emerald-500/40 dark:bg-slate-900/95"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <p className="min-w-0 flex-1 text-sm font-bold text-slate-900 dark:text-slate-50">
            تم تحديث التطبيق{' '}
            <span dir="ltr" className="font-mono-data text-emerald-700 dark:text-emerald-400">
              v{APP_VERSION}
            </span>
          </p>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={() => setShowJustUpdated(false)}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 z-[120] w-[calc(100%-1.5rem)] max-w-sm -translate-x-1/2 rounded-2xl border border-blue-200 bg-white/95 p-3.5 shadow-xl backdrop-blur-md dark:border-blue-500/40 dark:bg-slate-900/95"
    >
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 dark:text-slate-50">
            تم تحديث التطبيق
          </p>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleApplyWebRefresh()}
              disabled={updating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-70 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${updating ? 'animate-spin' : ''}`} />
              {updating ? 'جارٍ التحديث...' : 'تحديث الآن'}
            </button>
            {!updating && (
              <button
                type="button"
                onClick={() => setPwaDismissed(true)}
                className="rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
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
            onClick={() => setPwaDismissed(true)}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
};
