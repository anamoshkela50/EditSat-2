import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  CopyCheck,
  Cpu,
  Download,
  FileUp,
  Fingerprint,
  FolderArchive,
  GitMerge,
  Globe2,
  Hash,
  HelpCircle,
  History,
  KeyRound,
  Languages,
  LayoutGrid,
  List,
  ListOrdered,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Moon,
  Pin,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Tv,
  Undo2,
  X,
} from 'lucide-react';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChannelCard, ChannelTableRow } from './components/ChannelCard';
import { ChannelModal } from './components/ChannelModal';
import { ContactFooter } from './components/ContactFooter';
import { GuideModal } from './components/GuideModal';
import { ImportView } from './components/ImportView';
import { LoginScreen } from './components/LoginScreen';
import { OfflineIndicator } from './components/PWAInstallButton';
import {
  applyMasterReferenceOrder,
  clearMasterReference,
  loadMasterReference,
  saveMasterReference,
  type MasterRefOrder,
} from './lib/offlineCatalog';

const AiSuiteView = lazy(() => import('./components/AiSuiteView').then((m) => ({ default: m.AiSuiteView })));
const ArabizeView = lazy(() => import('./components/ArabizeView').then((m) => ({ default: m.ArabizeView })));
const ChannelListsView = lazy(() => import('./components/ChannelListsView').then((m) => ({ default: m.ChannelListsView })));
const CodesEncryptionView = lazy(() => import('./components/CodesEncryptionView').then((m) => ({ default: m.CodesEncryptionView })));
const ConverterView = lazy(() => import('./components/ConverterView').then((m) => ({ default: m.ConverterView })));
const DevicesDbView = lazy(() => import('./components/DevicesDbView').then((m) => ({ default: m.DevicesDbView })));
const DuplicatesView = lazy(() => import('./components/DuplicatesView').then((m) => ({ default: m.DuplicatesView })));
const FirmwareView = lazy(() => import('./components/FirmwareView').then((m) => ({ default: m.FirmwareView })));
const FloatingAiBubble = lazy(() => import('./components/FloatingAiBubble').then((m) => ({ default: m.FloatingAiBubble })));
const HistoryView = lazy(() => import('./components/HistoryView').then((m) => ({ default: m.HistoryView })));
const MergeFilesView = lazy(() => import('./components/MergeFilesView').then((m) => ({ default: m.MergeFilesView })));
const OwnerPanel = lazy(() => import('./components/OwnerPanel').then((m) => ({ default: m.OwnerPanel })));
const SatellitesEncyclopediaView = lazy(() =>
  import('./components/SatellitesEncyclopediaView').then((m) => ({ default: m.SatellitesEncyclopediaView }))
);
const TransferSatelliteView = lazy(() =>
  import('./components/TransferSatelliteView').then((m) => ({ default: m.TransferSatelliteView }))
);
const UnifiedSortView = lazy(() => import('./components/UnifiedSortView').then((m) => ({ default: m.UnifiedSortView })));
import { guessCategory, smartSortChannels } from './lib/arabizeDictionary';
import { computeCountdown } from './lib/channelOps';
import {
  clearPersistentSession,
  computePhoneIdentity,
  isBiometricSupported,
  loadLocalPasskeyMeta,
  registerPhoneBiometric,
  restorePersistentSession,
  savePersistentSession,
} from './lib/deviceAuth';
import {
  clearLocalOwnerSession,
  hasActiveLocalSessionToken,
  isLocalApkToken,
  isStandaloneApkMode,
  loadLocalApkConfigOverride,
  saveLocalApkConfigOverride,
  updateLocalCode,
  verifyLocalCode,
} from './lib/localApkAuth';
import { APP_VERSION } from './lib/appVersion';
import { auth, db, googleProvider, isOwnerEmail, testConnection } from './lib/firebase';
import {
  exportAsCsv,
  exportAsEnigmaBouquet,
  exportAsJson,
  exportAsM3u,
  exportAsTxt,
  exportAsXml,
  exportInOriginalFormat,
} from './lib/receiverExporter';
import {
  inspectEncodings,
  parseReceiverBytes,
  parseReceiverFile,
} from './lib/receiverParser';
import {
  ensureDeveloperChannelOnSatellites,
  makeId,
  sanitizeExternalUrl,
} from './lib/utils';
import {
  CHANNEL_CATEGORIES,
  DEFAULT_APP_CONFIG,
  type AppConfig,
  type AppTab,
  type AuthSession,
  type BissKeyItem,
  type Channel,
  type ChannelQuality,
  type EncodingOption,
  type FirmwareItem,
  type FrequencyItem,
  type HistoryLogEntry,
  type ParsedDataset,
  type Polarization,
  type ReceiverProfileId,
  type Satellite,
} from './types';

const LS_SESSION_KEY = 'satnexus_session_v1';
const LS_DATA_KEY = 'satnexus_workspace_v1';
const LS_THEME_KEY = 'satnexus_theme_v1';
const LS_LOCAL_FW_KEY = 'satnexus_local_fw_v1';
const LS_LOCAL_BISS_KEY = 'satnexus_local_biss_v1';
const LS_HISTORY_KEY = 'editsat_history_v1';
const LS_SIDEBAR_KEY = 'editsat_sidebar_collapsed_v1';
const LS_ACTIVE_TAB_KEY = 'editsat_active_tab_v1';
const VALID_APP_TABS = new Set<AppTab>([
  'editor',
  'satellites',
  'devices',
  'firmware',
  'arabize',
  'sorting',
  'merge',
  'converter',
  'transfer',
  'duplicates',
  'codes',
  'ai',
  'history',
  'owner',
]);

function readInitialActiveTab(): AppTab {
  try {
    const hash = window.location.hash.replace(/^#/, '').trim() as AppTab;
    if (VALID_APP_TABS.has(hash)) return hash;
  } catch {
    // ignore
  }
  try {
    const saved = localStorage.getItem(LS_ACTIVE_TAB_KEY) as AppTab | null;
    if (saved && VALID_APP_TABS.has(saved)) return saved;
  } catch {
    // ignore
  }
  return 'satellites';
}

const PAGE_STEP = 60;
const MAX_UNDO_STEPS = 25;
const MAX_HISTORY_LOGS = 80;

interface WorkspaceSnapshot {
  satellites: Satellite[];
  channels: Channel[];
  label: string;
}

interface ToastState {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface NavItemDef {
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
  group: 'editor' | 'encyclopedia' | 'tools' | 'owner';
}

function buildInitialWorkspace(_developerName: string) {
  return { satellites: [] as Satellite[], channels: [] as Channel[] };
}

function cloneSnapshot(satellites: Satellite[], channels: Channel[], label: string): WorkspaceSnapshot {
  return {
    satellites: satellites.map((s) => ({ ...s })),
    channels: channels.map((c) => ({ ...c })),
    label,
  };
}

export default function App() {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_APP_CONFIG);
  const [session, setSession] = useState<AuthSession | null>(() => {
    try {
      const saved = localStorage.getItem(LS_SESSION_KEY);
      if (saved) return JSON.parse(saved) as AuthSession;
    } catch {
      // ignore
    }
    return null;
  });
  const [authReady, setAuthReady] = useState(false);
  const [verifiedOwnerUid, setVerifiedOwnerUid] = useState<string | null>(null);
  // In-memory only (NEVER stored in localStorage/sessionStorage)
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const ownerTokenRef = useRef<string | null>(null);
  const [ownerCookieAuth, setOwnerCookieAuth] = useState(false);
  const ownerCookieAuthRef = useRef(false);
  const [ownerCheckDone, setOwnerCheckDone] = useState(false);
  const ownerCheckDoneRef = useRef(false);
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [bioSupported, setBioSupported] = useState(false);
  const [bioEnrolling, setBioEnrolling] = useState(false);
  const [codeTick, setCodeTick] = useState(0);

  // Theme
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(LS_THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // ignore
    }
    return false;
  });

  // Navigation & Shell (persist current page across refreshes; fresh login lands on satellites)
  const [activeTab, setActiveTab] = useState<AppTab>(() => readInitialActiveTab());
  const [satWorkspaceFocusKey, setSatWorkspaceFocusKey] = useState(0);
  const [firmwareSubTab, setFirmwareSubTab] = useState<'firmware' | 'channellists'>('firmware');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LS_SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showMoreDrawer, setShowMoreDrawer] = useState(false);
  const [showImportDrawer, setShowImportDrawer] = useState(false);
  const [showArabizeModal, setShowArabizeModal] = useState(false);
  const [masterRef, setMasterRef] = useState<MasterRefOrder | null>(() => loadMasterReference());
  const [toast, setToast] = useState<ToastState | null>(null);

  // Workspace Data
  const [satellites, setSatellites] = useState<Satellite[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [dataset, setDataset] = useState<ParsedDataset | null>(null);
  const [profile, setProfile] = useState<ReceiverProfileId>('auto');
  const [encoding, setEncoding] = useState<EncodingOption>('auto');
  const [importing, setImporting] = useState(false);

  // Undo / Redo / Original Snapshot / History Log
  const [undoStack, setUndoStack] = useState<WorkspaceSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<WorkspaceSnapshot[]>([]);
  const [originalSnapshot, setOriginalSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [historyLogs, setHistoryLogs] = useState<HistoryLogEntry[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LS_HISTORY_KEY) || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  // Channel View & Filtering
  const [selectedSatId, setSelectedSatId] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'tv' | 'radio' | 'hd' | 'fav'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [showEditorTools, setShowEditorTools] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingChannel, setEditingChannel] = useState<Channel | null>(null);
  const [showChannelModal, setShowChannelModal] = useState(false);
  const [showExportAllModal, setShowExportAllModal] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showWelcome, setShowWelcome] = useState<boolean>(() => {
    try {
      return localStorage.getItem('editsat_hide_welcome_v1') !== '1';
    } catch {
      return true;
    }
  });

  // Pinned Firmware & BISS (Global + Local)
  const [globalFirmware, setGlobalFirmware] = useState<FirmwareItem[]>([]);
  const [localFirmware, setLocalFirmware] = useState<FirmwareItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(LS_LOCAL_FW_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [globalBiss, setGlobalBiss] = useState<BissKeyItem[]>([]);
  const [localBiss, setLocalBiss] = useState<BissKeyItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(LS_LOCAL_BISS_KEY) || '[]');
    } catch {
      return [];
    }
  });

  const showToast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now();
    setToast({ id, message, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4000);
  }, []);

  const appendLog = useCallback(
    (action: string, details: string, channelCount: number, satelliteCount: number, fileName?: string) => {
      const entry: HistoryLogEntry = {
        id: makeId('log'),
        timestamp: new Date().toISOString(),
        action,
        details,
        fileName,
        channelCount,
        satelliteCount,
      };
      setHistoryLogs((prev) => [entry, ...prev].slice(0, MAX_HISTORY_LOGS));
    },
    []
  );

  // Persist history logs (metadata only)
  useEffect(() => {
    try {
      localStorage.setItem(LS_HISTORY_KEY, JSON.stringify(historyLogs));
    } catch {
      // ignore
    }
  }, [historyLogs]);

  // Persist sidebar state
  useEffect(() => {
    try {
      localStorage.setItem(LS_SIDEBAR_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [sidebarCollapsed]);

  // Load workspace from localStorage once (strictly preserving saved order)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LS_DATA_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { satellites: Satellite[]; channels: Channel[] };
        if (Array.isArray(parsed.satellites) && Array.isArray(parsed.channels) && parsed.channels.length > 0) {
          setSatellites(parsed.satellites);
          setChannels(parsed.channels);
          return;
        }
      }
    } catch {
      // ignore
    }
    const init = buildInitialWorkspace(DEFAULT_APP_CONFIG.developerName);
    setSatellites(init.satellites);
    setChannels(init.channels);
  }, []);

  // Debounced workspace persistence
  useEffect(() => {
    if (satellites.length === 0 && channels.length === 0) return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(LS_DATA_KEY, JSON.stringify({ satellites, channels }));
      } catch {
        // storage quota fallback silently
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [satellites, channels]);

  // Debounced search query
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearchQuery(searchInput.trim().toLowerCase());
      setVisibleLimit(PAGE_STEP);
    }, 150);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  // Apply live theme CSS variables & dark class
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');

    root.style.setProperty('--sat-primary', isDark ? config.darkPrimary : config.lightPrimary);
    root.style.setProperty('--sat-accent', isDark ? config.darkAccent : config.lightAccent);
    root.style.setProperty('--sat-danger', isDark ? config.darkDanger : config.lightDanger);
    root.style.setProperty('--sat-canvas', isDark ? config.darkCanvas : config.lightCanvas);

    try {
      localStorage.setItem(LS_THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark, config]);

  // Boot Firebase: connection test, global config, pinned items, auth listener
  useEffect(() => {
    testConnection().catch(() => {});

    const fetchGlobalData = async () => {
      try {
        const cfgSnap = await getDoc(doc(db, 'appConfig', 'main'));
        if (cfgSnap.exists()) {
          const data = cfgSnap.data() as Partial<AppConfig>;
          const normalizedName =
            !data.appName || data.appName.trim().toLowerCase() === 'satnexus'
              ? 'EditSat'
              : data.appName;
          setConfig((prev) => ({
            ...prev,
            ...data,
            appName: normalizedName,
            navLabels: {
              ...DEFAULT_APP_CONFIG.navLabels,
              ...(data.navLabels || {}),
            },
          }));
          if (data.defaultViewMode) setViewMode(data.defaultViewMode);
        }
      } catch {
        // fall back to default config offline
      }

      if (isStandaloneApkMode()) {
        const localOverride = loadLocalApkConfigOverride();
        if (localOverride) {
          setConfig((prev) => ({
            ...prev,
            ...localOverride,
            navLabels: {
              ...DEFAULT_APP_CONFIG.navLabels,
              ...(prev.navLabels || {}),
              ...(localOverride.navLabels || {}),
            },
          }));
          if (localOverride.defaultViewMode) setViewMode(localOverride.defaultViewMode);
        }
      }

      try {
        const fwSnap = await getDocs(query(collection(db, 'pinnedFirmware'), limit(50)));
        const fwList: FirmwareItem[] = [];
        fwSnap.forEach((d) => {
          const x = d.data() as Omit<FirmwareItem, 'id' | 'pinned' | 'pinnedScope'>;
          fwList.push({ ...x, id: d.id, pinned: true, pinnedScope: 'global' });
        });
        setGlobalFirmware(fwList);
      } catch {
        // offline fallback
      }

      try {
        const bissSnap = await getDocs(query(collection(db, 'pinnedBiss'), limit(50)));
        const bList: BissKeyItem[] = [];
        bissSnap.forEach((d) => {
          const x = d.data() as Omit<BissKeyItem, 'id' | 'pinned' | 'pinnedScope'>;
          bList.push({ ...x, id: d.id, pinned: true, pinnedScope: 'global' });
        });
        setGlobalBiss(bList);
      } catch {
        // offline fallback
      }
    };

    fetchGlobalData();

    if (isStandaloneApkMode()) {
      ownerCheckDoneRef.current = true;
      setOwnerCheckDone(true);
    } else {
      fetch('/api/owner/me', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : { authenticated: false }))
        .then((data: { authenticated?: boolean }) => {
          const active = Boolean(data?.authenticated);
          ownerCookieAuthRef.current = active;
          setOwnerCookieAuth(active);
          if (active) {
            setSession((prev) => {
              if (prev?.mode === 'owner') return prev;
              if (prev?.mode === 'code') return prev;
              return { mode: 'owner', label: 'المالك' };
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          ownerCheckDoneRef.current = true;
          setOwnerCheckDone(true);
        });
    }

    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && user.emailVerified && isOwnerEmail(user.email)) {
        setVerifiedOwnerUid(user.uid);
        const nextSession: AuthSession = {
          mode: 'owner',
          label: 'المالك',
          ownerEmail: user.email || '',
          ownerUid: user.uid,
        };
        setSession(nextSession);
        savePersistentSession(nextSession);
        if (!isStandaloneApkMode() && !ownerTokenRef.current) {
          user
            .getIdToken()
            .then((idToken) =>
              fetch('/api/owner/google-login', {
                method: 'POST',
                credentials: 'include',
                headers: {
                  Authorization: `Bearer ${idToken}`,
                  'Content-Type': 'application/json',
                },
              })
            )
            .then((r) => (r.ok ? r.json() : null))
            .then((d: { token?: string } | null) => {
              if (d?.token) {
                ownerTokenRef.current = d.token;
                setOwnerToken(d.token);
                ownerCookieAuthRef.current = true;
                setOwnerCookieAuth(true);
              }
            })
            .catch(() => {});
        }
      } else {
        setVerifiedOwnerUid(null);
        // Never force-logout an owner session authenticated by password/cookie or before /api/owner/me completes
        setSession((prev) => {
          if (
            prev?.mode === 'owner' &&
            ownerCheckDoneRef.current &&
            !ownerTokenRef.current &&
            !ownerCookieAuthRef.current
          ) {
            return prev.ownerUid ? null : prev;
          }
          return prev;
        });
      }
      setAuthReady(true);
    });

    // Check WebAuthn biometric support & keep live countdown ticking locally (zero extra Firestore reads)
    isBiometricSupported().then(setBioSupported).catch(() => setBioSupported(false));
    const countdownTimer = window.setInterval(() => setCodeTick((t) => t + 1), 60_000);

    // Silently refresh saved access-code metadata — NEVER force-logout on page refresh
    const verifySavedCode = async () => {
      try {
        const saved = await restorePersistentSession();
        if (!saved || saved.mode !== 'code' || !saved.codeHash) return;
        setSession((prev) => prev || saved);

        const phone = await computePhoneIdentity();
        const localMeta = loadLocalPasskeyMeta();

        if (isStandaloneApkMode()) {
          const localRes = verifyLocalCode({
            codeHash: saved.codeHash,
            deviceId: phone.deviceId,
            deviceFingerprint: phone.deviceFingerprint,
            deviceLabel: phone.deviceLabel,
          });
          if (localRes.found && localRes.ok) {
            const r = localRes.record;
            const refreshedSession: AuthSession = {
              mode: 'code',
              label: r.label || saved.label || 'مستخدم',
              codeHash: saved.codeHash,
              mask: r.mask || saved.mask || '••••',
              expiresAt: r.expiresAt ?? null,
              durationDays: typeof r.durationDays === 'number' ? r.durationDays : null,
              receiverType: r.receiverType || saved.receiverType || 'الكل',
              deviceLabel: phone.deviceLabel || r.deviceLabel || saved.deviceLabel,
              passkeyEnabled: Boolean(
                r.passkeyCredId &&
                  localMeta?.codeHash === saved.codeHash &&
                  localMeta.credId === r.passkeyCredId
              ),
            };
            setSession(refreshedSession);
            savePersistentSession(refreshedSession);
          }
          return;
        }

        // Check server-side owner vault first (no Google sync required)
        const vaultResp = await fetch('/api/codes/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            codeHash: saved.codeHash,
            deviceId: phone.deviceId,
            deviceFingerprint: phone.deviceFingerprint,
            deviceLabel: phone.deviceLabel,
          }),
        }).catch(() => null);

        if (vaultResp) {
          const vaultData = (await vaultResp.json().catch(() => ({}))) as {
            found?: boolean;
            ok?: boolean;
            record?: {
              label?: string;
              mask?: string;
              expiresAt?: string | null;
              durationDays?: number | null;
              receiverType?: string;
              deviceLabel?: string;
              passkeyCredId?: string;
            };
          };
          if (vaultData.found) {
            if (vaultData.ok && vaultData.record) {
              const r = vaultData.record;
              const refreshedSession: AuthSession = {
                mode: 'code',
                label: r.label || saved.label || 'مستخدم',
                codeHash: saved.codeHash,
                mask: r.mask || saved.mask || '••••',
                expiresAt: r.expiresAt ?? null,
                durationDays: typeof r.durationDays === 'number' ? r.durationDays : null,
                receiverType: r.receiverType || saved.receiverType || 'الكل',
                deviceLabel: phone.deviceLabel || r.deviceLabel || saved.deviceLabel,
                passkeyEnabled: Boolean(
                  r.passkeyCredId &&
                    localMeta?.codeHash === saved.codeHash &&
                    localMeta.credId === r.passkeyCredId
                ),
              };
              setSession(refreshedSession);
              savePersistentSession(refreshedSession);
            }
            return;
          }
        }

        // Seamless fallback for legacy Firestore-stored codes
        const ref = doc(db, 'accessCodes', saved.codeHash);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          return;
        }
        const data = snap.data() as {
          active?: boolean;
          expiresAt?: { toMillis?: () => number; toDate?: () => Date } | null;
          deviceId?: string;
          deviceFingerprint?: string;
          deviceLabel?: string;
          passkeyCredId?: string;
          label?: string;
          mask?: string;
          durationDays?: number | null;
          receiverType?: string;
        };

        const storedFp = (data.deviceFingerprint || '').trim();
        const refreshedSession: AuthSession = {
          mode: 'code',
          label: data.label || saved.label || 'مستخدم',
          codeHash: saved.codeHash,
          mask: data.mask || saved.mask || '••••',
          expiresAt: data.expiresAt?.toDate ? data.expiresAt.toDate().toISOString() : null,
          durationDays: typeof data.durationDays === 'number' ? data.durationDays : null,
          receiverType: data.receiverType || saved.receiverType || 'الكل',
          deviceLabel: phone.deviceLabel || data.deviceLabel || saved.deviceLabel,
          passkeyEnabled: Boolean(
            data.passkeyCredId &&
              localMeta?.codeHash === saved.codeHash &&
              localMeta.credId === data.passkeyCredId
          ),
        };
        setSession(refreshedSession);
        savePersistentSession(refreshedSession);

        if (data.active && (!data.expiresAt?.toMillis || data.expiresAt.toMillis() > Date.now())) {
          const matchesPhone =
            !storedFp || storedFp === phone.deviceFingerprint;
          if (matchesPhone) {
            const patch: Record<string, unknown> = {
              deviceId: phone.deviceId,
              deviceFingerprint: storedFp || phone.deviceFingerprint,
              deviceLabel: phone.deviceLabel,
              lastUsedAt: serverTimestamp(),
            };
            updateDoc(ref, patch).catch(() => {});
          }
        }
      } catch {
        // Never log out user on transient offline/network errors or refresh
      }
    };
    verifySavedCode();

    return () => {
      unsub();
      window.clearInterval(countdownTimer);
    };
  }, []);

  const isOwner =
    authReady &&
    session?.mode === 'owner' &&
    Boolean(verifiedOwnerUid) &&
    session.ownerUid === verifiedOwnerUid;

  const isOwnerPanelUnlocked =
    session?.mode === 'owner' &&
    (isOwner ||
      Boolean(ownerToken && (!isLocalApkToken(ownerToken) || hasActiveLocalSessionToken(ownerToken))) ||
      ownerCookieAuth);

  // History-aware workspace updater
  const commitWorkspace = useCallback(
    (
      nextSatellites: Satellite[],
      nextChannels: Channel[],
      label: string,
      _logType: string = 'edit',
      fileName?: string
    ) => {
      setUndoStack((prev) => [
        ...prev.slice(-(MAX_UNDO_STEPS - 1)),
        cloneSnapshot(satellites, channels, label),
      ]);
      setRedoStack([]);
      setSatellites(nextSatellites);
      setChannels(nextChannels);
      appendLog(
        label,
        `${nextChannels.length} قناة · ${nextSatellites.length} قمر`,
        nextChannels.length,
        nextSatellites.length,
        fileName ?? dataset?.fileName
      );
    },
    [satellites, channels, appendLog, dataset?.fileName]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-(MAX_UNDO_STEPS - 1)), cloneSnapshot(satellites, channels, last.label)]);
      setSatellites(last.satellites);
      setChannels(last.channels);
      showToast(`تم التراجع عن: ${last.label}`, 'info');
      return prev.slice(0, -1);
    });
  }, [satellites, channels, showToast]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), cloneSnapshot(satellites, channels, next.label)]);
      setSatellites(next.satellites);
      setChannels(next.channels);
      showToast(`تمت الإعادة: ${next.label}`, 'info');
      return prev.slice(0, -1);
    });
  }, [satellites, channels, showToast]);

  const handleRestoreOriginal = useCallback(() => {
    if (!originalSnapshot) return;
    commitWorkspace(
      originalSnapshot.satellites.map((s) => ({ ...s })),
      originalSnapshot.channels.map((c) => ({ ...c })),
      'استرجاع النسخة الأصلية للملف',
      'restore',
      dataset?.fileName
    );
    setSelectedSatId('all');
    setSelectedIds(new Set());
    showToast('تم استرجاع النسخة الأصلية للملف بنفس ترتيبها وأسمائها.', 'success');
  }, [originalSnapshot, commitWorkspace, dataset?.fileName, showToast]);

  const handleAuthenticated = useCallback((s: AuthSession, token?: string) => {
    if (s.mode === 'owner') {
      if (token) {
        ownerTokenRef.current = token;
        setOwnerToken(token);
        ownerCookieAuthRef.current = true;
        setOwnerCookieAuth(true);
      }
      if (s.ownerUid) {
        setVerifiedOwnerUid(s.ownerUid);
      } else {
        setVerifiedOwnerUid(null);
      }
      setSession(s);
      savePersistentSession(s);
      setActiveTab('owner');
      return;
    }
    ownerTokenRef.current = null;
    setOwnerToken(null);
    ownerCookieAuthRef.current = false;
    setOwnerCookieAuth(false);
    setVerifiedOwnerUid(null);
    setSession(s);
    savePersistentSession(s);
    setActiveTab('satellites');
  }, []);

  const handleConnectOwnerGoogle = useCallback(async () => {
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (!res.user.emailVerified || !isOwnerEmail(res.user.email)) {
        await signOut(auth);
        showToast('هذا الحساب غير مصرح له كمزامنة للمالك.', 'error');
        return;
      }
      setVerifiedOwnerUid(res.user.uid);
      const nextSession: AuthSession = {
        mode: 'owner',
        label: 'المالك',
        ownerEmail: res.user.email || '',
        ownerUid: res.user.uid,
      };
      setSession(nextSession);
      savePersistentSession(nextSession);
      showToast('تم ربط حساب Google لمزامنة الأكواد والإعدادات.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/popup-blocked|popup-closed/i.test(msg)) {
        showToast('اسمح بالنوافذ المنبثقة ثم حاول مجدداً.', 'error');
      } else {
        showToast('تعذّر ربط حساب Google. حاول مرة أخرى.', 'error');
      }
    }
  }, [showToast]);

  // Logout is strictly optional — only triggered when the user or owner clicks Logout explicitly
  const handleLogout = async () => {
    const isOwnerMode = session?.mode === 'owner';
    if (isOwnerMode) {
      const tok = ownerTokenRef.current;
      ownerTokenRef.current = null;
      setOwnerToken(null);
      ownerCookieAuthRef.current = false;
      setOwnerCookieAuth(false);
      clearLocalOwnerSession();
      if (!isStandaloneApkMode() && !isLocalApkToken(tok)) {
        await fetch('/api/owner/logout', {
          method: 'POST',
          credentials: 'include',
          headers: tok ? { Authorization: `Bearer ${tok}` } : undefined,
        }).catch(() => {});
      }
      await signOut(auth).catch(() => {});
      setVerifiedOwnerUid(null);
    }
    setShowCodeModal(false);
    setSession(null);
    clearPersistentSession();
    try {
      localStorage.removeItem(LS_ACTIVE_TAB_KEY);
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    } catch {
      // ignore
    }
  };

  const handleEnableBiometric = useCallback(async () => {
    if (!session || session.mode !== 'code' || !session.codeHash) return;
    setBioEnrolling(true);
    try {
      const res = await registerPhoneBiometric({
        codeHash: session.codeHash,
        userLabel: session.label || 'مستخدم',
        appName: config.appName || 'EditSat',
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      const phone = await computePhoneIdentity();
      if (isStandaloneApkMode()) {
        updateLocalCode(session.codeHash, {
          deviceId: phone.deviceId,
          deviceFingerprint: phone.deviceFingerprint,
          deviceLabel: phone.deviceLabel,
          passkeyCredId: res.meta.credId,
          passkeyLabel: res.meta.label,
          lastUsedAt: new Date().toISOString(),
        });
      } else {
        const vaultResp = await fetch('/api/codes/passkey', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            codeHash: session.codeHash,
            deviceFingerprint: phone.deviceFingerprint,
            passkeyCredId: res.meta.credId,
            passkeyLabel: res.meta.label,
          }),
        }).catch(() => null);
        const vaultData = vaultResp ? ((await vaultResp.json().catch(() => ({}))) as { found?: boolean }) : {};
        if (!vaultData.found) {
          await updateDoc(doc(db, 'accessCodes', session.codeHash), {
            deviceId: phone.deviceId,
            deviceFingerprint: phone.deviceFingerprint,
            deviceLabel: phone.deviceLabel,
            passkeyCredId: res.meta.credId,
            passkeyLabel: res.meta.label,
            lastUsedAt: serverTimestamp(),
          });
        }
      }
      const nextSession: AuthSession = { ...session, passkeyEnabled: true, deviceLabel: phone.deviceLabel };
      setSession(nextSession);
      savePersistentSession(nextSession);
      showToast('تم تفعيل الدخول بالبصمة على هذا الهاتف بنجاح.', 'success');
    } catch {
      showToast('تعذّر حفظ بيانات البصمة. تأكد من الاتصال بالإنترنت.', 'error');
    } finally {
      setBioEnrolling(false);
    }
  }, [session, config.appName, showToast]);

  const handleSaveConfig = async (next: AppConfig) => {
    if (isStandaloneApkMode() && isOwnerPanelUnlocked) {
      saveLocalApkConfigOverride(next);
      setConfig(next);
      if (next.autoAddDevChannel) {
        setChannels((prev) =>
          ensureDeveloperChannelOnSatellites(
            prev,
            satellites,
            next.developerChannelName,
            next.developerName,
            true
          )
        );
      }
      return;
    }
    if (!isOwner || !session?.ownerUid) return;
    await setDoc(doc(db, 'appConfig', 'main'), {
      appName: next.appName.slice(0, 60),
      appSubtitle: next.appSubtitle.slice(0, 120),
      developerName: next.developerName.slice(0, 80),
      developerChannelName: next.developerChannelName.slice(0, 80),
      autoAddDevChannel: next.autoAddDevChannel,
      announcement: next.announcement.slice(0, 400),
      showAnnouncement: next.showAnnouncement,
      maintenanceMode: next.maintenanceMode,
      maintenanceMessage: next.maintenanceMessage.slice(0, 400),
      loginTitle: next.loginTitle.slice(0, 100),
      loginRequestText: next.loginRequestText.slice(0, 160),
      contactFooterText: next.contactFooterText.slice(0, 160),
      whatsappLink: next.whatsappLink.slice(0, 300),
      telegramLink: next.telegramLink.slice(0, 300),
      lightPrimary: next.lightPrimary,
      lightAccent: next.lightAccent,
      lightDanger: next.lightDanger,
      lightCanvas: next.lightCanvas,
      darkPrimary: next.darkPrimary,
      darkAccent: next.darkAccent,
      darkDanger: next.darkDanger,
      darkCanvas: next.darkCanvas,
      defaultTheme: next.defaultTheme,
      defaultViewMode: next.defaultViewMode,
      cardsDensity: next.cardsDensity,
      showSatellitesTab: next.showSatellitesTab,
      showImportTab: next.showImportTab,
      showFirmwareTab: next.showFirmwareTab,
      showBissTab: next.showBissTab,
      showAiChatBubble: Boolean(next.showAiChatBubble),
      enableArabize: next.enableArabize,
      enableExportAll: next.enableExportAll,
      navLabels: next.navLabels,
      mobileNavOrder: next.mobileNavOrder && next.mobileNavOrder.length === 4 ? next.mobileNavOrder : ['editor', 'satellites', 'devices', 'ai'],
      navOrder: next.navOrder && next.navOrder.length > 0 ? next.navOrder.slice(0, 20) : DEFAULT_APP_CONFIG.navOrder,
      customLinks: next.customLinks.slice(0, 12),
      updatedAt: serverTimestamp(),
      updatedBy: session.ownerUid,
    });
    setConfig(next);
    if (next.autoAddDevChannel) {
      setChannels((prev) =>
        ensureDeveloperChannelOnSatellites(
          prev,
          satellites,
          next.developerChannelName,
          next.developerName,
          true
        )
      );
    }
  };

  // Pin / Unpin Firmware & BISS
  const allPinnedFirmware = useMemo(
    () => [...globalFirmware, ...localFirmware],
    [globalFirmware, localFirmware]
  );
  const allPinnedBiss = useMemo(
    () => [...globalBiss, ...localBiss],
    [globalBiss, localBiss]
  );

  const handlePinFirmware = async (item: FirmwareItem) => {
    const cleanId = makeId('fw');
    if (isOwner && session?.ownerUid) {
      try {
        await setDoc(doc(db, 'pinnedFirmware', cleanId), {
          id: cleanId,
          title: item.title.slice(0, 180),
          receiverType: item.receiverType.slice(0, 80),
          processor: item.processor.slice(0, 80),
          version: item.version.slice(0, 60),
          releaseDate: item.releaseDate.slice(0, 40),
          features: item.features.slice(0, 12),
          sourceName: item.sourceName.slice(0, 100),
          sourceUrl: item.sourceUrl.slice(0, 500),
          notes: item.notes.slice(0, 600),
          pinnedBy: session.ownerUid,
          createdAt: serverTimestamp(),
        });
        setGlobalFirmware((prev) => [
          { ...item, id: cleanId, pinned: true, pinnedScope: 'global' },
          ...prev,
        ]);
        showToast('تم تثبيت السوفت للجميع.', 'success');
      } catch {
        showToast('تعذّر التثبيت في قاعدة البيانات.', 'error');
      }
      return;
    }
    const next = [{ ...item, id: cleanId, pinned: true, pinnedScope: 'local' as const }, ...localFirmware];
    setLocalFirmware(next);
    localStorage.setItem(LS_LOCAL_FW_KEY, JSON.stringify(next));
    showToast('تم تثبيت السوفت على جهازك.', 'success');
  };

  const handleUnpinFirmware = async (item: FirmwareItem) => {
    if (item.pinnedScope === 'global' && isOwner) {
      await deleteDoc(doc(db, 'pinnedFirmware', item.id));
      setGlobalFirmware((prev) => prev.filter((x) => x.id !== item.id));
      showToast('تم إلغاء التثبيت.', 'info');
      return;
    }
    const next = localFirmware.filter((x) => x.id !== item.id);
    setLocalFirmware(next);
    localStorage.setItem(LS_LOCAL_FW_KEY, JSON.stringify(next));
    showToast('تم إلغاء التثبيت.', 'info');
  };

  const handlePinBiss = async (item: BissKeyItem) => {
    const cleanId = makeId('biss');
    if (isOwner && session?.ownerUid) {
      try {
        await setDoc(doc(db, 'pinnedBiss', cleanId), {
          id: cleanId,
          channelName: item.channelName.slice(0, 120),
          satellite: item.satellite.slice(0, 80),
          frequency: item.frequency.slice(0, 40),
          polar: item.polar.slice(0, 10),
          symbolRate: item.symbolRate.slice(0, 40),
          sid: item.sid.slice(0, 20),
          key: item.key.slice(0, 64),
          date: item.date.slice(0, 40),
          sourceName: item.sourceName.slice(0, 100),
          sourceUrl: item.sourceUrl.slice(0, 500),
          notes: item.notes.slice(0, 400),
          pinnedBy: session.ownerUid,
          createdAt: serverTimestamp(),
        });
        setGlobalBiss((prev) => [
          { ...item, id: cleanId, pinned: true, pinnedScope: 'global' },
          ...prev,
        ]);
        showToast('تم تثبيت الشفرة للجميع.', 'success');
      } catch {
        showToast('تعذّر التثبيت في قاعدة البيانات.', 'error');
      }
      return;
    }
    const next = [{ ...item, id: cleanId, pinned: true, pinnedScope: 'local' as const }, ...localBiss];
    setLocalBiss(next);
    localStorage.setItem(LS_LOCAL_BISS_KEY, JSON.stringify(next));
    showToast('تم تثبيت الشفرة على جهازك.', 'success');
  };

  const handleUnpinBiss = async (item: BissKeyItem) => {
    if (item.pinnedScope === 'global' && isOwner) {
      await deleteDoc(doc(db, 'pinnedBiss', item.id));
      setGlobalBiss((prev) => prev.filter((x) => x.id !== item.id));
      showToast('تم إلغاء التثبيت.', 'info');
      return;
    }
    const next = localBiss.filter((x) => x.id !== item.id);
    setLocalBiss(next);
    localStorage.setItem(LS_LOCAL_BISS_KEY, JSON.stringify(next));
    showToast('تم إلغاء التثبيت.', 'info');
  };

  // Strict File Import & Reparse (preserves exact order, language, symbols, satellites, NO auto-inserted dev channel)
  const handleFileSelected = async (file: File) => {
    setImporting(true);
    try {
      const devChName = (config.developerChannelName || config.developerName || 'Esmail Galhoum').trim();
      const parsed = await parseReceiverFile(file, {
        profile,
        encoding,
        developerName: config.developerName || 'Esmail Galhoum',
        developerChannelName: devChName,
        autoAddDevChannel: true,
        preserveOriginalStrictly: false,
      });
      setDataset(parsed);
      if (parsed.channels.length > 0) {
        setUndoStack([]);
        setRedoStack([]);
        setOriginalSnapshot(cloneSnapshot(parsed.satellites, parsed.channels, `الأصل: ${parsed.fileName}`));
        setSatellites(parsed.satellites);
        setChannels(parsed.channels);
        setSelectedSatId('all');
        setCategoryFilter('all');
        setTypeFilter('all');
        setVisibleLimit(PAGE_STEP);
        setSelectedIds(new Set());
        setShowImportDrawer(true);
        appendLog(
          'رفع ملف قنوات',
          `${parsed.detectedFormat}`,
          parsed.channels.length,
          parsed.satellites.length,
          parsed.fileName
        );
        showToast(
          `تم استيراد ${parsed.channels.length} قناة عبر ${parsed.satellites.length} قمر (الترميز: ${parsed.encodingUsed}).`,
          'success'
        );
        setSatWorkspaceFocusKey((k) => k + 1);
        setActiveTab('satellites');
      } else {
        setShowImportDrawer(true);
        showToast(parsed.warnings[0] || 'تعذّر قراءة القنوات من هذا الملف.', 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذّر قراءة الملف.', 'error');
    } finally {
      setImporting(false);
    }
  };

  useEffect(() => {
    const onChatLoadDataset = (ev: Event) => {
      const parsed = (ev as CustomEvent<ParsedDataset>).detail;
      if (!parsed || !Array.isArray(parsed.channels) || parsed.channels.length === 0) return;
      const devChName = (config.developerChannelName || config.developerName || 'Esmail Galhoum').trim();
      const chsWithDev = ensureDeveloperChannelOnSatellites(
        parsed.channels,
        parsed.satellites,
        devChName,
        config.developerName || 'Esmail Galhoum',
        true
      );
      setDataset(parsed);
      setUndoStack([]);
      setRedoStack([]);
      setOriginalSnapshot(cloneSnapshot(parsed.satellites, chsWithDev, `الأصل: ${parsed.fileName}`));
      setSatellites(parsed.satellites);
      setChannels(chsWithDev);
      setSelectedSatId('all');
      setCategoryFilter('all');
      setTypeFilter('all');
      setVisibleLimit(PAGE_STEP);
      setSelectedIds(new Set());
      setShowImportDrawer(false);
      appendLog(
        'استيراد من الشات',
        `${parsed.detectedFormat}`,
        parsed.channels.length,
        parsed.satellites.length,
        parsed.fileName
      );
      showToast(
        `تم فتح ${parsed.channels.length} قناة في المحرر للتعديل والتعريب والترتيب.`,
        'success'
      );
      setActiveTab('editor');
    };
    window.addEventListener('editsat:load-dataset', onChatLoadDataset);
    return () => window.removeEventListener('editsat:load-dataset', onChatLoadDataset);
  }, [appendLog, showToast]);

  const handleReparseCurrent = (nextEncoding: EncodingOption, nextProfile: ReceiverProfileId) => {
    if (!dataset?.rawBytes) return;
    const rawBytes = dataset.rawBytes;
    const fileName = dataset.fileName;
    const archiveSourceName = dataset.archiveSourceName;
    const devChName = (config.developerChannelName || config.developerName || 'Esmail Galhoum').trim();
    setImporting(true);
    window.setTimeout(() => {
      try {
        const parsed = parseReceiverBytes(
          fileName,
          rawBytes,
          {
            profile: nextProfile,
            encoding: nextEncoding,
            developerName: config.developerName || 'Esmail Galhoum',
            developerChannelName: devChName,
            autoAddDevChannel: true,
            preserveOriginalStrictly: false,
          },
          archiveSourceName
        );
        setDataset(parsed);
        if (parsed.channels.length > 0) {
          setOriginalSnapshot(cloneSnapshot(parsed.satellites, parsed.channels, `الأصل: ${parsed.fileName}`));
          setSatellites(parsed.satellites);
          setChannels(parsed.channels);
          setSelectedSatId('all');
          appendLog(
            'إعادة قراءة بترميز مختلف',
            `${parsed.encodingUsed}`,
            parsed.channels.length,
            parsed.satellites.length,
            parsed.fileName
          );
          showToast(`تمت إعادة القراءة بترميز ${parsed.encodingUsed} (${parsed.channels.length} قناة).`, 'success');
        } else {
          showToast(parsed.warnings[0] || 'لم تُكتشف قنوات واضحة بهذا الترميز.', 'error');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذرت إعادة قراءة الملف.', 'error');
      } finally {
        setImporting(false);
      }
    }, 16);
  };

  // Automatically keep Esmail Galhoum pinned at the very end of every loaded satellite
  useEffect(() => {
    if (satellites.length === 0 || channels.length === 0) return;
    const devChName = (config.developerChannelName || config.developerName || 'Esmail Galhoum').trim();
    const devLower = devChName.toLowerCase();
    const lastBySat = new Map<string, Channel>();
    for (const ch of channels) {
      lastBySat.set(ch.satelliteId, ch);
    }
    const needsPin = satellites.some((sat) => {
      const last = lastBySat.get(sat.id);
      return !last || (!last.isDeveloperChannel && last.name.trim().toLowerCase() !== devLower);
    });
    if (!needsPin) return;
    setChannels((prev) =>
      ensureDeveloperChannelOnSatellites(
        prev,
        satellites,
        devChName,
        config.developerName || 'Esmail Galhoum',
        true
      )
    );
  }, [satellites, channels, config.developerChannelName, config.developerName]);

  const handleInspectEncodings = useCallback(() => {
    if (!dataset?.rawBytes) return [];
    return inspectEncodings(dataset.rawBytes, config.developerName);
  }, [dataset?.rawBytes, config.developerName]);

  // Channel mutations (strictly non-destructive, undoable, NO forced dev channel)
  const handleSaveChannel = (ch: Channel) => {
    const exists = channels.some((x) => x.id === ch.id);
    const nextChannels = exists
      ? channels.map((x) => (x.id === ch.id ? ch : x))
      : [...channels, { ...ch, originalName: ch.originalName || ch.name }];
    commitWorkspace(satellites, nextChannels, exists ? `تعديل قناة: ${ch.name}` : `إضافة قناة: ${ch.name}`, 'edit');
    setShowChannelModal(false);
    setEditingChannel(null);
    showToast('تم حفظ القناة.', 'success');
  };

  const handleAddFrequencyChannel = (item: FrequencyItem) => {
    const targetSatName = item.satellite?.trim() || 'Nilesat 7°W';
    const satKey = targetSatName.toLowerCase();
    let matchedSat = satellites.find(
      (s) =>
        s.name.toLowerCase() === satKey ||
        satKey.includes(s.name.toLowerCase()) ||
        s.name.toLowerCase().includes(satKey.split(' ')[0])
    );
    const nextSats = matchedSat
      ? satellites
      : [...satellites, (matchedSat = { id: makeId('sat'), name: targetSatName, position: '' })];

    const freqNum = Number(String(item.frequency).replace(/[^\d]/g, '')) || 0;
    const srNum = Number(String(item.symbolRate).replace(/[^\d]/g, '')) || 27500;
    const polarUpper = String(item.polar || 'H').toUpperCase();
    const polar: Polarization = polarUpper === 'V' || polarUpper === 'L' || polarUpper === 'R' ? polarUpper : 'H';
    const qUpper = String(item.quality || 'HD').toUpperCase();
    const quality: ChannelQuality =
      qUpper === '4K' ? '4K' : qUpper === 'UHD' ? 'UHD' : qUpper === 'SD' ? 'SD' : 'HD';

    const newChannel: Channel = {
      id: makeId('ch'),
      order: channels.length + 1,
      name: item.channelName.trim(),
      originalName: item.channelName.trim(),
      satelliteId: matchedSat.id,
      satelliteName: matchedSat.name,
      frequency: freqNum,
      symbolRate: srNum,
      polar,
      type: item.type === 'radio' ? 'radio' : 'tv',
      quality,
      category: item.type === 'radio' ? 'راديو' : guessCategory(item.channelName),
      provider: config.developerName,
      favorite: false,
      locked: false,
      scrambled: Boolean(item.encryption && !/مفتوح|fta/i.test(item.encryption)),
    };

    commitWorkspace(nextSats, [...channels, newChannel], `إضافة قناة من الترددات: ${newChannel.name}`, 'edit');
    showToast(`تمت إضافة "${newChannel.name}" (${freqNum} ${polar} ${srNum}).`, 'success');
  };

  const handleDeleteChannel = useCallback(
    (id: string) => {
      const target = channels.find((c) => c.id === id);
      commitWorkspace(
        satellites,
        channels.filter((c) => c.id !== id),
        `حذف قناة: ${target?.name || ''}`,
        'delete'
      );
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
    [satellites, channels, commitWorkspace]
  );

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    commitWorkspace(
      satellites,
      channels.filter((c) => !selectedIds.has(c.id)),
      `حذف ${count} قناة محددة`,
      'delete'
    );
    showToast(`تم حذف ${count} قناة.`, 'success');
    setSelectedIds(new Set());
  };

  const handleBulkToggleFav = () => {
    if (selectedIds.size === 0) return;
    const anyNotFav = channels.some((c) => selectedIds.has(c.id) && !c.favorite);
    commitWorkspace(
      satellites,
      channels.map((c) => (selectedIds.has(c.id) ? { ...c, favorite: anyNotFav } : c)),
      anyNotFav ? `إضافة ${selectedIds.size} قناة للمفضلة` : `إزالة ${selectedIds.size} قناة من المفضلة`,
      'edit'
    );
    showToast(anyNotFav ? 'تمت إضافة المحدد للمفضلة.' : 'تمت إزالة المحدد من المفضلة.', 'success');
  };

  const handleBulkToggleLock = () => {
    if (selectedIds.size === 0) return;
    const anyUnlocked = channels.some((c) => selectedIds.has(c.id) && !c.locked);
    commitWorkspace(
      satellites,
      channels.map((c) => (selectedIds.has(c.id) ? { ...c, locked: anyUnlocked } : c)),
      anyUnlocked ? `قفل ${selectedIds.size} قناة` : `إلغاء قفل ${selectedIds.size} قناة`,
      'edit'
    );
    showToast(anyUnlocked ? 'تم قفل القنوات المحددة.' : 'تم فتح قفل القنوات المحددة.', 'success');
  };

  const handleBulkRenumber = () => {
    const next = channels.map((c, idx) => ({ ...c, order: idx + 1 }));
    commitWorkspace(satellites, next, 'إعادة ترقيم القنوات تسلسلياً', 'sort');
    showToast('تمت إعادة ترقيم القنوات بالترتيب الحالي.', 'success');
  };

  const handleBulkMove = (dir: 'up' | 'down') => {
    if (selectedIds.size === 0) return;
    const copy = [...channels];
    if (dir === 'up') {
      for (let i = 1; i < copy.length; i++) {
        if (selectedIds.has(copy[i].id) && !selectedIds.has(copy[i - 1].id)) {
          [copy[i - 1], copy[i]] = [copy[i], copy[i - 1]];
        }
      }
    } else {
      for (let i = copy.length - 2; i >= 0; i--) {
        if (selectedIds.has(copy[i].id) && !selectedIds.has(copy[i + 1].id)) {
          [copy[i + 1], copy[i]] = [copy[i], copy[i + 1]];
        }
      }
    }
    const renumbered = copy.map((c, idx) => ({ ...c, order: idx + 1 }));
    commitWorkspace(
      satellites,
      renumbered,
      dir === 'up' ? `تحريك ${selectedIds.size} قناة لأعلى` : `تحريك ${selectedIds.size} قناة لأسفل`,
      'sort'
    );
  };

  const handleMoveChannel = useCallback(
    (id: string, dir: 'up' | 'down') => {
      const idx = channels.findIndex((c) => c.id === id);
      if (idx === -1) return;
      const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= channels.length) return;
      const copy = [...channels];
      [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
      const renumbered = copy.map((c, i) => ({ ...c, order: i + 1 }));
      commitWorkspace(satellites, renumbered, 'تحريك قناة', 'sort');
    },
    [satellites, channels, commitWorkspace]
  );

  const handleToggleFav = useCallback(
    (id: string) => {
      setChannels((prev) => prev.map((c) => (c.id === id ? { ...c, favorite: !c.favorite } : c)));
    },
    []
  );

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Satellite mutations
  const handleAddSatellite = (sat: Satellite) => {
    commitWorkspace([...satellites, sat], channels, `إضافة قمر: ${sat.name}`, 'edit');
    showToast(`تم إضافة القمر ${sat.name}.`, 'success');
  };

  const handleUpdateSatellite = (sat: Satellite) => {
    const nextSats = satellites.map((s) => (s.id === sat.id ? sat : s));
    const nextChs = channels.map((c) => (c.satelliteId === sat.id ? { ...c, satelliteName: sat.name } : c));
    commitWorkspace(nextSats, nextChs, `تعديل قمر: ${sat.name}`, 'edit');
    showToast('تم تحديث بيانات القمر.', 'success');
  };

  const handleDeleteSatellite = (satId: string, moveToId: string | null) => {
    const nextSats = satellites.filter((s) => s.id !== satId);
    const nextChs = !moveToId
      ? channels.filter((c) => c.satelliteId !== satId)
      : (() => {
          const target = nextSats.find((s) => s.id === moveToId);
          if (!target) return channels.filter((c) => c.satelliteId !== satId);
          return channels.map((c) =>
            c.satelliteId === satId
              ? { ...c, satelliteId: target.id, satelliteName: target.name }
              : c
          );
        })();
    if (selectedSatId === satId) setSelectedSatId('all');
    commitWorkspace(nextSats, nextChs, 'حذف قمر', 'delete');
    showToast('تم حذف القمر.', 'success');
  };

  // Optional Arabize apply & revert callbacks
  const handleApplyArabizeNames = useCallback(
    (updates: Record<string, string>, label: string) => {
      const next = channels.map((ch) => {
        const translated = updates[ch.id];
        if (translated && translated !== ch.name) {
          return { ...ch, originalName: ch.originalName || ch.name, name: translated };
        }
        return ch;
      });
      commitWorkspace(satellites, next, label, 'arabize');
    },
    [satellites, channels, commitWorkspace]
  );

  const handleRevertArabization = useCallback(() => {
    let reverted = 0;
    const next = channels.map((ch) => {
      if (ch.originalName && ch.originalName !== ch.name) {
        reverted++;
        return { ...ch, name: ch.originalName };
      }
      return ch;
    });
    if (reverted > 0) {
      commitWorkspace(satellites, next, `إرجاع ${reverted} قناة للاسم الأصلي`, 'restore');
      showToast(`تم إرجاع ${reverted} قناة للاسم الأصلي.`, 'success');
    } else {
      showToast('لا توجد قنوات معرّبة لإرجاعها للأصل.', 'info');
    }
  }, [satellites, channels, commitWorkspace, showToast]);

  const revertableCount = useMemo(
    () => channels.filter((ch) => ch.originalName && ch.originalName !== ch.name).length,
    [channels]
  );

  // Quick Smart Sort from editor toolbar
  const handleSmartSort = (targetSatId: string) => {
    const scopeCount = channels.filter((c) => targetSatId === 'all' || c.satelliteId === targetSatId).length;
    if (scopeCount === 0) {
      showToast('لا توجد قنوات لترتيبها.', 'info');
      return;
    }
    const sorted = smartSortChannels(channels, targetSatId).map((c, idx) => ({ ...c, order: idx + 1 }));
    commitWorkspace(satellites, sorted, `ترتيب قياسي ذكي (${scopeCount} قناة)`, 'sort');
    setCategoryFilter('all');
    setVisibleLimit(PAGE_STEP);
    showToast(`تم الترتيب القياسي لـ ${scopeCount} قناة بنجاح.`, 'success');
  };

  // Filtered channels
  const filteredChannels = useMemo(() => {
    return channels.filter((ch) => {
      if (selectedSatId !== 'all' && ch.satelliteId !== selectedSatId) return false;
      if (categoryFilter !== 'all' && ch.category !== categoryFilter) return false;
      if (typeFilter === 'tv' && ch.type !== 'tv') return false;
      if (typeFilter === 'radio' && ch.type !== 'radio') return false;
      if (typeFilter === 'hd' && ch.quality === 'SD') return false;
      if (typeFilter === 'fav' && !ch.favorite) return false;
      if (searchQuery) {
        const hay = `${ch.name} ${ch.originalName || ''} ${ch.satelliteName} ${ch.frequency} ${ch.category}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });
  }, [channels, selectedSatId, categoryFilter, typeFilter, searchQuery]);

  const visibleChannels = useMemo(
    () => filteredChannels.slice(0, visibleLimit),
    [filteredChannels, visibleLimit]
  );

  const hdCount = useMemo(() => channels.filter((c) => c.quality !== 'SD').length, [channels]);
  const tpCount = useMemo(() => {
    const s = new Set<string>();
    for (const c of channels) {
      if (c.frequency > 0) s.add(`${c.satelliteId}-${c.frequency}-${c.polar}`);
    }
    return s.size;
  }, [channels]);

  // 13-Section Navigation Definition (+ owner for owner)
  const navItems: NavItemDef[] = useMemo(() => {
    const nl = { ...DEFAULT_APP_CONFIG.navLabels, ...(config.navLabels || {}) };
    const list: NavItemDef[] = [
      { id: 'editor', label: nl.editor, shortLabel: 'القنوات', icon: Tv, group: 'editor' },
      { id: 'arabize', label: nl.arabize, shortLabel: 'تعريب', icon: Languages, group: 'editor' },
      { id: 'sorting', label: nl.sorting, shortLabel: 'الترتيب', icon: ListOrdered, group: 'editor' },
      { id: 'duplicates', label: nl.duplicates, shortLabel: 'المكرر', icon: CopyCheck, group: 'editor' },
      { id: 'merge', label: nl.merge, shortLabel: 'دمج', icon: GitMerge, group: 'editor' },
      { id: 'converter', label: nl.converter, shortLabel: 'تحويل', icon: ArrowLeftRight, group: 'editor' },
      { id: 'transfer', label: nl.transfer, shortLabel: 'نقل قمر', icon: Send, group: 'editor' },
      { id: 'satellites', label: nl.satellites, shortLabel: 'الأقمار', icon: Globe2, group: 'encyclopedia' },
      { id: 'devices', label: nl.devices, shortLabel: 'الأجهزة', icon: Cpu, group: 'encyclopedia' },
      ...(isOwnerPanelUnlocked || config.showFirmwareTab
        ? [{ id: 'firmware' as const, label: nl.firmware, shortLabel: 'السوفتات', icon: FolderArchive, group: 'encyclopedia' as const }]
        : []),
      { id: 'codes', label: nl.codes, shortLabel: 'الأكواد', icon: KeyRound, group: 'tools' },
      { id: 'ai', label: nl.ai, shortLabel: 'AI', icon: Sparkles, group: 'tools' },
      { id: 'history', label: nl.history, shortLabel: 'السجل', icon: History, group: 'tools' },
    ];
    if (isOwnerPanelUnlocked) {
      list.push({ id: 'owner', label: nl.owner, shortLabel: 'المالك', icon: Shield, group: 'owner' });
    }
    const order = config.navOrder && config.navOrder.length > 0 ? config.navOrder : DEFAULT_APP_CONFIG.navOrder || [];
    const rank = new Map<AppTab, number>();
    order.forEach((id, idx) => rank.set(id, idx));
    return [...list].sort((a, b) => {
      if (a.id === 'owner') return 1;
      if (b.id === 'owner') return -1;
      return (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99);
    });
  }, [config.navLabels, config.navOrder, config.showFirmwareTab, isOwnerPanelUnlocked]);

  const navGroups = useMemo(
    () => [
      { id: 'editor', title: 'التحرير والملفات' },
      { id: 'encyclopedia', title: 'الموسوعة والبحث' },
      { id: 'tools', title: 'الأدوات والسجل' },
      ...(isOwnerPanelUnlocked ? [{ id: 'owner', title: 'الإدارة' }] : []),
    ],
    [isOwnerPanelUnlocked]
  );

  // Keep current page URL hash + localStorage synchronized across refreshes
  useEffect(() => {
    if (!session) return;
    if ((activeTab === 'owner' && !isOwnerPanelUnlocked) || (activeTab === 'firmware' && !isOwnerPanelUnlocked && !config.showFirmwareTab)) {
      if (authReady && ownerCheckDone) {
        setActiveTab('satellites');
      }
      return;
    }
    try {
      localStorage.setItem(LS_ACTIVE_TAB_KEY, activeTab);
      if (window.location.hash !== `#${activeTab}`) {
        window.history.replaceState(null, '', `#${activeTab}`);
      }
    } catch {
      // ignore
    }
  }, [activeTab, session, isOwnerPanelUnlocked, config.showFirmwareTab, authReady, ownerCheckDone]);

  if ((!authReady || !ownerCheckDone) && (!session || session.mode === 'owner')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--sat-canvas)]">
        <Loader2 className="w-8 h-8 animate-spin sat-text-primary" />
      </div>
    );
  }

  if (!session) {
    return (
      <LoginScreen
        config={config}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  if (config.maintenanceMode && !isOwnerPanelUnlocked) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--sat-canvas)]">
        <div className="max-w-md w-full sat-card rounded-3xl p-8 text-center space-y-4">
          <div className="flex justify-center">
            <div className="rounded-2xl bg-white px-3 py-1.5 shadow-sm border border-slate-200/80">
              <img
                src="/logo-editsat.png"
                alt={config.appName}
                className="h-14 w-auto object-contain"
                draggable={false}
              />
            </div>
          </div>
          <h1 className="sr-only">{config.appName}</h1>
          <p className="text-sm text-[var(--sat-text-muted)] leading-relaxed">{config.maintenanceMessage}</p>
          <ContactFooter
            title={config.contactFooterText}
            whatsappLink={config.whatsappLink}
            telegramLink={config.telegramLink}
            developerName={config.developerName}
            compact
          />
          {isOwnerPanelUnlocked && (
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[42px] px-5 rounded-xl border border-[var(--sat-border)] text-xs font-bold cursor-pointer"
            >
              تسجيل الخروج
            </button>
          )}
        </div>
      </div>
    );
  }

  const origExtLabel = dataset?.fileExtension ? `.${dataset.fileExtension}` : '.xml';

  const mobilePrimaryIds: AppTab[] =
    config.mobileNavOrder && config.mobileNavOrder.length === 4
      ? config.mobileNavOrder
      : ['editor', 'satellites', 'devices', 'ai'];

  return (
    <div dir="rtl" className="min-h-screen flex bg-[var(--sat-canvas)] text-[var(--sat-text)]">
      {/* Desktop Collapsible RTL Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen border-l border-[var(--sat-border)] bg-[var(--sat-surface)] transition-all duration-200 z-30 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-3 flex items-center justify-between border-b border-[var(--sat-border)] gap-2">
          {!sidebarCollapsed && (
            <div className="min-w-0 flex items-center gap-2">
              <div className="rounded-xl bg-white px-2 py-1 shadow-sm border border-slate-200/80 shrink-0">
                <img
                  src="/logo-editsat.png"
                  alt={config.appName}
                  className="h-7 w-auto object-contain"
                  draggable={false}
                />
              </div>
              <div className="text-[10px] font-bold leading-tight sat-text-accent truncate">
                {config.developerName}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'توسيع القائمة' : 'طي القائمة'}
            title={sidebarCollapsed ? 'توسيع القائمة' : 'طي القائمة'}
            className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:bg-[var(--sat-primary-soft)] sat-text-primary transition cursor-pointer mx-auto"
          >
            {sidebarCollapsed ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
          {navGroups.map((grp) => {
            const groupItems = navItems.filter((i) => i.group === grp.id);
            if (groupItems.length === 0) return null;
            return (
              <div key={grp.id} className="space-y-1">
                {!sidebarCollapsed && (
                  <div className="px-3 pb-1 text-[11px] font-bold text-[var(--sat-text-muted)]">
                    {grp.title}
                  </div>
                )}
                {groupItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      title={item.label}
                      className={`w-full min-h-[42px] px-3 rounded-xl text-[13px] font-bold flex items-center gap-2.5 transition cursor-pointer whitespace-nowrap ${
                        sidebarCollapsed ? 'justify-center px-0' : ''
                      } ${
                        active
                          ? 'sat-btn-primary shadow-sm'
                          : 'text-[var(--sat-text-muted)] hover:bg-[var(--sat-primary-soft)] hover:text-[var(--sat-primary)]'
                      }`}
                    >
                      <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2.25 : 1.9} />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
        <div className="p-2.5 border-t border-[var(--sat-border)] shrink-0">
          <button
            type="button"
            onClick={handleLogout}
            title="تسجيل الخروج"
            className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-bold flex items-center gap-2.5 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition cursor-pointer whitespace-nowrap ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>تسجيل الخروج</span>}
          </button>
          {!sidebarCollapsed && (
            <div dir="ltr" className="text-center font-mono-data text-[10px] font-semibold text-[var(--sat-text-muted)] pt-2">
              EditSat v{APP_VERSION}
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 bg-[var(--sat-surface)]/95 backdrop-blur-md border-b border-[var(--sat-border)] shadow-sm px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden flex items-center gap-2 min-w-0">
              <div className="rounded-lg bg-white px-1.5 py-0.5 shadow-sm border border-slate-200/80 shrink-0">
                <img
                  src="/logo-editsat.png"
                  alt={config.appName}
                  className="h-7 w-auto object-contain"
                  draggable={false}
                />
              </div>
              <div className="text-[11px] font-bold leading-tight sat-text-accent truncate">
                {navItems.find((i) => i.id === activeTab)?.label}
              </div>
            </div>
            <div className="hidden lg:flex items-center gap-2 min-w-0 text-xs">
              <span className="font-extrabold text-sm text-[var(--sat-text)] truncate">
                {navItems.find((i) => i.id === activeTab)?.label}
              </span>
              {dataset && (
                <>
                  <span className="text-[var(--sat-border)]">|</span>
                  <span dir="ltr" className="font-mono-data text-[var(--sat-text-muted)] truncate max-w-[200px]">
                    {dataset.fileName}
                  </span>
                  <span className="text-[var(--sat-text-muted)]">· {dataset.detectedFormat}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="تراجع"
              aria-label="تراجع"
              className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center disabled:opacity-35 hover:bg-[var(--sat-primary-soft)] sat-text-primary transition cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="إعادة"
              aria-label="إعادة"
              className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center disabled:opacity-35 hover:bg-[var(--sat-primary-soft)] sat-text-primary transition cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            {originalSnapshot && (
              <button
                type="button"
                onClick={handleRestoreOriginal}
                title="استرجاع النسخة الأصلية للملف"
                aria-label="استرجاع النسخة الأصلية للملف"
                className="hidden sm:inline-flex min-h-[40px] px-3 rounded-xl sat-btn-soft-accent text-xs font-bold items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>الأصل</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(true)}
              title="دليل الاستخدام"
              aria-label="دليل الاستخدام"
              className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:bg-[var(--sat-primary-soft)] sat-text-primary transition cursor-pointer"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              title="تبديل المظهر"
              aria-label="تبديل المظهر"
              className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:brightness-95 transition cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4 sat-text-accent" /> : <Moon className="w-4 h-4 sat-text-primary" />}
            </button>
            {isOwnerPanelUnlocked && (
              <button
                type="button"
                onClick={handleLogout}
                title="خروج المالك"
                aria-label="خروج المالك"
                className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:brightness-95 transition cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Live Subscription Duration & Phone Binding Bar (for code users — NO logout) */}
        {session.mode === 'code' && (() => {
          void codeTick;
          const cd = computeCountdown(session.expiresAt ?? null);
          const expiryDateStr = session.expiresAt
            ? new Date(session.expiresAt).toLocaleDateString('ar-EG', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })
            : null;
          const toneCls =
            cd.status === 'expired'
              ? 'bg-[var(--sat-danger-soft)] border-[var(--sat-danger)]/25 sat-text-danger'
              : cd.status === 'expiring_soon'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
              : 'bg-[var(--sat-surface)] border-[var(--sat-border)] text-[var(--sat-text)]';
          return (
            <div className={`border-b px-3 sm:px-6 py-2 ${toneCls}`}>
              <div className="max-w-6xl mx-auto flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setShowCodeModal(true)}
                  className="min-w-0 flex items-center gap-2 text-right hover:opacity-85 transition cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 sat-text-primary shrink-0" />
                  <span className="font-bold truncate">
                    {cd.status === 'permanent' ? 'اشتراك دائم' : `متبقي: ${cd.label}`}
                  </span>
                  {expiryDateStr && (
                    <span className="text-[var(--sat-text-muted)] truncate hidden sm:inline">
                      · ينتهي: {expiryDateStr}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                    <Lock className="w-3 h-3" />
                    <span className="hidden xs:inline">مربوط بهاتفك</span>
                  </span>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  {expiryDateStr && (
                    <span className="text-[11px] text-[var(--sat-text-muted)] sm:hidden">
                      {expiryDateStr}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowCodeModal(true)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition cursor-pointer ${
                      session.passkeyEnabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-[var(--sat-primary)]/30 bg-[var(--sat-primary-soft)] sat-text-primary'
                    }`}
                  >
                    <Fingerprint className="w-3.5 h-3.5" />
                    <span>{session.passkeyEnabled ? 'البصمة مفعّلة' : 'البصمة'}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Optional Owner Announcement */}
        {config.showAnnouncement && config.announcement.trim() && (
          <div className="bg-[var(--sat-accent-soft)] border-b border-[var(--sat-accent)]/25 px-4 py-2 text-center text-xs font-bold sat-text-accent">
            {config.announcement}
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 pt-4 pb-52 lg:pb-24 space-y-5">
          {/* EDITOR TAB (Channels + Inline Import + Bulk Ops + Original Preservation) */}
          {activeTab === 'editor' && (
            <div className="space-y-4 sat-fade-in">
              {/* Custom Owner Links strip */}
              {config.customLinks.filter((l) => l.title.trim() && sanitizeExternalUrl(l.url)).length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {config.customLinks
                    .map((lnk) => ({ ...lnk, safeUrl: sanitizeExternalUrl(lnk.url) }))
                    .filter((lnk) => lnk.title.trim() && lnk.safeUrl)
                    .map((lnk) => (
                      <a
                        key={lnk.id}
                        href={lnk.safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold sat-card rounded-xl px-3 py-1.5 hover:border-[var(--sat-primary)] sat-text-primary"
                      >
                        {lnk.title}
                      </a>
                    ))}
                </div>
              )}

              {/* Compact Primary Action + Live Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportDrawer((v) => !v)}
                    className="min-h-[40px] px-3.5 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <FileUp className="w-4 h-4 shrink-0" />
                    <span>{showImportDrawer ? 'إغلاق الرفع' : 'رفع ملف'}</span>
                  </button>
                  {dataset?.rawBytes && (
                    <button
                      type="button"
                      onClick={() => setShowImportDrawer((v) => !v)}
                      className="min-h-[40px] px-3 rounded-xl sat-card text-xs font-extrabold inline-flex items-center gap-1.5 hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                    >
                      <Search className="w-3.5 h-3.5 sat-text-primary shrink-0" />
                      <span>الترميز ({dataset.encodingUsed})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChannel(null);
                      setShowChannelModal(true);
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl sat-card text-xs font-extrabold inline-flex items-center gap-1.5 hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 sat-text-primary shrink-0" />
                    <span>إضافة قناة</span>
                  </button>
                </div>
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--sat-text-muted)] tabular-nums">
                  <span className="text-[var(--sat-text)]">{channels.length} قناة</span>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span>{satellites.length} قمر</span>
                  <span aria-hidden="true" className="opacity-40 hidden sm:inline">·</span>
                  <span className="hidden sm:inline">{tpCount} تردد</span>
                  <span aria-hidden="true" className="opacity-40 hidden md:inline">·</span>
                  <span className="hidden md:inline sat-text-primary">{hdCount} HD</span>
                </div>
              </div>

              {/* Inline ImportView Drawer */}
              {showImportDrawer && (
                <div className="sat-card rounded-2xl p-3 sm:p-4 border-[var(--sat-primary)]/30">
                  <ImportView
                    profile={profile}
                    encoding={encoding}
                    currentDataset={dataset}
                    importing={importing}
                    onChangeProfile={setProfile}
                    onChangeEncoding={setEncoding}
                    onFileSelected={handleFileSelected}
                    onReparseCurrent={handleReparseCurrent}
                    onInspectEncodings={handleInspectEncodings}
                  />
                </div>
              )}

              {/* Active Satellite Breadcrumb */}
              {selectedSatId !== 'all' && (
                <div className="flex items-center justify-between gap-2 px-1">
                  <button
                    type="button"
                    onClick={() => setSelectedSatId('all')}
                    className="text-xs font-bold sat-text-primary inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                    <span>كل الأقمار</span>
                  </button>
                  <span className="text-xs font-extrabold text-[var(--sat-text)]">
                    {satellites.find((s) => s.id === selectedSatId)?.name}
                  </span>
                </div>
              )}

              {/* Streamlined Search & Controls Card */}
              <div className="sat-card rounded-2xl p-3 space-y-2.5">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-4 h-4 text-[var(--sat-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="ابحث باسم القناة أو التردد..."
                      className="w-full min-h-[40px] pr-9 pl-8 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]/25 focus:border-[var(--sat-primary)]"
                    />
                    {searchInput && (
                      <button
                        type="button"
                        onClick={() => setSearchInput('')}
                        aria-label="مسح البحث"
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 p-0.5 text-[var(--sat-text-muted)] hover:text-[var(--sat-text)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedSatId}
                    onChange={(e) => {
                      setSelectedSatId(e.target.value);
                      setVisibleLimit(PAGE_STEP);
                    }}
                    aria-label="تصفية حسب القمر"
                    className="min-h-[40px] max-w-[170px] sm:max-w-[200px] px-2.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-xs font-bold"
                  >
                    <option value="all">كل الأقمار ({satellites.length})</option>
                    {satellites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Row 1: Channel Type Tabs (all visible, zero scrolling) */}
                <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[var(--sat-surface-muted)] border border-[var(--sat-border)]">
                  {(
                    [
                      ['all', 'الكل'],
                      ['tv', 'تلفزيون'],
                      ['radio', 'راديو'],
                      ['hd', 'HD'],
                      ['fav', 'المفضلة'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTypeFilter(val)}
                      className={`min-h-[34px] px-1 rounded-lg text-[11px] sm:text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                        typeFilter === val
                          ? 'bg-[var(--sat-surface)] text-[var(--sat-primary)] shadow-xs border border-[var(--sat-border)]'
                          : 'text-[var(--sat-text-muted)] hover:text-[var(--sat-text)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Row 2: Primary Actions Directly Visible (Arabize · Sort · Tools · View) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {config.enableArabize && (
                    <button
                      type="button"
                      onClick={() => setShowArabizeModal((v) => !v)}
                      className="min-h-[38px] px-2.5 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Languages className="w-3.5 h-3.5 shrink-0" />
                      <span>تعريب ذكي</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSmartSort(selectedSatId)}
                    className="min-h-[38px] px-2.5 rounded-xl sat-btn-soft-primary border border-[var(--sat-primary)]/20 text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <ListOrdered className="w-3.5 h-3.5 shrink-0" />
                    <span>ترتيب قياسي</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEditorTools((v) => !v)}
                    className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition ${
                      showEditorTools || categoryFilter !== 'all' || selectedIds.size > 0
                        ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] sat-text-primary'
                        : 'border-[var(--sat-border)] sat-surface-muted text-[var(--sat-text)]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>أدوات وتحديد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode((m) => (m === 'cards' ? 'table' : 'cards'))}
                    className="min-h-[38px] px-2.5 rounded-xl border border-[var(--sat-border)] sat-surface-muted text-xs font-bold text-[var(--sat-text)] inline-flex items-center justify-center gap-1.5 whitespace-nowrap hover:border-[var(--sat-primary)] cursor-pointer"
                  >
                    {viewMode === 'cards' ? <List className="w-3.5 h-3.5 shrink-0" /> : <LayoutGrid className="w-3.5 h-3.5 shrink-0" />}
                    <span>{viewMode === 'cards' ? 'عرض جدول' : 'عرض بطاقات'}</span>
                  </button>
                </div>

                {showArabizeModal && config.enableArabize && (
                  <ArabizeView
                    channels={channels}
                    satellites={satellites}
                    selectedSatId={selectedSatId}
                    onApplyNames={handleApplyArabizeNames}
                    onRevertAll={handleRevertArabization}
                    notify={showToast}
                    inlineBar
                    autoStart
                    onClose={() => setShowArabizeModal(false)}
                  />
                )}

                {/* Collapsible Advanced Tools & Bulk Actions Drawer */}
                {(showEditorTools || selectedIds.size > 0) && (
                  <div className="pt-2.5 border-t border-[var(--sat-border)] space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={categoryFilter}
                        onChange={(e) => {
                          setCategoryFilter(e.target.value);
                          setVisibleLimit(PAGE_STEP);
                        }}
                        aria-label="تصفية حسب التصنيف"
                        className="min-h-[36px] px-2.5 rounded-lg border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-xs font-bold"
                      >
                        <option value="all">كل الفئات</option>
                        {CHANNEL_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      {channels.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const saved = saveMasterReference(
                              selectedSatId === 'all' ? channels : channels.filter((c) => c.satelliteId === selectedSatId),
                              dataset?.fileName || 'ملف مرجعي'
                            );
                            setMasterRef(saved);
                            showToast(`تم تثبيت ${saved.count} قناة كملف مرجعي للترتيب.`, 'success');
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg sat-surface-muted border border-[var(--sat-border)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pin className="w-3.5 h-3.5 text-[var(--sat-primary)]" />
                          <span>تثبيت كمرجع</span>
                        </button>
                      )}
                      {masterRef && channels.length > 0 && (
                        <div className="inline-flex items-center rounded-lg border border-emerald-500/35 bg-emerald-500/10 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => {
                              const next = applyMasterReferenceOrder(channels, masterRef, selectedSatId);
                              commitWorkspace(satellites, next, `ترتيب حسب المرجع (${masterRef.fileName})`, 'sort');
                              showToast(`تم ترتيب القنوات حسب المرجع: ${masterRef.fileName}`, 'success');
                            }}
                            className="min-h-[36px] px-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ListOrdered className="w-3.5 h-3.5" />
                            <span>حسب المرجع ({masterRef.count})</span>
                          </button>
                          <button
                            type="button"
                            title="إلغاء الملف المرجعي"
                            onClick={() => {
                              clearMasterReference();
                              setMasterRef(null);
                              showToast('تم إلغاء الملف المرجعي.', 'info');
                            }}
                            className="min-h-[36px] px-2 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      {revertableCount > 0 && (
                        <button
                          type="button"
                          onClick={handleRevertArabization}
                          className="min-h-[36px] px-2.5 rounded-lg sat-btn-soft-accent text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>إلغاء التعريب ({revertableCount})</span>
                        </button>
                      )}
                      {originalSnapshot && (
                        <button
                          type="button"
                          onClick={handleRestoreOriginal}
                          className="min-h-[36px] px-2.5 rounded-lg sat-surface-muted border border-[var(--sat-border)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>الأصل</span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--sat-border)]">
                      <span className="text-xs font-bold text-[var(--sat-text-muted)] tabular-nums">
                        محدد: <span className="text-[var(--sat-primary)]">{selectedIds.size}</span> من {filteredChannels.length}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedIds.size === visibleChannels.length && visibleChannels.length > 0) {
                              setSelectedIds(new Set());
                            } else {
                              setSelectedIds(new Set(visibleChannels.map((c) => c.id)));
                            }
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg sat-surface-muted text-xs font-bold cursor-pointer"
                        >
                          {selectedIds.size === visibleChannels.length && visibleChannels.length > 0 ? 'إلغاء التحديد' : 'تحديد الكل'}
                        </button>
                        {selectedIds.size > 0 && (
                          <>
                            <button type="button" onClick={() => handleBulkMove('up')} className="min-h-[34px] px-2.5 rounded-lg sat-surface-muted text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                              <ArrowUp className="w-3.5 h-3.5" />
                              <span>أعلى</span>
                            </button>
                            <button type="button" onClick={() => handleBulkMove('down')} className="min-h-[34px] px-2.5 rounded-lg sat-surface-muted text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                              <ArrowDown className="w-3.5 h-3.5" />
                              <span>أسفل</span>
                            </button>
                            <button type="button" onClick={handleBulkToggleFav} className="min-h-[34px] px-2.5 rounded-lg sat-surface-muted text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                              <Star className="w-3.5 h-3.5" />
                              <span>مفضلة</span>
                            </button>
                            <button type="button" onClick={handleBulkToggleLock} className="min-h-[34px] px-2.5 rounded-lg sat-surface-muted text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                              <Lock className="w-3.5 h-3.5" />
                              <span>قفل</span>
                            </button>
                            <button type="button" onClick={handleBulkRenumber} className="min-h-[34px] px-2.5 rounded-lg sat-surface-muted text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                              <Hash className="w-3.5 h-3.5" />
                              <span>ترقيم</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const subset = channels.filter((c) => selectedIds.has(c.id));
                                exportAsCsv(subset, 'EditSat_selected.csv');
                                showToast(`تم تصدير ${subset.length} قناة بصيغة CSV.`, 'success');
                              }}
                              className="min-h-[34px] px-2.5 rounded-lg sat-surface-muted text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>CSV</span>
                            </button>
                            <button type="button" onClick={handleBulkDelete} className="min-h-[34px] px-3 rounded-lg sat-btn-danger text-xs font-bold inline-flex items-center gap-1 cursor-pointer">
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Channels List */}
              {filteredChannels.length === 0 ? (
                <div className="sat-card rounded-2xl p-10 text-center space-y-3">
                  <p className="text-sm font-bold text-[var(--sat-text-muted)]">
                    لا توجد قنوات مطابقة للبحث.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowImportDrawer(true)}
                    className="min-h-[42px] px-5 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <FileUp className="w-4 h-4" />
                    <span>رفع ملف قنوات</span>
                  </button>
                </div>
              ) : viewMode === 'cards' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {visibleChannels.map((ch, idx) => (
                    <ChannelCard
                      key={ch.id}
                      channel={ch}
                      index={idx}
                      selected={selectedIds.has(ch.id)}
                      compact={config.cardsDensity === 'compact'}
                      onToggleSelect={handleToggleSelect}
                      onEdit={(c) => {
                        setEditingChannel(c);
                        setShowChannelModal(true);
                      }}
                      onDelete={handleDeleteChannel}
                      onMove={handleMoveChannel}
                      onToggleFav={handleToggleFav}
                    />
                  ))}
                </div>
              ) : (
                <div className="sat-card rounded-2xl overflow-x-auto">
                  <table className="w-full text-right">
                    <thead>
                      <tr className="border-b border-[var(--sat-border)] text-xs text-[var(--sat-text-muted)]">
                        <th className="px-2 py-2.5 w-8"></th>
                        <th className="px-2 py-2.5 w-10">#</th>
                        <th className="px-2 py-2.5">القناة</th>
                        <th className="px-2 py-2.5 hidden sm:table-cell">القمر</th>
                        <th className="px-2 py-2.5">التردد</th>
                        <th className="px-2 py-2.5 hidden md:table-cell">الجودة</th>
                        <th className="px-2 py-2.5 hidden lg:table-cell">الفئة</th>
                        <th className="px-2 py-2.5 text-left">إجراءات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleChannels.map((ch, idx) => (
                        <ChannelTableRow
                          key={ch.id}
                          channel={ch}
                          index={idx}
                          selected={selectedIds.has(ch.id)}
                          compact={true}
                          onToggleSelect={handleToggleSelect}
                          onEdit={(c) => {
                            setEditingChannel(c);
                            setShowChannelModal(true);
                          }}
                          onDelete={handleDeleteChannel}
                          onMove={handleMoveChannel}
                          onToggleFav={handleToggleFav}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pagination Controls */}
              {filteredChannels.length > visibleLimit && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((l) => l + PAGE_STEP)}
                    className="min-h-[42px] px-5 rounded-xl sat-card text-xs font-bold hover:border-[var(--sat-primary)] cursor-pointer"
                  >
                    عرض المزيد (+{Math.min(PAGE_STEP, filteredChannels.length - visibleLimit)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(filteredChannels.length)}
                    className="min-h-[42px] px-5 rounded-xl sat-surface-muted text-xs font-bold hover:brightness-95 cursor-pointer"
                  >
                    عرض الكل ({filteredChannels.length})
                  </button>
                </div>
              )}
            </div>
          )}

          <Suspense
            fallback={
              <div className="min-h-[260px] flex flex-col items-center justify-center gap-3 text-xs font-bold text-[var(--sat-text-muted)]">
                <Loader2 className="w-7 h-7 animate-spin sat-text-primary" />
                <span>جاري التحميل...</span>
              </div>
            }
          >
          {/* ARABIZE TAB */}
          {activeTab === 'arabize' && (
            <ArabizeView
              channels={channels}
              satellites={satellites}
              selectedSatId={selectedSatId}
              onApplyNames={handleApplyArabizeNames}
              onRevertAll={handleRevertArabization}
              notify={showToast}
            />
          )}

          {/* UNIFIED SORTING TAB */}
          {activeTab === 'sorting' && (
            <UnifiedSortView
              channels={channels}
              satellites={satellites}
              isOwner={isOwner}
              ownerUid={session.ownerUid}
              onApplySorted={(nextChannels, label) => {
                commitWorkspace(satellites, nextChannels, label, 'sort');
              }}
              notify={showToast}
            />
          )}

          {/* DUPLICATES TAB */}
          {activeTab === 'duplicates' && (
            <DuplicatesView
              channels={channels}
              onDeleteSelected={(idsToDelete, label) => {
                commitWorkspace(
                  satellites,
                  channels.filter((c) => !idsToDelete.has(c.id)),
                  label,
                  'delete'
                );
                setSelectedIds(new Set());
              }}
              notify={showToast}
            />
          )}

          {/* MERGE TAB */}
          {activeTab === 'merge' && (
            <MergeFilesView
              activeDataset={dataset}
              activeSatellites={satellites}
              activeChannels={channels}
              developerName={config.developerName}
              onApplyMerged={(nextSats, nextChs, fileName, label) => {
                commitWorkspace(nextSats, nextChs, label, 'merge', fileName);
                setSelectedSatId('all');
                setActiveTab('editor');
              }}
              notify={showToast}
            />
          )}

          {/* CONVERTER TAB */}
          {activeTab === 'converter' && (
            <ConverterView
              activeDataset={dataset}
              activeSatellites={satellites}
              activeChannels={channels}
              developerName={config.developerName}
              notify={showToast}
            />
          )}

          {/* TRANSFER SATELLITE TAB */}
          {activeTab === 'transfer' && (
            <TransferSatelliteView
              activeSatellites={satellites}
              activeChannels={channels}
              developerName={config.developerName}
              onApplyTransfer={(nextSats, nextChs, label) => {
                commitWorkspace(nextSats, nextChs, label, 'transfer');
                setActiveTab('editor');
              }}
              notify={showToast}
            />
          )}

          {/* SATELLITES & FREQUENCIES ENCYCLOPEDIA TAB */}
          {activeTab === 'satellites' && (
            <SatellitesEncyclopediaView
              fileSatellites={satellites}
              fileChannels={channels}
              enableArabize={config.enableArabize}
              onAddFileSatellite={handleAddSatellite}
              onUpdateFileSatellite={handleUpdateSatellite}
              onDeleteFileSatellite={handleDeleteSatellite}
              onOpenSatelliteChannels={(id) => {
                setSelectedSatId(id);
                setActiveTab('editor');
                setVisibleLimit(PAGE_STEP);
              }}
              onArabizeSatellite={(satId) => {
                setSelectedSatId(satId);
                setActiveTab('editor');
                setShowArabizeModal(true);
              }}
              onAddFrequencyChannel={handleAddFrequencyChannel}
              onFileSelected={handleFileSelected}
              importing={importing}
              encodingUsed={dataset?.encodingUsed}
              onOpenEncodingPreview={
                dataset?.rawBytes
                  ? () => {
                      setShowImportDrawer(true);
                      setActiveTab('editor');
                    }
                  : undefined
              }
              isOwner={isOwner}
              ownerUid={session.ownerUid}
              focusWorkspaceKey={satWorkspaceFocusKey}
              notify={showToast}
            />
          )}

          {/* DEVICES ENCYCLOPEDIA TAB */}
          {activeTab === 'devices' && (
            <DevicesDbView isOwner={isOwner} ownerUid={session.ownerUid} notify={showToast} />
          )}

          {/* FIRMWARE & CHANNEL LISTS TAB */}
          {activeTab === 'firmware' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 max-w-md">
                <button
                  type="button"
                  onClick={() => setFirmwareSubTab('firmware')}
                  className={`min-h-[44px] px-4 rounded-xl border text-sm font-bold cursor-pointer whitespace-nowrap ${
                    firmwareSubTab === 'firmware'
                      ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                      : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)]'
                  }`}
                >
                  السوفتات والتحديثات
                </button>
                <button
                  type="button"
                  onClick={() => setFirmwareSubTab('channellists')}
                  className={`min-h-[44px] px-4 rounded-xl border text-sm font-bold cursor-pointer whitespace-nowrap ${
                    firmwareSubTab === 'channellists'
                      ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                      : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)]'
                  }`}
                >
                  أحدث ملفات القنوات
                </button>
              </div>
              {firmwareSubTab === 'firmware' ? (
                <FirmwareView
                  pinnedItems={allPinnedFirmware}
                  isOwner={isOwner}
                  onPinItem={handlePinFirmware}
                  onUnpinItem={handleUnpinFirmware}
                  onToast={showToast}
                />
              ) : (
                <ChannelListsView
                  onGoToImport={() => {
                    setActiveTab('editor');
                    setShowImportDrawer(true);
                  }}
                  onToast={showToast}
                />
              )}
            </div>
          )}

          {/* CODES & ENCRYPTION TAB */}
          {activeTab === 'codes' && (
            <CodesEncryptionView
              session={session}
              isOwner={isOwner}
              canConnectOwnerGoogle={false}
              pinnedBiss={allPinnedBiss}
              onPinBiss={handlePinBiss}
              onUnpinBiss={handleUnpinBiss}
              notify={showToast}
            />
          )}

          {/* EDIT SAT AI SUITE TAB */}
          {activeTab === 'ai' && (
            <AiSuiteView
              activeDataset={dataset}
              activeSatellites={satellites}
              activeChannels={channels}
              notify={showToast}
            />
          )}

          {/* HISTORY TAB */}
          {activeTab === 'history' && (
            <HistoryView
              logs={historyLogs}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              hasOriginalSnapshot={Boolean(originalSnapshot)}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onRestoreOriginal={handleRestoreOriginal}
              onClearLogs={() => {
                setHistoryLogs([]);
                showToast('تم مسح سجل التعديلات.', 'info');
              }}
            />
          )}

          {/* OWNER PANEL TAB */}
          {activeTab === 'owner' && isOwnerPanelUnlocked && (
            <OwnerPanel
              config={config}
              ownerUid={session.ownerUid || ''}
              ownerToken={ownerToken}
              ownerSessionReady={Boolean(ownerToken || ownerCookieAuth)}
              hasFirebaseOwnerAuth={isOwner}
              onOwnerTokenIssued={(tok) => {
                ownerTokenRef.current = tok;
                setOwnerToken(tok);
                ownerCookieAuthRef.current = true;
                setOwnerCookieAuth(true);
              }}
              onSaveConfig={handleSaveConfig}
              onLogout={handleLogout}
              onToast={showToast}
            />
          )}
          </Suspense>

          {/* Contact Footer */}
          <ContactFooter
            title={config.contactFooterText || 'للاستفسار والتواصل معنا'}
            whatsappLink={config.whatsappLink}
            telegramLink={config.telegramLink}
            developerName={config.developerName}
          />
        </main>
      </div>

      {/* Sticky Export Bar on Editor Tab */}
      {activeTab === 'editor' && (
        <div
          className={`fixed bottom-[76px] lg:bottom-0 left-0 right-0 z-20 bg-[var(--sat-surface)]/95 backdrop-blur-md border-t border-[var(--sat-border)] px-3 py-2.5 flex items-center justify-center gap-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] transition-all duration-200 ${
            sidebarCollapsed ? 'lg:right-[72px]' : 'lg:right-64'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              exportInOriginalFormat(dataset, satellites, channels);
              showToast('تم حفظ وتنزيل الملف بنفس الصيغة.', 'success');
            }}
            className="flex-1 max-w-xs min-h-[46px] px-4 rounded-xl sat-btn-primary text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span className="truncate">حفظ وتنزيل ({origExtLabel})</span>
          </button>
          {config.enableExportAll && (
            <button
              type="button"
              onClick={() => setShowExportAllModal(true)}
              className="flex-1 max-w-xs min-h-[46px] px-4 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface)] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[var(--sat-surface-muted)] cursor-pointer"
            >
              <FolderArchive className="w-4 h-4 sat-text-accent shrink-0" />
              <span className="truncate">حفظ بكل الصيغ</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile 5-Item Bottom Bar */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--sat-surface)]/96 backdrop-blur-md border-t border-[var(--sat-border)] shadow-[0_-6px_22px_rgba(15,23,42,0.08)] min-h-[76px] flex items-center justify-around px-1.5 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        {mobilePrimaryIds.map((id) => {
          const item = navItems.find((n) => n.id === id);
          if (!item) return null;
          const Icon = item.icon;
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex-1 min-h-[58px] mx-0.5 rounded-2xl flex flex-col items-center justify-center gap-1 text-[12px] font-bold transition cursor-pointer ${
                active ? 'sat-text-primary bg-[var(--sat-primary-soft)]' : 'text-[var(--sat-text-muted)]'
              }`}
            >
              <Icon className="w-[21px] h-[21px] shrink-0" strokeWidth={active ? 2.25 : 1.85} />
              <span className="whitespace-nowrap">{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setShowMoreDrawer(true)}
          className={`flex-1 min-h-[58px] mx-0.5 rounded-2xl flex flex-col items-center justify-center gap-1 text-[12px] font-bold transition cursor-pointer ${
            showMoreDrawer || !mobilePrimaryIds.includes(activeTab)
              ? 'sat-text-primary bg-[var(--sat-primary-soft)]'
              : 'text-[var(--sat-text-muted)]'
          }`}
        >
          <Menu className="w-[21px] h-[21px] shrink-0" strokeWidth={showMoreDrawer || !mobilePrimaryIds.includes(activeTab) ? 2.25 : 1.85} />
          <span className="whitespace-nowrap">المزيد</span>
        </button>
      </nav>

      {/* Mobile All-Sections Drawer Grid */}
      {showMoreDrawer && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/50 flex items-end"
          onClick={() => setShowMoreDrawer(false)}
        >
          <div
            className="w-full max-h-[82vh] overflow-y-auto rounded-t-3xl bg-[var(--sat-surface)] border-t border-[var(--sat-border)] p-4 pb-8 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">جميع أقسام {config.appName}</h3>
              <button
                type="button"
                onClick={() => setShowMoreDrawer(false)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4">
              {navGroups.map((grp) => {
                const groupItems = navItems.filter((i) => i.group === grp.id);
                if (groupItems.length === 0) return null;
                return (
                  <div key={grp.id} className="space-y-2">
                    <div className="text-[11px] font-extrabold text-[var(--sat-text-muted)] px-1">
                      {grp.title}
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      {groupItems.map((item) => {
                        const Icon = item.icon;
                        const active = activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActiveTab(item.id);
                              setShowMoreDrawer(false);
                            }}
                            className={`min-h-[78px] p-2.5 rounded-2xl border flex flex-col items-center justify-center gap-2 text-[11px] font-bold text-center transition active:scale-[0.97] cursor-pointer ${
                              active
                                ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] sat-text-primary shadow-sm'
                                : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/60 text-[var(--sat-text)] hover:border-[var(--sat-primary)]/40'
                            }`}
                          >
                            <span
                              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                active
                                  ? 'bg-[var(--sat-primary)] text-white'
                                  : 'bg-[var(--sat-surface)] border border-[var(--sat-border)] sat-text-primary'
                              }`}
                            >
                              <Icon className="w-[18px] h-[18px]" strokeWidth={2} />
                            </span>
                            <span className="leading-tight line-clamp-2">{item.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setShowMoreDrawer(false);
                handleLogout();
              }}
              className="w-full min-h-[46px] rounded-2xl border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-sm font-extrabold flex items-center justify-center gap-2 hover:brightness-95 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          </div>
        </div>
      )}

      {/* Channel Edit / Add Modal */}
      {showChannelModal && (
        <ChannelModal
          channel={editingChannel}
          satellites={satellites}
          defaultSatelliteId={selectedSatId !== 'all' ? selectedSatId : satellites[0]?.id || ''}
          developerName={config.developerName}
          onClose={() => {
            setShowChannelModal(false);
            setEditingChannel(null);
          }}
          onSave={handleSaveChannel}
        />
      )}

      {/* Export All Formats Modal */}
      {showExportAllModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowExportAllModal(false)}
        >
          <div
            className="w-full max-w-sm sat-card rounded-3xl p-5 shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-extrabold">حفظ وتصدير بكل الصيغ</h3>
              <button
                type="button"
                onClick={() => setShowExportAllModal(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--sat-surface-muted)] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => {
                  exportAsXml(satellites, channels, 'EditSat_channels.xml');
                  setShowExportAllModal(false);
                  showToast('تم تصدير XML.', 'success');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right cursor-pointer"
              >
                ملف XML (أجهزة GX / عام)
              </button>
              <button
                type="button"
                onClick={() => {
                  exportAsCsv(channels, 'EditSat_channels.csv');
                  setShowExportAllModal(false);
                  showToast('تم تصدير CSV.', 'success');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right cursor-pointer"
              >
                جدول Excel / CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  exportAsTxt(satellites, channels, 'EditSat_channels.txt');
                  setShowExportAllModal(false);
                  showToast('تم تصدير TXT.', 'success');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right cursor-pointer"
              >
                ملف نصي منظم (TXT)
              </button>
              <button
                type="button"
                onClick={() => {
                  exportAsM3u(channels, 'EditSat_channels.m3u');
                  setShowExportAllModal(false);
                  showToast('تم تصدير M3U.', 'success');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right cursor-pointer"
              >
                فهرس M3U
              </button>
              <button
                type="button"
                onClick={() => {
                  exportAsEnigmaBouquet(channels, 'userbouquet.editsat.tv');
                  setShowExportAllModal(false);
                  showToast('تم تصدير باقة Enigma2.', 'success');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right cursor-pointer"
              >
                باقة Enigma2 (.tv)
              </button>
              <button
                type="button"
                onClick={() => {
                  exportAsJson(satellites, channels, 'EditSat_channels.json');
                  setShowExportAllModal(false);
                  showToast('تم تصدير JSON.', 'success');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right cursor-pointer"
              >
                نسخة JSON كاملة
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExportAllModal(false);
                  setActiveTab('converter');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-btn-soft-primary text-sm font-bold text-right cursor-pointer"
              >
                تحويل متقدم (Samsung / LG / Sony / lamedb)...
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subscription Duration, Phone Lock & Biometric Setup Modal */}
      {showCodeModal && session.mode === 'code' && (() => {
        void codeTick;
        const cd = computeCountdown(session.expiresAt ?? null);
        const expiryFull = session.expiresAt
          ? new Date(session.expiresAt).toLocaleString('ar-EG', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })
          : 'دائم (بلا تاريخ انتهاء)';
        return (
          <div
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setShowCodeModal(false)}
          >
            <div
              className="sat-card rounded-3xl w-full max-w-md p-5 sm:p-6 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-5 h-5 sat-text-primary" />
                  <h3 className="text-base font-extrabold">تفاصيل الكود والهاتف</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCodeModal(false)}
                  aria-label="إغلاق"
                  className="p-2 rounded-xl sat-surface-muted hover:brightness-95 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--sat-surface-muted)] border border-[var(--sat-border)]">
                  <span className="text-xs text-[var(--sat-text-muted)]">الكود</span>
                  <span dir="ltr" className="font-mono-data font-bold sat-text-primary">
                    {session.mask || '••••'}
                  </span>
                </div>
                <div className="flex items-center justify-between p-3 rounded-xl bg-[var(--sat-surface-muted)] border border-[var(--sat-border)]">
                  <span className="text-xs text-[var(--sat-text-muted)]">المدة المتبقية</span>
                  <span
                    className={`font-bold ${
                      cd.status === 'expired'
                        ? 'sat-text-danger'
                        : cd.status === 'expiring_soon'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {cd.label}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--sat-surface-muted)] border border-[var(--sat-border)]">
                  <span className="text-xs text-[var(--sat-text-muted)] shrink-0">ينتهي في</span>
                  <span className="font-semibold text-xs text-left">{expiryFull}</span>
                </div>
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--sat-surface-muted)] border border-[var(--sat-border)]">
                  <span className="text-xs text-[var(--sat-text-muted)] inline-flex items-center gap-1 shrink-0">
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>الهاتف المرتبط</span>
                  </span>
                  <span dir="ltr" className="font-mono-data text-xs font-semibold truncate">
                    {session.deviceLabel || 'مربوط بهذا الهاتف'}
                  </span>
                </div>
              </div>

              <div className="pt-1 space-y-2">
                <button
                  type="button"
                  onClick={handleEnableBiometric}
                  disabled={bioEnrolling || !bioSupported}
                  className="w-full min-h-[46px] rounded-xl sat-btn-primary text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {bioEnrolling ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Fingerprint className="w-5 h-5" />
                  )}
                  <span>
                    {session.passkeyEnabled
                      ? 'تحديث بصمة الهاتف'
                      : bioSupported
                      ? 'تفعيل الدخول بالبصمة'
                      : 'البصمة غير مدعومة'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full min-h-[42px] rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-xs font-bold flex items-center justify-center gap-2 hover:bg-[var(--sat-danger-soft)] hover:text-[var(--sat-danger)] transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Interactive User Guide Modal */}
      <GuideModal
        open={showGuide}
        appName={config.appName}
        developerName={config.developerName}
        onClose={() => setShowGuide(false)}
        onNavigate={(tab) => setActiveTab(tab)}
      />

      {/* Mobile-Safe Wrapped Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed top-16 sm:top-20 left-1/2 -translate-x-1/2 z-50 w-max max-w-[calc(100vw-2rem)] rounded-2xl px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-xl border border-white/15 backdrop-blur-md text-center leading-relaxed break-words transition-all ${
            toast.type === 'error'
              ? 'bg-[var(--sat-danger)]'
              : toast.type === 'success'
              ? 'bg-[var(--sat-success)]'
              : 'bg-[var(--sat-text)]'
          }`}
        >
          {toast.message}
        </div>
      )}

      {Boolean(config.showAiChatBubble) && (
        <Suspense fallback={null}>
          <FloatingAiBubble
            activeDataset={dataset}
            activeSatellites={satellites}
            activeChannels={channels}
            notify={showToast}
            hidden={activeTab === 'ai'}
          />
        </Suspense>
      )}

      <OfflineIndicator />
    </div>
  );
}
