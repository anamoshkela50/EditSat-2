import { registerPlugin } from '@capacitor/core';
import { doc, onSnapshot } from 'firebase/firestore';
import { CheckCircle2, Download, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { isNativeCapacitorRuntime } from '../lib/apiBridge';

interface ExternalLinkPluginInterface {
  openUrl(options: { url: string }): Promise<{ opened: boolean }>;
}

const ExternalLinkPlugin = registerPlugin<ExternalLinkPluginInterface>('ExternalLink');
import { isStandaloneApkMode } from '../lib/localApkAuth';
import {
  APP_BUILD_NUMBER,
  APP_VERSION,
  APP_VERSION_CODE,
  compareVersions,
  isSafeHttpUrl,
  normalizeVersion,
} from '../lib/appVersion';
import { db } from '../lib/firebase';
import {
  setAppUpdateStatus,
  subscribeCheckForUpdates,
  subscribeOpenUpdateModal,
} from '../lib/updateStatusStore';
import type { AppUpdateNotice } from '../types';

declare const __APP_BUILD_ID__: string | undefined;

const GITHUB_REPO = 'anamoshkela50/EditSat-2';
const GITHUB_UPDATE_JSON_URL = `https://raw.githubusercontent.com/${GITHUB_REPO}/main/APK_DOWNLOAD/update.json`;
const GITHUB_JSDELIVR_UPDATE_URL = `https://cdn.jsdelivr.net/gh/${GITHUB_REPO}@main/APK_DOWNLOAD/update.json`;
const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const GITHUB_DEFAULT_APK_URL = `https://github.com/${GITHUB_REPO}/releases/download/latest/app-debug.apk`;

const VERSION_CHECK_INTERVAL_MS = 90 * 1000; // Every 90 seconds
const SW_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Every 5 minutes
const FETCH_TIMEOUT_MS = 6500;
const LS_LAST_SEEN_VERSION_KEY = 'editsat_last_seen_app_version_v1';
const LS_LAST_SEEN_BUILD_ID_KEY = 'editsat_last_seen_build_id_v1';

interface VersionPayload {
  version?: string;
  builtAt?: string;
}

interface RemoteNoticeWithCode extends AppUpdateNotice {
  versionCode?: number;
  buildId?: number;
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

function parsePositiveInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

function getNoticeBuildKey(notice: RemoteNoticeWithCode): string {
  return `${notice.latestVersion}#${notice.versionCode ?? 0}#${notice.buildId ?? 0}`;
}

function pickNewerNotice(
  a: RemoteNoticeWithCode | null,
  b: RemoteNoticeWithCode | null
): RemoteNoticeWithCode | null {
  const validA = a && a.enabled ? a : null;
  const validB = b && b.enabled ? b : null;
  if (validA && validB) {
    const cmp = compareVersions(validA.latestVersion, validB.latestVersion);
    if (cmp > 0) return validA;
    if (cmp < 0) return validB;
    const vcA = validA.versionCode ?? 0;
    const vcB = validB.versionCode ?? 0;
    if (vcA !== vcB) return vcA > vcB ? validA : validB;
    const bidA = validA.buildId ?? 0;
    const bidB = validB.buildId ?? 0;
    if (bidA !== bidB) return bidA > bidB ? validA : validB;
    const tA = Date.parse(validA.publishedAt || '') || 0;
    const tB = Date.parse(validB.publishedAt || '') || 0;
    return tA >= tB ? validA : validB;
  }
  return validA || validB || null;
}

async function fetchWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

function parseUpdateJsonPayload(raw: unknown): RemoteNoticeWithCode | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? normalizeVersion(obj.version) : '';
  if (!version) return null;
  const versionCode = parsePositiveInt(obj.versionCode);
  const buildId = parsePositiveInt(obj.buildId);
  const dl =
    typeof obj.downloadUrl === 'string' && isSafeHttpUrl(obj.downloadUrl)
      ? obj.downloadUrl.trim()
      : GITHUB_DEFAULT_APK_URL;
  return {
    enabled: true,
    latestVersion: version,
    versionCode,
    buildId,
    title: 'تحديث جديد متاح',
    changelog: '',
    downloadUrl: dl,
    required: Boolean(obj.required),
    publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt : '',
  };
}

async function fetchGitHubAppUpdate(): Promise<RemoteNoticeWithCode | null> {
  const ts = Date.now();
  // Query raw GitHub + Releases API in parallel (no custom headers to avoid CORS preflight)
  const rawPromise = (async (): Promise<RemoteNoticeWithCode | null> => {
    try {
      const resp = await fetchWithTimeout(`${GITHUB_UPDATE_JSON_URL}?t=${ts}`);
      if (!resp.ok) return null;
      return parseUpdateJsonPayload(await resp.json());
    } catch {
      return null;
    }
  })();

  const releaseApiPromise = (async (): Promise<RemoteNoticeWithCode | null> => {
    try {
      const resp = await fetchWithTimeout(`${GITHUB_LATEST_RELEASE_API}?t=${ts}`);
      if (!resp.ok) return null;
      const rel = (await resp.json()) as {
        name?: string;
        tag_name?: string;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string; updated_at?: string }>;
      };
      const matchSource = `${rel.name || ''} ${rel.tag_name || ''}`;
      const m = matchSource.match(/v?(\d+\.\d+(?:\.\d+)?)/i);
      const version = m ? normalizeVersion(m[1]) : '';
      const apkAsset = rel.assets?.find(
        (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk')
      );
      const dl =
        apkAsset?.browser_download_url && isSafeHttpUrl(apkAsset.browser_download_url)
          ? apkAsset.browser_download_url
          : GITHUB_DEFAULT_APK_URL;
      if (!version) return null;
      return {
        enabled: true,
        latestVersion: version,
        title: 'تحديث جديد متاح',
        changelog: '',
        downloadUrl: dl,
        required: false,
        publishedAt: apkAsset?.updated_at || rel.published_at || '',
      };
    } catch {
      return null;
    }
  })();

  const [rawNotice, apiNotice] = await Promise.all([rawPromise, releaseApiPromise]);
  const bestPrimary = pickNewerNotice(rawNotice, apiNotice);
  if (bestPrimary) return bestPrimary;

  // Fallback CDN mirror if GitHub hosts are temporarily slow/unreachable on mobile ISP
  try {
    const resp = await fetchWithTimeout(`${GITHUB_JSDELIVR_UPDATE_URL}?t=${ts}`);
    if (resp.ok) {
      return parseUpdateJsonPayload(await resp.json());
    }
  } catch {
    // Ignore offline errors cleanly
  }

  return null;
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
  // 1) Automatic Release / APK Update Notice (GitHub Release + Server + Firestore)
  const [githubNotice, setGithubNotice] = useState<RemoteNoticeWithCode | null>(null);
  const [serverNotice, setServerNotice] = useState<AppUpdateNotice | null>(null);
  const [firestoreNotice, setFirestoreNotice] = useState<AppUpdateNotice | null>(null);
  const [dismissedKey, setDismissedKey] = useState<string>('');
  const [checkingUpdates, setCheckingUpdates] = useState(false);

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

  const checkAllUpdates = useCallback(async (isManual = false) => {
    if (isManual && isMountedRef.current) {
      setCheckingUpdates(true);
    }
    try {
      const [ghNotice, srvNotice] = await Promise.all([
        fetchGitHubAppUpdate(),
        fetchServerAppUpdate(),
      ]);
      if (isMountedRef.current && ghNotice) {
        setGithubNotice(ghNotice);
      }
      if (isMountedRef.current && srvNotice) {
        setServerNotice(srvNotice);
      }

      if (!isNative) {
        const remoteBuild = await fetchRemoteBuildVersion();
        if (remoteBuild && isMountedRef.current) {
          if (!initialVersionRef.current) {
            initialVersionRef.current = remoteBuild;
          } else if (remoteBuild !== initialVersionRef.current) {
            triggerPwaBanner(remoteBuild);
          }
        }
      }
    } finally {
      if (isManual && isMountedRef.current) {
        setCheckingUpdates(false);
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
      void checkAllUpdates(false);
    }, 400);

    const interval = window.setInterval(() => {
      void checkAllUpdates(false);
    }, VERSION_CHECK_INTERVAL_MS);

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void checkAllUpdates(false);
      }
    };
    const handleFocus = () => {
      void checkAllUpdates(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);
    window.addEventListener('focus', handleFocus);

    return () => {
      isMountedRef.current = false;
      window.clearTimeout(startupTimer);
      window.clearInterval(interval);
      if (swInterval !== undefined) window.clearInterval(swInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('focus', handleFocus);
    };
  }, [checkAllUpdates, isNative, triggerPwaBanner]);

  const activeReleaseNotice = useMemo<RemoteNoticeWithCode | null>(() => {
    const pickedA = pickNewerNotice(serverNotice, firestoreNotice);
    const picked = pickNewerNotice(pickedA, githubNotice);
    if (!picked || !picked.enabled) return null;
    const versionCmp = compareVersions(picked.latestVersion, APP_VERSION);
    const isNewerVersion = versionCmp > 0;
    const isSameVersion = versionCmp === 0;
    // Never treat an older version string as an update on a newer installed/web build
    const isNewerCode =
      isNative &&
      isSameVersion &&
      typeof picked.versionCode === 'number' &&
      picked.versionCode > APP_VERSION_CODE;
    const isNewerBuild =
      isNative &&
      isSameVersion &&
      APP_BUILD_NUMBER > 0 &&
      typeof picked.buildId === 'number' &&
      picked.buildId > APP_BUILD_NUMBER;
    if (!isNewerVersion && !isNewerCode && !isNewerBuild) return null;
    return picked;
  }, [serverNotice, firestoreNotice, githubNotice, isNative]);

  // Share live update status with ContactFooter (version + whether an update exists)
  useEffect(() => {
    if (activeReleaseNotice) {
      setAppUpdateStatus({
        hasUpdate: true,
        latestVersion: activeReleaseNotice.latestVersion,
        required: activeReleaseNotice.required,
        downloadUrl: activeReleaseNotice.downloadUrl,
        kind: 'release',
        checking: checkingUpdates,
      });
      return;
    }
    if (pwaUpdateAvailable && !isNative) {
      setAppUpdateStatus({
        hasUpdate: true,
        latestVersion: '',
        required: false,
        downloadUrl: '',
        kind: 'web',
        checking: checkingUpdates,
      });
      return;
    }
    setAppUpdateStatus({
      hasUpdate: false,
      latestVersion: '',
      required: false,
      downloadUrl: '',
      kind: 'none',
      checking: checkingUpdates,
    });
  }, [activeReleaseNotice, pwaUpdateAvailable, isNative, checkingUpdates]);

  // Allow reopening the update prompt or running an immediate check from the footer
  useEffect(() => {
    const unsubOpen = subscribeOpenUpdateModal(() => {
      setDismissedKey('');
      setPwaDismissed(false);
    });
    const unsubCheck = subscribeCheckForUpdates(() => {
      setDismissedKey('');
      setPwaDismissed(false);
      void checkAllUpdates(true);
    });
    return () => {
      unsubOpen();
      unsubCheck();
    };
  }, [checkAllUpdates]);

  const activeBuildKey = activeReleaseNotice ? getNoticeBuildKey(activeReleaseNotice) : '';
  const showReleaseModal = Boolean(
    activeReleaseNotice &&
      (activeReleaseNotice.required || dismissedKey !== activeBuildKey)
  );

  // Block Escape key when mandatory update is active
  useEffect(() => {
    if (!showReleaseModal || !activeReleaseNotice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeReleaseNotice.required) {
        setDismissedKey(getNoticeBuildKey(activeReleaseNotice));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showReleaseModal, activeReleaseNotice]);

  const handleDismissOptional = () => {
    if (!activeReleaseNotice || activeReleaseNotice.required) return;
    setDismissedKey(getNoticeBuildKey(activeReleaseNotice));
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
          className="w-full max-w-sm rounded-3xl border border-[var(--sat-border)] bg-white dark:bg-slate-900 text-[var(--sat-text)] shadow-2xl overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Compact Navy Header matching user's reference */}
          <div
            className={`px-5 py-4 flex items-center justify-between gap-3 ${
              activeReleaseNotice.required ? 'bg-red-700 text-white' : 'bg-[#1E2B7B] text-white'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {activeReleaseNotice.required ? (
                <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0" />
              ) : (
                <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
              )}
              <h2 id="app-update-modal-title" className="text-base font-extrabold truncate">
                {activeReleaseNotice.required ? 'تحديث إجباري متاح' : 'تحديث جديد متاح'}
              </h2>
              <span
                dir="ltr"
                className="font-mono-data text-xs font-bold px-2.5 py-0.5 rounded-full bg-white/15 text-white shrink-0"
              >
                v{activeReleaseNotice.latestVersion}
              </span>
            </div>
            {!activeReleaseNotice.required && (
              <button
                type="button"
                aria-label="إغلاق"
                onClick={handleDismissOptional}
                className="p-1 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5 text-white" />
              </button>
            )}
          </div>

          {/* Minimal Manual Action Buttons — zero explanation text */}
          <div className="p-4 flex items-center gap-2.5">
            {hasDownloadLink ? (
              isNative ? (
                <button
                  type="button"
                  onClick={() => {
                    ExternalLinkPlugin.openUrl({ url: activeReleaseNotice.downloadUrl }).catch(
                      () => {
                        window.location.assign(activeReleaseNotice.downloadUrl);
                      }
                    );
                  }}
                  className={`flex-1 min-h-[48px] px-4 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition hover:brightness-110 active:scale-[0.99] text-white cursor-pointer ${
                    activeReleaseNotice.required ? 'bg-red-700' : 'bg-[#1E2B7B]'
                  }`}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>تحديث الآن</span>
                </button>
              ) : (
                <a
                  href={activeReleaseNotice.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex-1 min-h-[48px] px-4 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition hover:brightness-110 active:scale-[0.99] text-white ${
                    activeReleaseNotice.required ? 'bg-red-700' : 'bg-[#1E2B7B]'
                  }`}
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>تحديث الآن</span>
                </a>
              )
            ) : (
              <button
                type="button"
                onClick={() => void handleApplyWebRefresh()}
                disabled={updating}
                className={`flex-1 min-h-[48px] px-4 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition hover:brightness-110 active:scale-[0.99] disabled:opacity-70 cursor-pointer text-white ${
                  activeReleaseNotice.required ? 'bg-red-700' : 'bg-[#1E2B7B]'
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
                className="min-h-[48px] px-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer shrink-0"
              >
                لاحقاً
              </button>
            )}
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
