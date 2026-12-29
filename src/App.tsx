import { onAuthStateChanged, signOut } from 'firebase/auth';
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
} from 'firebase/firestore';
import {
  ChevronLeft,
  Cpu,
  Download,
  FileUp,
  FolderArchive,
  FolderDown,
  Globe2,
  HelpCircle,
  KeyRound,
  Languages,
  LayoutGrid,
  List,
  ListOrdered,
  Loader2,
  LogOut,
  Moon,
  Plus,
  Radio,
  RotateCcw,
  Search,
  Shield,
  StopCircle,
  Sun,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BissView } from './components/BissView';
import { ChannelCard, ChannelTableRow } from './components/ChannelCard';
import { ChannelListsView } from './components/ChannelListsView';
import { ChannelModal } from './components/ChannelModal';
import { ContactFooter } from './components/ContactFooter';
import { FirmwareView } from './components/FirmwareView';
import { FrequenciesView } from './components/FrequenciesView';
import { GuideModal } from './components/GuideModal';
import { ImportView } from './components/ImportView';
import { LoginScreen } from './components/LoginScreen';
import { OwnerPanel } from './components/OwnerPanel';
import { OfflineIndicator, PWAInstallBanner, PWAInstallButton } from './components/PWAInstallButton';
import { SatellitesView } from './components/SatellitesView';
import { arabizeWithDictionary, guessCategory, smartSortChannels } from './lib/arabizeDictionary';
import { auth, db, isOwnerEmail, testConnection } from './lib/firebase';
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
import { ensureDeveloperChannelOnSatellites, isArabicText, makeId, sanitizeExternalUrl } from './lib/utils';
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

const PAGE_STEP = 60;

function buildInitialWorkspace(developerName: string, devChannelName: string) {
  const nile: Satellite = { id: 'sat_nilesat', name: 'Nilesat 7°W', position: '7.0°W' };
  const badr: Satellite = { id: 'sat_badr', name: 'Badr 26°E', position: '26.0°E' };
  const sats = [nile, badr];
  const rawChannels: Channel[] = [
    { id: 'c1', order: 1, name: 'المجد قرآن', satelliteId: nile.id, satelliteName: nile.name, frequency: 12054, symbolRate: 27500, polar: 'V', type: 'tv', quality: 'SD', category: 'دينية', provider: developerName, favorite: true, locked: false, scrambled: false },
    { id: 'c2', order: 2, name: 'مصر قرآن', satelliteId: nile.id, satelliteName: nile.name, frequency: 11862, symbolRate: 27500, polar: 'V', type: 'tv', quality: 'SD', category: 'دينية', provider: developerName, favorite: true, locked: false, scrambled: false },
    { id: 'c3', order: 3, name: 'السعودية قرآن HD', satelliteId: nile.id, satelliteName: nile.name, frequency: 12284, symbolRate: 27500, polar: 'V', type: 'tv', quality: 'HD', category: 'دينية', provider: developerName, favorite: true, locked: false, scrambled: false },
    { id: 'c4', order: 4, name: 'Spacetoon', satelliteId: nile.id, satelliteName: nile.name, frequency: 11785, symbolRate: 27500, polar: 'V', type: 'tv', quality: 'SD', category: 'أطفال', provider: developerName, favorite: false, locked: false, scrambled: false },
    { id: 'c5', order: 5, name: 'DMC Drama HD', satelliteId: nile.id, satelliteName: nile.name, frequency: 12092, symbolRate: 27500, polar: 'V', type: 'tv', quality: 'HD', category: 'دراما', provider: developerName, favorite: false, locked: false, scrambled: false },
    { id: 'c6', order: 6, name: 'Rotana Cinema HD', satelliteId: nile.id, satelliteName: nile.name, frequency: 12226, symbolRate: 27500, polar: 'H', type: 'tv', quality: 'HD', category: 'أفلام', provider: developerName, favorite: false, locked: false, scrambled: false },
    { id: 'c7', order: 7, name: 'On Time Sports 1 HD', satelliteId: nile.id, satelliteName: nile.name, frequency: 11861, symbolRate: 27500, polar: 'V', type: 'tv', quality: 'HD', category: 'رياضة', provider: developerName, favorite: false, locked: false, scrambled: false },
    { id: 'c8', order: 8, name: 'Al Jazeera HD', satelliteId: badr.id, satelliteName: badr.name, frequency: 12034, symbolRate: 27500, polar: 'H', type: 'tv', quality: 'HD', category: 'أخبار', provider: developerName, favorite: false, locked: false, scrambled: false },
  ];
  return {
    satellites: sats,
    channels: ensureDeveloperChannelOnSatellites(rawChannels, sats, devChannelName, developerName, true),
  };
}

interface ToastState {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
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

  // Navigation
  const [activeTab, setActiveTab] = useState<AppTab>('satellites');
  const [toast, setToast] = useState<ToastState | null>(null);

  // Workspace Data (Satellites & Channels)
  const [satellites, setSatellites] = useState<Satellite[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [dataset, setDataset] = useState<ParsedDataset | null>(null);
  const [profile, setProfile] = useState<ReceiverProfileId>('auto');
  const [encoding, setEncoding] = useState<EncodingOption>('auto');
  const [importing, setImporting] = useState(false);

  // Channel View & Filtering
  const [selectedSatId, setSelectedSatId] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'tv' | 'radio' | 'hd' | 'fav'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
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

  // Arabization state (Unified letter-by-letter + AI with Cancel)
  const [aiArabizing, setAiArabizing] = useState(false);
  const [aiProgress, setAiProgress] = useState({ done: 0, total: 0 });
  const arabizeAbortRef = useRef<AbortController | null>(null);

  // Pinned Firmware & BISS (Global from Firestore + Local from localStorage)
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

  // Load workspace from localStorage once
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LS_DATA_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { satellites: Satellite[]; channels: Channel[] };
        if (Array.isArray(parsed.satellites) && Array.isArray(parsed.channels)) {
          setSatellites(parsed.satellites);
          setChannels(
            ensureDeveloperChannelOnSatellites(
              parsed.channels,
              parsed.satellites,
              DEFAULT_APP_CONFIG.developerChannelName,
              DEFAULT_APP_CONFIG.developerName,
              DEFAULT_APP_CONFIG.autoAddDevChannel
            )
          );
          return;
        }
      }
    } catch {
      // ignore
    }
    const init = buildInitialWorkspace(
      DEFAULT_APP_CONFIG.developerName,
      DEFAULT_APP_CONFIG.developerChannelName
    );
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

  // Debounced search query for fast filtering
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
            navLabels: { ...prev.navLabels, ...(data.navLabels || {}) },
          }));
          if (data.defaultViewMode) setViewMode(data.defaultViewMode);
        }
      } catch {
        // fall back to default config offline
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

    const unsub = onAuthStateChanged(auth, (user) => {
      if (user && user.emailVerified && isOwnerEmail(user.email)) {
        const nextSession: AuthSession = {
          mode: 'owner',
          label: 'المالك',
          ownerEmail: user.email || '',
          ownerUid: user.uid,
        };
        setSession(nextSession);
        try {
          localStorage.setItem(LS_SESSION_KEY, JSON.stringify(nextSession));
        } catch {
          // ignore
        }
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const isOwner = session?.mode === 'owner' && Boolean(session.ownerUid);

  const handleAuthenticated = useCallback((s: AuthSession) => {
    setSession(s);
    try {
      localStorage.setItem(LS_SESSION_KEY, JSON.stringify(s));
    } catch {
      // ignore
    }
    setActiveTab('channels');
  }, []);

  const handleLogout = async () => {
    if (session?.mode === 'owner') {
      await signOut(auth).catch(() => {});
    }
    setSession(null);
    try {
      localStorage.removeItem(LS_SESSION_KEY);
    } catch {
      // ignore
    }
  };

  const handleSaveConfig = async (next: AppConfig) => {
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
      enableArabize: next.enableArabize,
      enableExportAll: next.enableExportAll,
      navLabels: next.navLabels,
      customLinks: next.customLinks.slice(0, 12),
      updatedAt: serverTimestamp(),
      updatedBy: session.ownerUid,
    });
    setConfig(next);
    setChannels((prev) =>
      ensureDeveloperChannelOnSatellites(
        prev,
        satellites,
        next.developerChannelName,
        next.developerName,
        next.autoAddDevChannel
      )
    );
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

  // File Import & Reparse
  const handleFileSelected = async (file: File) => {
    setImporting(true);
    try {
      const parsed = await parseReceiverFile(file, {
        profile,
        encoding,
        developerName: config.developerName,
        developerChannelName: config.developerChannelName,
        autoAddDevChannel: config.autoAddDevChannel,
      });
      setDataset(parsed);
      if (parsed.channels.length > 0) {
        setSatellites(parsed.satellites);
        setChannels(parsed.channels);
        setSelectedSatId('all');
        setVisibleLimit(PAGE_STEP);
        setSelectedIds(new Set());
        showToast(
          `تم استيراد ${parsed.channels.length} قناة عبر ${parsed.satellites.length} قمر بنجاح.`,
          'success'
        );
        setActiveTab('channels');
      } else {
        showToast(parsed.warnings[0] || 'تعذّر قراءة القنوات من هذا الملف.', 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذّر قراءة الملف.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleReparseCurrent = (nextEncoding: EncodingOption, nextProfile: ReceiverProfileId) => {
    if (!dataset?.rawBytes) return;
    const parsed = parseReceiverBytes(
      dataset.fileName,
      dataset.rawBytes,
      {
        profile: nextProfile,
        encoding: nextEncoding,
        developerName: config.developerName,
        developerChannelName: config.developerChannelName,
        autoAddDevChannel: config.autoAddDevChannel,
      },
      dataset.archiveSourceName
    );
    setDataset(parsed);
    if (parsed.channels.length > 0) {
      setSatellites(parsed.satellites);
      setChannels(parsed.channels);
      setSelectedSatId('all');
      showToast(`تمت إعادة القراءة بترميز ${parsed.encodingUsed} (${parsed.channels.length} قناة).`, 'success');
    } else {
      showToast(parsed.warnings[0] || 'لم تُكتشف قنوات واضحة بهذا الترميز.', 'error');
    }
  };

  const handleInspectEncodings = () => {
    if (!dataset?.rawBytes) return [];
    return inspectEncodings(dataset.rawBytes, config.developerName);
  };

  // Channel mutations (always keep developer channel last on every satellite)
  const updateChannelsWithPin = useCallback(
    (updater: (prev: Channel[]) => Channel[], satsOverride?: Satellite[]) => {
      const targetSats = satsOverride || satellites;
      setChannels((prev) =>
        ensureDeveloperChannelOnSatellites(
          updater(prev),
          targetSats,
          config.developerChannelName,
          config.developerName,
          config.autoAddDevChannel
        )
      );
    },
    [satellites, config.developerChannelName, config.developerName, config.autoAddDevChannel]
  );

  const handleSaveChannel = (ch: Channel) => {
    updateChannelsWithPin((prev) => {
      const exists = prev.some((x) => x.id === ch.id);
      if (exists) return prev.map((x) => (x.id === ch.id ? ch : x));
      return [...prev, ch];
    });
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

    const nextSats = matchedSat ? satellites : [
      ...satellites,
      (matchedSat = { id: makeId('sat'), name: targetSatName, position: '' }),
    ];

    if (nextSats !== satellites) {
      setSatellites(nextSats);
    }

    const freqNum = Number(String(item.frequency).replace(/[^\d]/g, '')) || 11000;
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

    setChannels((prev) =>
      ensureDeveloperChannelOnSatellites(
        [...prev, newChannel],
        nextSats,
        config.developerChannelName,
        config.developerName,
        config.autoAddDevChannel
      )
    );
    showToast(`تمت إضافة "${newChannel.name}" (${freqNum} ${polar} ${srNum}) لقائمة القنوات.`, 'success');
  };

  const handleDeleteChannel = useCallback(
    (id: string) => {
      updateChannelsWithPin((prev) => prev.filter((c) => c.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
    [updateChannelsWithPin]
  );

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    updateChannelsWithPin((prev) => prev.filter((c) => !selectedIds.has(c.id)));
    showToast(`تم حذف ${selectedIds.size} قناة.`, 'success');
    setSelectedIds(new Set());
  };

  const handleMoveChannel = useCallback(
    (id: string, dir: 'up' | 'down') => {
      updateChannelsWithPin((prev) => {
        const idx = prev.findIndex((c) => c.id === id);
        if (idx === -1) return prev;
        const ch = prev[idx];
        if (ch.isDeveloperChannel) return prev;
        const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= prev.length) return prev;
        if (prev[targetIdx].satelliteId !== ch.satelliteId || prev[targetIdx].isDeveloperChannel) {
          return prev;
        }
        const copy = [...prev];
        [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
        return copy;
      });
    },
    [updateChannelsWithPin]
  );

  const handleToggleFav = useCallback((id: string) => {
    setChannels((prev) => prev.map((c) => (c.id === id ? { ...c, favorite: !c.favorite } : c)));
  }, []);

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
    const nextSats = [...satellites, sat];
    setSatellites(nextSats);
    updateChannelsWithPin((prev) => prev, nextSats);
    showToast(`تم إضافة القمر ${sat.name}.`, 'success');
  };

  const handleUpdateSatellite = (sat: Satellite) => {
    const nextSats = satellites.map((s) => (s.id === sat.id ? sat : s));
    setSatellites(nextSats);
    updateChannelsWithPin(
      (prev) => prev.map((c) => (c.satelliteId === sat.id ? { ...c, satelliteName: sat.name } : c)),
      nextSats
    );
    showToast('تم تحديث بيانات القمر.', 'success');
  };

  const handleDeleteSatellite = (satId: string, moveToId: string | null) => {
    const nextSats = satellites.filter((s) => s.id !== satId);
    setSatellites(nextSats);
    if (selectedSatId === satId) setSelectedSatId('all');
    updateChannelsWithPin((prev) => {
      if (!moveToId) return prev.filter((c) => c.satelliteId !== satId);
      const target = nextSats.find((s) => s.id === moveToId);
      if (!target) return prev.filter((c) => c.satelliteId !== satId);
      return prev.map((c) =>
        c.satelliteId === satId
          ? { ...c, satelliteId: target.id, satelliteName: target.name }
          : c
      );
    }, nextSats);
    showToast('تم حذف القمر.', 'success');
  };

  // Smart Sort using the standard 10-group family receiver order (religious -> news -> kids -> general -> drama -> movies AR/foreign -> sports -> docs -> cooking -> music)
  const handleSmartSort = (targetSatId: string) => {
    const scopeCount = channels.filter(
      (c) => !c.isDeveloperChannel && (targetSatId === 'all' || c.satelliteId === targetSatId)
    ).length;
    if (scopeCount === 0) {
      showToast('لا توجد قنوات لترتيبها.', 'info');
      return;
    }
    updateChannelsWithPin((prev) => smartSortChannels(prev, targetSatId));
    setCategoryFilter('all');
    setVisibleLimit(PAGE_STEP);
    showToast(
      `تم الترتيب الذكي لـ ${scopeCount} قناة (دينية ← أخبار ← أطفال ← عامة ← دراما ← أفلام عربية وأجنبية ← رياضة ← وثائقيات ← طبخ ← أغاني).`,
      'success'
    );
  };

  // Unified Arabization (letter-by-letter dictionary + AI for remaining English names, batched + cancellable)
  const runUnifiedArabize = async (targetSatId: string) => {
    let dictChanged = 0;
    const remainingSet = new Set<string>();
    const pendingNames: string[] = [];

    // Step 1: apply instant letter-by-letter & known acronym transliteration locally
    const afterLocal = channels.map((ch) => {
      if (ch.isDeveloperChannel) return ch;
      if (targetSatId !== 'all' && ch.satelliteId !== targetSatId) return ch;
      const translated = arabizeWithDictionary(ch.name);
      if (translated && translated !== ch.name) {
        dictChanged++;
        return { ...ch, originalName: ch.originalName || ch.name, name: translated };
      }
      if (!isArabicText(ch.name) && !remainingSet.has(ch.name.trim().toLowerCase())) {
        remainingSet.add(ch.name.trim().toLowerCase());
        pendingNames.push(ch.name.trim());
      }
      return ch;
    });

    if (dictChanged > 0) {
      updateChannelsWithPin(() => afterLocal);
    }

    if (pendingNames.length === 0) {
      showToast(
        dictChanged > 0 ? `تم تعريب ${dictChanged} قناة بنجاح.` : 'جميع القنوات عربية بالفعل!',
        dictChanged > 0 ? 'success' : 'info'
      );
      return;
    }

    arabizeAbortRef.current?.abort();
    const ctrl = new AbortController();
    arabizeAbortRef.current = ctrl;
    setAiArabizing(true);
    setAiProgress({ done: 0, total: pendingNames.length });

    const BATCH_SIZE = 40;
    const allTranslations: Record<string, string> = {};

    try {
      for (let i = 0; i < pendingNames.length; i += BATCH_SIZE) {
        if (ctrl.signal.aborted) break;
        const batch = pendingNames.slice(i, i + BATCH_SIZE);
        const res = await fetch('/api/ai/arabize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ names: batch }),
          signal: ctrl.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data?.error || 'توقف التعريب مؤقتاً. تم حفظ ما تم تعريبه.', 'error');
          break;
        }
        Object.assign(allTranslations, data?.translations || {});
        setAiProgress({ done: Math.min(pendingNames.length, i + batch.length), total: pendingNames.length });
      }

      const keysCount = Object.keys(allTranslations).length;
      if (keysCount > 0) {
        updateChannelsWithPin((prev) =>
          prev.map((ch) => {
            if (ch.isDeveloperChannel) return ch;
            const tr = allTranslations[ch.name.trim()];
            if (tr && tr !== ch.name) {
              return { ...ch, originalName: ch.originalName || ch.name, name: tr };
            }
            return ch;
          })
        );
      }
      const totalDone = dictChanged + keysCount;
      if (totalDone > 0) {
        showToast(`تم تعريب ${totalDone} قناة بنجاح.`, 'success');
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        showToast('تم إلغاء التعريب مع الاحتفاظ بما تم إنجازه.', 'info');
      } else if (dictChanged > 0) {
        showToast(`تم تعريب ${dictChanged} قناة — تعذّر إكمال الباقي حالياً.`, 'info');
      } else {
        showToast('تعذّر إكمال التعريب الآن.', 'error');
      }
    } finally {
      setAiArabizing(false);
      arabizeAbortRef.current = null;
    }
  };

  // Count arabized channels in current scope that can be reverted to original name
  const revertableCount = useMemo(() => {
    return channels.filter(
      (ch) =>
        !ch.isDeveloperChannel &&
        (selectedSatId === 'all' || ch.satelliteId === selectedSatId) &&
        ch.originalName &&
        ch.originalName !== ch.name
    ).length;
  }, [channels, selectedSatId]);

  const handleRevertArabization = (targetSatId: string) => {
    let reverted = 0;
    updateChannelsWithPin((prev) =>
      prev.map((ch) => {
        if (ch.isDeveloperChannel) return ch;
        if (targetSatId !== 'all' && ch.satelliteId !== targetSatId) return ch;
        if (ch.originalName && ch.originalName !== ch.name) {
          reverted++;
          return { ...ch, name: ch.originalName, originalName: undefined };
        }
        return ch;
      })
    );
    if (reverted > 0) {
      showToast(`تم إرجاع ${reverted} قناة للاسم الأصلي بنجاح.`, 'success');
    } else {
      showToast('لا توجد قنوات معرّبة لإرجاعها للأصل.', 'info');
    }
  };

  // Filtered channels (memoized for instant rendering)
  const filteredChannels = useMemo(() => {
    return channels.filter((ch) => {
      if (selectedSatId !== 'all' && ch.satelliteId !== selectedSatId) return false;
      if (categoryFilter !== 'all' && ch.category !== categoryFilter) return false;
      if (typeFilter === 'tv' && ch.type !== 'tv') return false;
      if (typeFilter === 'radio' && ch.type !== 'radio') return false;
      if (typeFilter === 'hd' && ch.quality === 'SD') return false;
      if (typeFilter === 'fav' && !ch.favorite) return false;
      if (searchQuery) {
        const hay = `${ch.name} ${ch.satelliteName} ${ch.frequency} ${ch.category}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });
  }, [channels, selectedSatId, categoryFilter, typeFilter, searchQuery]);

  const visibleChannels = useMemo(
    () => filteredChannels.slice(0, visibleLimit),
    [filteredChannels, visibleLimit]
  );

  const hdCount = useMemo(
    () => channels.filter((c) => c.quality !== 'SD').length,
    [channels]
  );
  const tpCount = useMemo(() => {
    const s = new Set<string>();
    for (const c of channels) s.add(`${c.satelliteId}-${c.frequency}-${c.polar}`);
    return s.size;
  }, [channels]);

  // Visible tabs based on owner layout config
  const navTabs = useMemo(() => {
    const items: Array<{ id: AppTab; label: string; mobileLabel: string; icon: React.ReactNode; mobileIcon: React.ReactNode }> = [];
    if (config.showSatellitesTab) {
      items.push({ id: 'satellites', label: config.navLabels.satellites, mobileLabel: 'الأقمار', icon: <Globe2 className="w-4 h-4" />, mobileIcon: <Globe2 className="w-5 h-5" /> });
    }
    items.push({ id: 'channels', label: config.navLabels.channels, mobileLabel: 'القنوات', icon: <Tv className="w-4 h-4" />, mobileIcon: <Tv className="w-5 h-5" /> });
    items.push({ id: 'frequencies', label: config.navLabels.frequencies || 'الترددات', mobileLabel: 'ترددات', icon: <Radio className="w-4 h-4" />, mobileIcon: <Radio className="w-5 h-5" /> });
    items.push({ id: 'channellists', label: config.navLabels.channellists || 'ملفات القنوات', mobileLabel: 'ملفات', icon: <FolderDown className="w-4 h-4" />, mobileIcon: <FolderDown className="w-5 h-5" /> });
    if (config.showImportTab) {
      items.push({ id: 'import', label: config.navLabels.import, mobileLabel: 'استيراد', icon: <FileUp className="w-4 h-4" />, mobileIcon: <FileUp className="w-5 h-5" /> });
    }
    if (config.showFirmwareTab) {
      items.push({ id: 'firmware', label: config.navLabels.firmware, mobileLabel: 'سوفتات', icon: <Cpu className="w-4 h-4" />, mobileIcon: <Cpu className="w-5 h-5" /> });
    }
    if (config.showBissTab) {
      items.push({ id: 'biss', label: config.navLabels.biss, mobileLabel: 'شفرات', icon: <KeyRound className="w-4 h-4" />, mobileIcon: <KeyRound className="w-5 h-5" /> });
    }
    if (isOwner) {
      items.push({ id: 'owner', label: config.navLabels.owner, mobileLabel: 'المالك', icon: <Shield className="w-4 h-4" />, mobileIcon: <Shield className="w-5 h-5" /> });
    }
    return items;
  }, [config, isOwner]);

  if (!authReady && !session) {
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

  if (config.maintenanceMode && !isOwner) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--sat-canvas)]">
        <div className="max-w-md w-full sat-card rounded-3xl p-8 text-center space-y-4">
          <h1 className="text-xl font-extrabold sat-text-primary">{config.appName}</h1>
          <p className="text-sm text-[var(--sat-text-muted)] leading-relaxed">
            {config.maintenanceMessage}
          </p>
          <ContactFooter
            title={config.contactFooterText}
            whatsappLink={config.whatsappLink}
            telegramLink={config.telegramLink}
            developerName={config.developerName}
            compact
          />
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-[42px] px-5 rounded-xl border border-[var(--sat-border)] text-xs font-bold"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    );
  }

  const origExtLabel = dataset?.fileExtension ? `.${dataset.fileExtension}` : '.xml';

  return (
    <div className="min-h-screen flex flex-col bg-[var(--sat-canvas)] text-[var(--sat-text)]">
      {/* Compact Sticky Top Bar — NO WhatsApp/Telegram icons here! */}
      <header className="sticky top-0 z-30 bg-[var(--sat-surface)]/92 backdrop-blur-md border-b border-[var(--sat-border)] shadow-sm px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 transition-colors">
        <div className="min-w-0 shrink-0">
          <div className="text-lg sm:text-xl font-extrabold leading-tight tracking-tight sat-text-primary whitespace-nowrap">
            {config.appName}
          </div>
          <div className="text-[11px] font-bold leading-none sat-text-accent whitespace-nowrap">
            تطوير: {config.developerName}
          </div>
        </div>

        {/* Desktop Nav Tabs */}
        <nav className="hidden lg:flex items-center gap-1 overflow-x-auto">
          {navTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer ${
                activeTab === t.id
                  ? 'sat-btn-primary shadow-sm'
                  : 'text-[var(--sat-text-muted)] hover:bg-[var(--sat-primary-soft)] hover:text-[var(--sat-primary)]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            title="دليل الاستخدام"
            aria-label="دليل الاستخدام"
            className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:bg-[var(--sat-primary-soft)] sat-text-primary transition cursor-pointer"
          >
            <HelpCircle className="w-4.5 h-4.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingChannel(null);
              setShowChannelModal(true);
            }}
            title="إضافة قناة"
            aria-label="إضافة قناة"
            className="min-h-[40px] min-w-[40px] rounded-xl sat-btn-primary flex items-center justify-center active:scale-95 transition"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            title="تبديل المظهر"
            aria-label="تبديل المظهر"
            className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:brightness-95 transition"
          >
            {isDark ? <Sun className="w-4 h-4 sat-text-accent" /> : <Moon className="w-4 h-4 sat-text-primary" />}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            title="خروج"
            aria-label="خروج"
            className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:brightness-95 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Optional Owner Announcement */}
      {config.showAnnouncement && config.announcement.trim() && (
        <div className="bg-[var(--sat-accent-soft)] border-b border-[var(--sat-accent)]/25 px-4 py-2.5 text-center text-xs font-bold sat-text-accent">
          {config.announcement}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-3 sm:px-6 pt-4 pb-52 lg:pb-24">
        {/* Custom Owner Links strip (if configured) */}
        {activeTab === 'channels' &&
          config.customLinks.filter((l) => l.title.trim() && sanitizeExternalUrl(l.url)).length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-3">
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

        {/* CHANNELS TAB */}
        {activeTab === 'channels' && (
          <div className="space-y-4 sat-fade-in">
            {/* Sleek Collapsible Welcome & Quick-Start Guide */}
            {showWelcome && (
              <div className="sat-card rounded-2xl p-4 sm:p-5 border-[var(--sat-primary)]/20 bg-gradient-to-l from-[var(--sat-primary-soft)] via-[var(--sat-surface)] to-[var(--sat-accent-soft)]/50 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-extrabold sat-text-primary">
                      أهلاً بك في {config.appName}
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--sat-text-muted)] mt-0.5 leading-relaxed">
                      عدّل ملفات قنوات وأقمار الريسيفر بسهولة، عرّب الأسماء فوراً، وابحث عن السوفتات وشفرات BISS في مكان واحد.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowWelcome(false);
                      try {
                        localStorage.setItem('editsat_hide_welcome_v1', '1');
                      } catch {
                        // ignore
                      }
                    }}
                    aria-label="إخفاء الترحيب"
                    title="إخفاء"
                    className="p-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-[var(--sat-text-muted)] shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {config.showImportTab && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('import')}
                      className="min-h-[38px] px-3.5 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileUp className="w-4 h-4" />
                      <span>1. استيراد ملف قنوات</span>
                    </button>
                  )}
                  {config.showSatellitesTab && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('satellites')}
                      className="min-h-[38px] px-3.5 rounded-xl sat-btn-soft-accent text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Globe2 className="w-4 h-4" />
                      <span>2. تعديل الأقمار</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowGuide(true)}
                    className="min-h-[38px] px-3.5 rounded-xl sat-card text-xs font-extrabold sat-text-primary inline-flex items-center gap-1.5 hover:bg-[var(--sat-primary-soft)] cursor-pointer"
                  >
                    <HelpCircle className="w-4 h-4" />
                    <span>شرح كامل للبرنامج</span>
                  </button>
                </div>
              </div>
            )}

            {/* Clean Stats Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="sat-card rounded-2xl p-3.5 text-center transition-colors">
                <p className="text-xs text-[var(--sat-text-muted)] font-semibold">القنوات</p>
                <p className="text-2xl font-extrabold tabular-nums mt-0.5 text-[var(--sat-text)]">{channels.length}</p>
              </div>
              <div className="sat-card rounded-2xl p-3.5 text-center transition-colors">
                <p className="text-xs text-[var(--sat-text-muted)] font-semibold">الأقمار</p>
                <p className="text-2xl font-extrabold tabular-nums sat-text-accent mt-0.5">{satellites.length}</p>
              </div>
              <div className="sat-card rounded-2xl p-3.5 text-center transition-colors">
                <p className="text-xs text-[var(--sat-text-muted)] font-semibold">الترددات</p>
                <p className="text-2xl font-extrabold tabular-nums mt-0.5 text-[var(--sat-text)]">{tpCount}</p>
              </div>
              <div className="sat-card rounded-2xl p-3.5 text-center transition-colors">
                <p className="text-xs text-[var(--sat-text-muted)] font-semibold">HD / UHD</p>
                <p className="text-2xl font-extrabold tabular-nums sat-text-primary mt-0.5">{hdCount}</p>
              </div>
            </div>

            {/* Active Satellite Breadcrumb when entered from Satellites tab */}
            {selectedSatId !== 'all' && (
              <div className="sat-card rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSatId('all')}
                  className="text-xs font-bold sat-text-primary inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4 rotate-180" />
                  <span>العودة لكل الأقمار</span>
                </button>
                <span className="text-sm font-extrabold">
                  {satellites.find((s) => s.id === selectedSatId)?.name}
                </span>
              </div>
            )}

            {/* Search & Filters Toolbar */}
            <div className="sat-card rounded-2xl p-3.5 sm:p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <div className="relative md:col-span-5">
                  <Search className="w-4 h-4 text-[var(--sat-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="ابحث باسم القناة أو التردد..."
                    className="w-full min-h-[42px] pr-9 pl-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]/25 focus:border-[var(--sat-primary)] transition"
                  />
                </div>
                <select
                  value={selectedSatId}
                  onChange={(e) => {
                    setSelectedSatId(e.target.value);
                    setVisibleLimit(PAGE_STEP);
                  }}
                  aria-label="تصفية حسب القمر"
                  className="md:col-span-3 min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]/25 focus:border-[var(--sat-primary)] transition"
                >
                  <option value="all">كل الأقمار ({satellites.length})</option>
                  {satellites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setVisibleLimit(PAGE_STEP);
                  }}
                  aria-label="تصفية حسب التصنيف"
                  className="md:col-span-2 min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]/25 focus:border-[var(--sat-primary)] transition"
                >
                  <option value="all">كل الفئات</option>
                  {CHANNEL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <div className="md:col-span-2 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    aria-label="عرض بطاقات"
                    className={`flex-1 min-h-[42px] rounded-xl flex items-center justify-center ${
                      viewMode === 'cards' ? 'sat-btn-primary' : 'sat-surface-muted'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    aria-label="عرض جدول"
                    className={`flex-1 min-h-[42px] rounded-xl flex items-center justify-center ${
                      viewMode === 'table' ? 'sat-btn-primary' : 'sat-surface-muted'
                    }`}
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Type filters + Arabization Tools */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--sat-border)]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', 'الكل'],
                      ['tv', 'تلفزيون'],
                      ['radio', 'راديو'],
                      ['hd', 'HD/UHD'],
                      ['fav', 'المفضلة'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTypeFilter(val)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-bold transition ${
                        typeFilter === val
                          ? 'sat-btn-primary'
                          : 'sat-surface-muted hover:brightness-95'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSmartSort(selectedSatId)}
                    title="ترتيب قياسي: دينية ← أخبار ← أطفال ← عامة ← دراما ← أفلام (عربية ثم أجنبية) ← رياضة ← وثائقيات ← طبخ ← أغاني"
                    className="min-h-[36px] px-3 rounded-lg sat-btn-soft-primary border border-[var(--sat-primary)]/20 text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-95 transition cursor-pointer"
                  >
                    <ListOrdered className="w-3.5 h-3.5" />
                    <span>ترتيب ذكي</span>
                  </button>

                  {config.enableArabize && (
                    <>
                      {aiArabizing ? (
                        <button
                          type="button"
                          onClick={() => {
                            arabizeAbortRef.current?.abort();
                            setAiArabizing(false);
                          }}
                          className="min-h-[36px] px-3 rounded-lg sat-btn-danger text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <StopCircle className="w-3.5 h-3.5" />
                          <span>إلغاء ({aiProgress.done}/{aiProgress.total})</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => runUnifiedArabize(selectedSatId)}
                          className="min-h-[36px] px-3 rounded-lg sat-btn-primary text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          <span>تعريب ذكي</span>
                        </button>
                      )}
                      {revertableCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleRevertArabization(selectedSatId)}
                          className="min-h-[36px] px-3 rounded-lg sat-btn-soft-accent text-xs font-bold inline-flex items-center gap-1 hover:brightness-95 cursor-pointer"
                          title="إرجاع جميع القنوات المعرّبة إلى أسمائها الأصلية"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>الرجوع للأصل ({revertableCount})</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* AI Arabize progress bar */}
              {aiArabizing && aiProgress.total > 0 && (
                <div className="space-y-1">
                  <div className="h-2 rounded-full sat-surface-muted overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${Math.round((aiProgress.done / aiProgress.total) * 100)}%`,
                        backgroundColor: 'var(--sat-primary)',
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--sat-text-muted)] text-center tabular-nums">
                    جارٍ تعريب القنوات: {aiProgress.done} / {aiProgress.total}
                  </p>
                </div>
              )}

              {/* Bulk Delete Bar */}
              {selectedIds.size > 0 && (
                <div className="flex items-center justify-between rounded-xl bg-[var(--sat-danger-soft)] border border-[var(--sat-danger)]/20 px-3.5 py-2.5 text-xs font-bold">
                  <span className="tabular-nums sat-text-danger">محدد: {selectedIds.size} قناة</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="px-2.5 py-1 rounded-lg sat-card"
                    >
                      إلغاء التحديد
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkDelete}
                      className="px-3 py-1 rounded-lg sat-btn-danger inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف المحدد</span>
                    </button>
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
                {config.showImportTab && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('import')}
                    className="min-h-[42px] px-5 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-2"
                  >
                    <FileUp className="w-4 h-4" />
                    <span>استيراد ملف قنوات</span>
                  </button>
                )}
              </div>
            ) : viewMode === 'cards' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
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
                  className="min-h-[42px] px-5 rounded-xl sat-card text-xs font-bold hover:border-[var(--sat-primary)]"
                >
                  عرض المزيد (+{Math.min(PAGE_STEP, filteredChannels.length - visibleLimit)})
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(filteredChannels.length)}
                  className="min-h-[42px] px-5 rounded-xl sat-surface-muted text-xs font-bold hover:brightness-95"
                >
                  عرض الكل ({filteredChannels.length})
                </button>
              </div>
            )}
          </div>
        )}

        {/* SATELLITES TAB */}
        {activeTab === 'satellites' && (
          <SatellitesView
            satellites={satellites}
            channels={channels}
            enableArabize={config.enableArabize}
            onEnterSatellite={(id) => {
              setSelectedSatId(id);
              setActiveTab('channels');
              setVisibleLimit(PAGE_STEP);
            }}
            onAddSatellite={handleAddSatellite}
            onUpdateSatellite={handleUpdateSatellite}
            onDeleteSatellite={handleDeleteSatellite}
            onArabizeSatellite={(satId) => {
              runUnifiedArabize(satId);
            }}
          />
        )}

        {/* IMPORT TAB */}
        {activeTab === 'import' && (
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
        )}

        {/* FREQUENCIES TAB */}
        {activeTab === 'frequencies' && (
          <FrequenciesView
            onAddChannel={handleAddFrequencyChannel}
            onToast={showToast}
          />
        )}

        {/* LATEST CHANNEL LISTS TAB */}
        {activeTab === 'channellists' && (
          <ChannelListsView
            onGoToImport={() => setActiveTab('import')}
            onToast={showToast}
          />
        )}

        {/* FIRMWARE TAB */}
        {activeTab === 'firmware' && (
          <FirmwareView
            pinnedItems={allPinnedFirmware}
            isOwner={isOwner}
            onPinItem={handlePinFirmware}
            onUnpinItem={handleUnpinFirmware}
            onToast={showToast}
          />
        )}

        {/* BISS TAB */}
        {activeTab === 'biss' && (
          <BissView
            pinnedItems={allPinnedBiss}
            isOwner={isOwner}
            onPinItem={handlePinBiss}
            onUnpinItem={handleUnpinBiss}
            onToast={showToast}
          />
        )}

        {/* OWNER PANEL TAB */}
        {activeTab === 'owner' && isOwner && session.ownerUid && (
          <OwnerPanel
            config={config}
            ownerUid={session.ownerUid}
            onSaveConfig={handleSaveConfig}
            onToast={showToast}
          />
        )}

        {/* Contact Footer at bottom of EVERY page */}
        <ContactFooter
          title={config.contactFooterText || 'للاستفسار والتواصل معنا'}
          whatsappLink={config.whatsappLink}
          telegramLink={config.telegramLink}
          developerName={config.developerName}
        />
      </main>

      {/* Sticky Export Bar on Channels tab */}
      {activeTab === 'channels' && (
        <div className="fixed bottom-[72px] lg:bottom-0 left-0 right-0 z-20 bg-[var(--sat-surface)]/95 backdrop-blur-md border-t border-[var(--sat-border)] px-3 py-2.5 flex items-center justify-center gap-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
          <button
            type="button"
            onClick={() => {
              exportInOriginalFormat(dataset, satellites, channels);
              showToast('تم حفظ وتنزيل الملف بنفس الصيغة.', 'success');
            }}
            className="flex-1 max-w-xs min-h-[46px] px-4 rounded-xl sat-btn-primary text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer"
          >
            <Download className="w-4.5 h-4.5 shrink-0" />
            <span className="truncate">حفظ وتنزيل ({origExtLabel})</span>
          </button>
          {config.enableExportAll && (
            <button
              type="button"
              onClick={() => setShowExportAllModal(true)}
              className="flex-1 max-w-xs min-h-[46px] px-4 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface)] text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:bg-[var(--sat-surface-muted)] transition cursor-pointer"
            >
              <FolderArchive className="w-4.5 h-4.5 sat-text-accent shrink-0" />
              <span className="truncate">حفظ بكل الصيغ</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile Bottom Navigation Bar — larger, easier-to-tap icons & clearer Arabic labels */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--sat-surface)]/96 backdrop-blur-md border-t border-[var(--sat-border)] shadow-[0_-6px_22px_rgba(15,23,42,0.08)] pb-safe min-h-[68px] flex items-center justify-start sm:justify-around gap-0.5 overflow-x-auto snap-x px-1.5 py-1.5">
        {navTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`flex-1 min-w-[54px] shrink-0 snap-center min-h-[54px] px-1 rounded-2xl flex flex-col items-center justify-center gap-1 text-[10px] font-extrabold leading-tight transition-all duration-150 active:scale-95 ${
              activeTab === t.id
                ? 'sat-text-primary bg-[var(--sat-primary-soft)] shadow-xs'
                : 'text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-muted)] hover:text-[var(--sat-text)]'
            }`}
          >
            {t.mobileIcon}
            <span className="whitespace-nowrap">{t.mobileLabel}</span>
          </button>
        ))}
      </nav>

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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm sat-card rounded-3xl p-5 shadow-xl space-y-3">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-extrabold">حفظ وتصدير بكل الصيغ</h3>
              <button
                type="button"
                onClick={() => setShowExportAllModal(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--sat-surface-muted)]"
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
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right"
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
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right"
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
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right"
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
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right"
              >
                قائمة M3U
              </button>
              <button
                type="button"
                onClick={() => {
                  exportAsEnigmaBouquet(channels, 'userbouquet.editsat.tv');
                  setShowExportAllModal(false);
                  showToast('تم تصدير باقة Enigma2.', 'success');
                }}
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right"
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
                className="min-h-[42px] px-4 rounded-xl sat-surface-muted text-sm font-bold hover:brightness-95 text-right"
              >
                نسخة JSON كاملة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive User Guide Modal */}
      <GuideModal
        open={showGuide}
        appName={config.appName}
        developerName={config.developerName}
        onClose={() => setShowGuide(false)}
        onNavigate={(tab) => setActiveTab(tab)}
      />

      {/* Mobile-Safe Wrapped Toast (never clips on phone screens!) */}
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

      <PWAInstallBanner />
      <OfflineIndicator />
    </div>
  );
}
