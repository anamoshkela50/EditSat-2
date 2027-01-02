import { registerPlugin } from '@capacitor/core';
import { doc, onSnapshot } from 'firebase/firestore';
import { CheckCircle2, Download, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { isNativeCapacitorRuntime } from '../lib/apiBridge';

import type { PluginListenerHandle } from '@capacitor/core';

interface ExternalLinkPluginInterface {
  openUrl(options: { url: string }): Promise<{ opened: boolean }>;
}

interface InAppUpdaterProgressEvent {
  status: 'downloading' | 'installing' | 'applied' | 'permission_required' | 'error';
  percent: number;
  downloadedBytes?: number;
  totalBytes?: number;
  message?: string;
}

interface InAppUpdaterPluginInterface {
  applyLiveUpdate(options: {
    url: string;
    fallbackUrl?: string;
    sha256?: string;
    buildId?: string;
    version?: string;
  }): Promise<{ started: boolean; alreadyUpdating?: boolean }>;
  downloadAndInstall(options: { url: string }): Promise<{ started: boolean; alreadyDownloading?: boolean }>;
  installPendingUpdate(options?: { force?: boolean }): Promise<{ ready: boolean; launched: boolean; pendingPermission: boolean }>;
  addListener(
    eventName: 'progress',
    listenerFunc: (event: InAppUpdaterProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

const ExternalLinkPlugin = registerPlugin<ExternalLinkPluginInterface>('ExternalLink');
const InAppUpdater = registerPlugin<InAppUpdaterPluginInterface>('InAppUpdater');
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
const RELEASE_API_COOLDOWN_MS = 3 * 60 * 1000; // Throttle api.github.com (60 req/hr limit)
const SW_CHECK_INTERVAL_MS = 5 * 60 * 1000; // Every 5 minutes
const FETCH_TIMEOUT_MS = 6500;
let lastReleaseApiAttemptAt = 0;
const LS_LAST_SEEN_VERSION_KEY = 'editsat_last_seen_app_version_v1';
const LS_LAST_SEEN_BUILD_ID_KEY = 'editsat_last_seen_build_id_v1';

interface VersionPayload {
  version?: string;
  builtAt?: string;
}

interface RemoteNoticeWithCode extends AppUpdateNotice {
  versionCode?: number;
  buildId?: number;
  webBundleUrl?: string;
  webBundleFallbackUrl?: string;
  webBundleSha256?: string;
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
  const webBundleUrl =
    typeof obj.webBundleUrl === 'string' && isSafeHttpUrl(obj.webBundleUrl)
      ? obj.webBundleUrl.trim()
      : '';
  const webBundleFallbackUrl =
    typeof obj.webBundleFallbackUrl === 'string' && isSafeHttpUrl(obj.webBundleFallbackUrl)
      ? obj.webBundleFallbackUrl.trim()
      : '';
  const webBundleSha256 =
    typeof obj.webBundleSha256 === 'string' && /^[a-f0-9]{64}$/i.test(obj.webBundleSha256.trim())
      ? obj.webBundleSha256.trim().toLowerCase()
      : '';
  return {
    enabled: true,
    latestVersion: version,
    versionCode,
    buildId,
    webBundleUrl,
    webBundleFallbackUrl,
    webBundleSha256,
    title: 'تحديث جديد متاح',
    changelog: '',
    downloadUrl: dl,
    required: Boolean(obj.required),
    publishedAt: typeof obj.publishedAt === 'string' ? obj.publishedAt : '',
  };
}

async function fetchGitHubAppUpdate(forceReleaseApi = false): Promise<RemoteNoticeWithCode | null> {
  const ts = Date.now();
  // Query rate-limit-free raw GitHub update.json on every check (no custom headers to avoid CORS preflight)
  const rawPromise = (async (): Promise<RemoteNoticeWithCode | null> => {
    try {
      const resp = await fetchWithTimeout(`${GITHUB_UPDATE_JSON_URL}?t=${ts}`);
      if (!resp.ok) return null;
      return parseUpdateJsonPayload(await resp.json());
    } catch {
      return null;
    }
  })();

  const shouldQueryReleaseApi =
    forceReleaseApi || ts - lastReleaseApiAttemptAt >= RELEASE_API_COOLDOWN_MS;

  const releaseApiPromise = shouldQueryReleaseApi
    ? (async (): Promise<RemoteNoticeWithCode | null> => {
        lastReleaseApiAttemptAt = ts;
        try {
          const resp = await fetchWithTimeout(`${GITHUB_LATEST_RELEASE_API}?t=${ts}`);
          if (!resp.ok) return null;
          const rel = (await resp.json()) as {
            name?: string;
            tag_name?: string;
            body?: string;
            published_at?: string;
            assets?: Array<{ name?: string; browser_download_url?: string; updated_at?: string }>;
          };

          const apkAsset = rel.assets?.find(
            (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk')
          );
          const assetDl =
            apkAsset?.browser_download_url && isSafeHttpUrl(apkAsset.browser_download_url)
              ? apkAsset.browser_download_url
              : GITHUB_DEFAULT_APK_URL;

          // Primary: read exact structured metadata embedded by CI in the release body
          const bodyStr = typeof rel.body === 'string' ? rel.body : '';
          const metaMatch = bodyStr.match(/EDITSAT_META:(\{[\s\S]*?\})\s*-->/);
          if (metaMatch?.[1]) {
            try {
              const parsedMeta = parseUpdateJsonPayload(JSON.parse(metaMatch[1]));
              if (parsedMeta) {
                return {
                  ...parsedMeta,
                  downloadUrl: isSafeHttpUrl(parsedMeta.downloadUrl) ? parsedMeta.downloadUrl : assetDl,
                  publishedAt: parsedMeta.publishedAt || apkAsset?.updated_at || rel.published_at || '',
                };
              }
            } catch {
              // Fall through to title/tag parsing
            }
          }

          // Fallback: parse version and optional build number from release title/tag
          const matchSource = `${rel.name || ''} ${rel.tag_name || ''}`;
          const m = matchSource.match(/v?(\d+\.\d+(?:\.\d+)?)/i);
          const version = m ? normalizeVersion(m[1]) : '';
          if (!version) return null;
          const buildMatch = matchSource.match(/build\s*#?\s*(\d+)/i);
          const buildId = buildMatch ? parsePositiveInt(buildMatch[1]) : undefined;
          return {
            enabled: true,
            latestVersion: version,
            buildId,
            title: 'تحديث جديد متاح',
            changelog: '',
            downloadUrl: assetDl,
            required: false,
            publishedAt: apkAsset?.updated_at || rel.published_at || '',
          };
        } catch {
          return null;
        }
      })()
    : Promise.resolve(null);

  const [releaseNotice, rawNotice] = await Promise.all([releaseApiPromise, rawPromise]);
  const bestPrimary = pickNewerNotice(releaseNotice, rawNotice);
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
  const [lastCheckResult, setLastCheckResult] = useState<'idle' | 'up_to_date' | 'error'>('idle');
  const [nativeDlState, setNativeDlState] = useState<{
    status: 'idle' | 'downloading' | 'installing' | 'applied' | 'permission_required' | 'error';
    percent: number;
    message: string;
  }>({ status: 'idle', percent: 0, message: '' });
  const checkFeedbackTimerRef = useRef<number | null>(null);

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
      setLastCheckResult('idle');
      if (checkFeedbackTimerRef.current) {
        window.clearTimeout(checkFeedbackTimerRef.current);
        checkFeedbackTimerRef.current = null;
      }
    }
    try {
      const [ghNotice, srvNotice] = await Promise.all([
        fetchGitHubAppUpdate(isManual),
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

      if (isManual && isMountedRef.current) {
        const result = !ghNotice && !srvNotice && isNative ? 'error' : 'up_to_date';
        setLastCheckResult(result);
        checkFeedbackTimerRef.current = window.setTimeout(() => {
          if (isMountedRef.current) setLastCheckResult('idle');
        }, 3500);
      }
    } catch {
      if (isManual && isMountedRef.current) {
        setLastCheckResult('error');
        checkFeedbackTimerRef.current = window.setTimeout(() => {
          if (isMountedRef.current) setLastCheckResult('idle');
        }, 3500);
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
    }, 100);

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
      if (checkFeedbackTimerRef.current) window.clearTimeout(checkFeedbackTimerRef.current);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('focus', handleFocus);
    };
  }, [checkAllUpdates, isNative, triggerPwaBanner]);

  // Listen to native in-app APK updater progress and resume pending install on foreground return
  useEffect(() => {
    if (!isNative) return;
    let handle: PluginListenerHandle | null = null;
    let cancelled = false;

    InAppUpdater.addListener('progress', (ev) => {
      if (cancelled || !isMountedRef.current) return;
      setNativeDlState({
        status: ev.status,
        percent: Math.max(0, Math.min(100, Math.round(ev.percent || 0))),
        message: ev.message || '',
      });
    })
      .then((h) => {
        if (cancelled) {
          h.remove().catch(() => {});
        } else {
          handle = h;
        }
      })
      .catch(() => {});

    const onResumeCheckPending = () => {
      if (document.visibilityState !== 'visible') return;
      InAppUpdater.installPendingUpdate({ force: false }).catch(() => {});
    };
    document.addEventListener('visibilitychange', onResumeCheckPending);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onResumeCheckPending);
      if (handle) handle.remove().catch(() => {});
    };
  }, [isNative]);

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
        lastCheckResult: 'idle',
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
        lastCheckResult: 'idle',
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
      lastCheckResult,
    });
  }, [activeReleaseNotice, pwaUpdateAvailable, isNative, checkingUpdates, lastCheckResult]);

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
    if (nativeDlState.status === 'downloading') return;
    setDismissedKey(getNoticeBuildKey(activeReleaseNotice));
  };

  const handleNativeInAppUpdate = async (notice: RemoteNoticeWithCode) => {
    if (nativeDlState.status === 'downloading' || nativeDlState.status === 'applied') return;

    // 1) Preferred path: instant live OTA web-bundle update (no APK reinstall, no conflict, no Play Protect prompt)
    if (notice.webBundleUrl && isSafeHttpUrl(notice.webBundleUrl)) {
      setNativeDlState({ status: 'downloading', percent: 0, message: '' });
      try {
        await InAppUpdater.applyLiveUpdate({
          url: notice.webBundleUrl,
          fallbackUrl: notice.webBundleFallbackUrl || '',
          sha256: notice.webBundleSha256 || '',
          buildId: String(notice.buildId ?? notice.versionCode ?? notice.latestVersion),
          version: notice.latestVersion,
        });
        return;
      } catch {
        // Older APK without applyLiveUpdate falls through once to APK installer below
      }
    }

    // 2) Fallback: native APK installer (only needed when updating from pre-OTA builds <= v1.0.10)
    const url = notice.downloadUrl;
    if (nativeDlState.status === 'permission_required') {
      try {
        const res = await InAppUpdater.installPendingUpdate({ force: true });
        if (res?.launched) return;
      } catch {
        // Fall through to fresh download
      }
    }
    setNativeDlState({ status: 'downloading', percent: 0, message: '' });
    try {
      await InAppUpdater.downloadAndInstall({ url });
    } catch {
      setNativeDlState({ status: 'idle', percent: 0, message: '' });
      ExternalLinkPlugin.openUrl({ url }).catch(() => {
        window.location.assign(url);
      });
    }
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
      (activeReleaseNotice.webBundleUrl && isSafeHttpUrl(activeReleaseNotice.webBundleUrl)) ||
        (activeReleaseNotice.downloadUrl && isSafeHttpUrl(activeReleaseNotice.downloadUrl))
    );
    const isBusy =
      nativeDlState.status === 'downloading' ||
      nativeDlState.status === 'installing' ||
      nativeDlState.status === 'applied';

    return (
      <div
        dir="rtl"
        role="status"
        aria-live="polite"
        aria-labelledby="app-update-banner-title"
        className="fixed top-2.5 left-1/2 z-[200] w-[calc(100%-1.25rem)] max-w-md -translate-x-1/2"
      >
        <div
          className={`rounded-2xl shadow-2xl overflow-hidden border text-white ${
            activeReleaseNotice.required
              ? 'bg-red-700 border-red-500/60'
              : 'bg-[#1E2B7B] border-white/15'
          }`}
        >
          <div className="px-3.5 py-2.5 flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/15">
              {activeReleaseNotice.required ? (
                <ShieldAlert className="w-4 h-4 text-amber-300" />
              ) : (
                <Sparkles className="w-4 h-4 text-amber-300" />
              )}
            </div>

            <div className="min-w-0 flex-1 flex items-center gap-2">
              <span id="app-update-banner-title" className="text-sm font-extrabold truncate">
                {activeReleaseNotice.required ? 'تحديث إجباري جديد' : 'تحديث جديد متاح'}
              </span>
              <span
                dir="ltr"
                className="font-mono-data text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/15 text-white shrink-0"
              >
                v{activeReleaseNotice.latestVersion}
              </span>
            </div>

            {hasDownloadLink ? (
              isNative ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleNativeInAppUpdate(activeReleaseNotice)}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#1E2B7B] shadow-sm transition hover:bg-amber-50 active:scale-[0.97] disabled:opacity-85 cursor-pointer"
                >
                  {isBusy ? (
                    <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {nativeDlState.status === 'downloading'
                      ? `${nativeDlState.percent}%`
                      : nativeDlState.status === 'installing' || nativeDlState.status === 'applied'
                      ? 'جارٍ التحديث...'
                      : nativeDlState.status === 'permission_required'
                      ? 'تثبيت الآن'
                      : nativeDlState.status === 'error'
                      ? 'إعادة'
                      : 'تحديث'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleApplyWebRefresh()}
                  disabled={updating}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#1E2B7B] shadow-sm transition hover:bg-amber-50 active:scale-[0.97] disabled:opacity-85 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${updating ? 'animate-spin' : ''}`} />
                  <span>{updating ? 'جارٍ...' : 'تحديث'}</span>
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => void handleApplyWebRefresh()}
                disabled={updating}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#1E2B7B] shadow-sm transition hover:bg-amber-50 active:scale-[0.97] disabled:opacity-85 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${updating ? 'animate-spin' : ''}`} />
                <span>{updating ? 'جارٍ...' : 'تحديث'}</span>
              </button>
            )}

            {!activeReleaseNotice.required && !isBusy && (
              <button
                type="button"
                aria-label="إغلاق"
                onClick={handleDismissOptional}
                className="p-1 rounded-lg hover:bg-white/15 transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            )}
          </div>

          {isNative && isBusy && (
            <div className="px-3.5 pb-2.5">
              <div className="w-full h-1.5 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-300 transition-all duration-150"
                  style={{ width: `${Math.max(4, nativeDlState.percent)}%` }}
                />
              </div>
            </div>
          )}

          {isNative && nativeDlState.status === 'error' && nativeDlState.message && (
            <div className="px-3.5 pb-2 text-[11px] font-bold text-amber-200 text-center">
              {nativeDlState.message}
            </div>
          )}

          {isNative && nativeDlState.status === 'permission_required' && (
            <div className="px-3.5 pb-2 text-[11px] font-bold text-amber-200 text-center">
              اسمح بالتثبيت ثم اضغط تثبيت الآن
            </div>
          )}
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
