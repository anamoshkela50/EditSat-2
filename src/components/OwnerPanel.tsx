import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BellRing,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Layout,
  Loader2,
  Lock,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { auth, db, isOwnerEmail } from '../lib/firebase';
import {
  generateRandomAccessCode,
  makeId,
  maskAccessCode,
  normalizeSafeUrl,
  normalizeTelegramUrl,
  normalizeWhatsAppUrl,
  sha256Hex,
  triggerDownload,
} from '../lib/utils';
import { computeCountdown } from '../lib/channelOps';
import { matchesCodeSearch, normalizeSearchDigits, registerOwnerPasskey } from '../lib/deviceAuth';
import {
  addLocalCodes,
  bulkDeleteLocalCodes,
  bulkExtendLocalCodes,
  changeLocalOwnerPassword,
  deleteLocalCode,
  hasLocalOwnerPassword,
  isLocalApkToken,
  isStandaloneApkMode,
  listLocalCodes,
  setupLocalOwnerPassword,
  unlinkAllLocalCodes,
  updateLocalCode,
  verifyLocalOwnerPassword,
} from '../lib/localApkAuth';
import { OwnerUpdatesPanel } from './OwnerUpdatesPanel';
import {
  DEFAULT_APP_CONFIG,
  RECEIVER_CODE_GROUPS,
  type AccessCodeRecord,
  type AppConfig,
  type AppTab,
  type CustomLinkItem,
} from '../types';

interface OwnerPanelProps {
  config: AppConfig;
  ownerUid: string;
  ownerToken?: string | null;
  ownerSessionReady?: boolean;
  hasFirebaseOwnerAuth?: boolean;
  onConnectOwnerGoogle?: () => Promise<void>;
  onOwnerTokenIssued?: (token: string) => void;
  onSaveConfig: (next: AppConfig) => Promise<void>;
  onLogout?: () => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

type OwnerSubTab = 'codes' | 'updates' | 'identity' | 'theme' | 'layout' | 'links';

const THEME_PRESETS = [
  {
    name: 'أزرق EditSat (افتراضي)',
    lightPrimary: '#0B57D0',
    lightAccent: '#D9820B',
    lightDanger: '#C93B47',
    lightCanvas: '#F3F6FB',
    darkPrimary: '#60A5FA',
    darkAccent: '#F5B841',
    darkDanger: '#F07178',
    darkCanvas: '#0B1220',
  },
  {
    name: 'زمردي مشرق',
    lightPrimary: '#059669',
    lightAccent: '#D97706',
    lightDanger: '#DC2626',
    lightCanvas: '#F2F9F6',
    darkPrimary: '#10B981',
    darkAccent: '#FBBF24',
    darkDanger: '#EF4444',
    darkCanvas: '#071712',
  },
  {
    name: 'سماوي حيوي',
    lightPrimary: '#0284C7',
    lightAccent: '#EA580C',
    lightDanger: '#DC2626',
    lightCanvas: '#F2F8FC',
    darkPrimary: '#38BDF8',
    darkAccent: '#FB923C',
    darkDanger: '#EF4444',
    darkCanvas: '#081523',
  },
  {
    name: 'كلاسيكي ذهبي',
    lightPrimary: '#1E40AF',
    lightAccent: '#B45309',
    lightDanger: '#B91C1C',
    lightCanvas: '#F8FAFC',
    darkPrimary: '#60A5FA',
    darkAccent: '#F59E0B',
    darkDanger: '#F87171',
    darkCanvas: '#0F172A',
  },
];

export const OwnerPanel: React.FC<OwnerPanelProps> = ({
  config,
  ownerUid,
  ownerToken = null,
  ownerSessionReady = false,
  hasFirebaseOwnerAuth = true,
  onConnectOwnerGoogle,
  onOwnerTokenIssued,
  onSaveConfig,
  onLogout,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<OwnerSubTab>(() => {
    try {
      const saved = localStorage.getItem('editsat_owner_subtab_v1') as OwnerSubTab | null;
      if (
        saved === 'codes' ||
        saved === 'updates' ||
        saved === 'identity' ||
        saved === 'theme' ||
        saved === 'layout' ||
        saved === 'links'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'codes';
  });

  useEffect(() => {
    try {
      localStorage.setItem('editsat_owner_subtab_v1', subTab);
    } catch {
      // ignore
    }
  }, [subTab]);
  const [draft, setDraft] = useState<AppConfig>(config);
  const [saving, setSaving] = useState(false);

  // Owner password management state
  const [pwSource, setPwSource] = useState<'loading' | 'store' | 'unset'>('loading');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [confirmUnlinkAll, setConfirmUnlinkAll] = useState(false);
  const [unlinkingAll, setUnlinkingAll] = useState(false);
  const canEditPassword = Boolean(ownerToken || ownerSessionReady);
  const localApkMode = isStandaloneApkMode() || isLocalApkToken(ownerToken);

  // Owner biometric passkey state
  const [ownerPasskeyRegistered, setOwnerPasskeyRegistered] = useState(false);
  const [ownerPasskeyLoading, setOwnerPasskeyLoading] = useState(false);
  const [ownerPasskeyMsg, setOwnerPasskeyMsg] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Track which code hashes live in the server vault vs legacy Firestore
  const vaultHashesRef = useRef<Set<string>>(new Set());
  const firestoreHashesRef = useRef<Set<string>>(new Set());

  const ownerApiFetch = useCallback(
    (url: string, init?: RequestInit) => {
      const headers: Record<string, string> = {};
      if (init?.headers) {
        Object.assign(headers, init.headers as Record<string, string>);
      }
      if (ownerToken) headers.Authorization = `Bearer ${ownerToken}`;
      return fetch(url, { ...init, credentials: 'include', headers });
    },
    [ownerToken]
  );

  // Access codes state
  const [codes, setCodes] = useState<AccessCodeRecord[]>([]);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [genCount, setGenCount] = useState(1);
  const [genLabel, setGenLabel] = useState('');
  const [genDays, setGenDays] = useState<number>(30);
  const [genReceiverType, setGenReceiverType] = useState<string>('الكل');
  const [generating, setGenerating] = useState(false);
  const [generatedBatch, setGeneratedBatch] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [customDaysByHash, setCustomDaysByHash] = useState<Record<string, string>>({});
  const [bulkAmount, setBulkAmount] = useState<number>(30);
  const [bulkUnit, setBulkUnit] = useState<'days' | 'months'>('days');
  const [bulkScope, setBulkScope] = useState<'all' | 'active'>('all');
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const [selectedCodeHashes, setSelectedCodeHashes] = useState<Set<string>>(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [codeSearch, setCodeSearch] = useState('');
  const [codeStatusFilter, setCodeStatusFilter] = useState<'all' | 'active' | 'unused' | 'bound' | 'expired' | 'disabled'>('all');

  // Custom links form
  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const loadCodes = useCallback(async () => {
    setLoadingCodes(true);
    try {
      const byHash = new Map<string, AccessCodeRecord>();
      const nextVaultSet = new Set<string>();
      const nextFsSet = new Set<string>();

      // 1) In standalone APK mode (no external server), load directly from local device vault
      if (localApkMode) {
        for (const c of listLocalCodes()) {
          nextVaultSet.add(c.codeHash);
          byHash.set(c.codeHash, c);
        }
      } else if (canEditPassword) {
        // 1) Always load from server-side Owner Vault (NO Google sync needed!)
        try {
          const resp = await ownerApiFetch('/api/owner/codes');
          if (resp.ok) {
            const data = (await resp.json().catch(() => ({}))) as { codes?: AccessCodeRecord[] };
            if (Array.isArray(data.codes)) {
              for (const c of data.codes) {
                nextVaultSet.add(c.codeHash);
                byHash.set(c.codeHash, c);
              }
            }
          } else {
            const errData = (await resp.json().catch(() => ({}))) as { error?: string };
            onToast(errData.error || 'تعذّر قراءة الأكواد المحفوظة. أعد تسجيل دخول المالك.', 'error');
          }
        } catch {
          onToast('تعذّر الاتصال بالخادم لقراءة الأكواد.', 'error');
        }
      }

      // 2) Also merge any legacy Firestore codes when Google owner auth is connected,
      //    and automatically persist missing ones into the Owner Vault so Google is never needed again!
      const missingInVault: AccessCodeRecord[] = [];
      const currentUser = auth.currentUser;
      if (hasFirebaseOwnerAuth && currentUser && currentUser.emailVerified && isOwnerEmail(currentUser.email)) {
        try {
          const q = query(collection(db, 'accessCodes'), limit(500));
          const snap = await getDocs(q);
          snap.forEach((d) => {
            const data = d.data() as {
              codeHash: string;
              plainCode?: string;
              mask: string;
              label?: string;
              active: boolean;
              expiresAt?: Timestamp | null;
              deviceId: string;
              deviceFingerprint?: string;
              deviceLabel?: string;
              passkeyCredId?: string;
              passkeyLabel?: string;
              boundIp?: string;
              lastIp?: string;
              receiverType?: string;
              durationDays?: number | null;
              renewCount?: number;
              lastRenewedAt?: Timestamp | null;
              lastUsedAt?: Timestamp | null;
              createdAt?: Timestamp | null;
              updatedAt?: Timestamp | null;
              createdBy: string;
            };
            const rec: AccessCodeRecord = {
              codeHash: data.codeHash,
              plainCode: data.plainCode || '',
              mask: data.mask,
              label: data.label || '',
              active: data.active,
              expiresAt: data.expiresAt ? data.expiresAt.toDate().toISOString() : null,
              deviceId: data.deviceId || '',
              deviceFingerprint: data.deviceFingerprint || '',
              deviceLabel: data.deviceLabel || '',
              passkeyCredId: data.passkeyCredId || '',
              passkeyLabel: data.passkeyLabel || '',
              boundIp: data.boundIp || '',
              lastIp: data.lastIp || '',
              receiverType: data.receiverType || 'الكل',
              durationDays: typeof data.durationDays === 'number' ? data.durationDays : null,
              renewCount: typeof data.renewCount === 'number' ? data.renewCount : 0,
              lastRenewedAt: data.lastRenewedAt ? data.lastRenewedAt.toDate().toISOString() : null,
              lastUsedAt: data.lastUsedAt ? data.lastUsedAt.toDate().toISOString() : null,
              createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : '',
              updatedAt: data.updatedAt ? data.updatedAt.toDate().toISOString() : null,
              createdBy: data.createdBy,
            };
            nextFsSet.add(data.codeHash);
            if (!nextVaultSet.has(data.codeHash)) {
              missingInVault.push(rec);
            }
            if (!byHash.has(data.codeHash)) {
              byHash.set(data.codeHash, rec);
            }
          });
        } catch {
          // ignore legacy Firestore read error when vault already loaded
        }
      }

      if (!localApkMode && canEditPassword && missingInVault.length > 0) {
        try {
          const impResp = await ownerApiFetch('/api/owner/codes/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ codes: missingInVault }),
          });
          if (impResp.ok) {
            const impData = (await impResp.json().catch(() => ({}))) as {
              importedCount?: number;
              codes?: AccessCodeRecord[];
            };
            if (Array.isArray(impData.codes)) {
              byHash.clear();
              nextVaultSet.clear();
              for (const c of impData.codes) {
                nextVaultSet.add(c.codeHash);
                byHash.set(c.codeHash, c);
              }
            }
            if (impData.importedCount && impData.importedCount > 0) {
              onToast(`تم استيراد ${impData.importedCount} كود سابق وحفظها في صفحة المدير.`, 'success');
            }
          }
        } catch {
          // keep merged in-memory display even if import fails transiently
        }
      }

      vaultHashesRef.current = nextVaultSet;
      firestoreHashesRef.current = nextFsSet;
      const list = Array.from(byHash.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setCodes(list);
    } catch {
      onToast('تعذّر تحميل قائمة الأكواد.', 'error');
    } finally {
      setLoadingCodes(false);
    }
  }, [canEditPassword, hasFirebaseOwnerAuth, localApkMode, ownerApiFetch, onToast]);

  useEffect(() => {
    loadCodes().catch(() => {
      onToast('تعذّر تحميل قائمة الأكواد.', 'error');
    });
  }, [loadCodes, onToast]);

  useEffect(() => {
    if (localApkMode) {
      setPwSource(hasLocalOwnerPassword() ? 'store' : 'unset');
      setOwnerPasskeyRegistered(false);
      return;
    }
    let cancelled = false;
    fetch('/api/owner/status', { credentials: 'include' })
      .then((r) => r.json())
      .then((data: { source?: 'store' | 'unset'; configured?: boolean }) => {
        if (!cancelled) setPwSource(data?.source === 'unset' || data?.configured === false ? 'unset' : 'store');
      })
      .catch(() => {
        if (!cancelled) setPwSource('store');
      });
    fetch('/api/owner/passkey-status', { credentials: 'include' })
      .then((r) => r.json())
      .then((data: { registered?: boolean }) => {
        if (!cancelled) setOwnerPasskeyRegistered(Boolean(data?.registered));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [localApkMode]);

  const handlePasswordAction = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage(null);
    if (pwSource === 'unset') {
      const p = newPw.trim();
      if (p.length < 4 || p.length > 64) {
        setPwMessage({ type: 'error', text: 'يجب أن يكون الباسورد بين 4 و64 حرفاً أو رقماً.' });
        return;
      }
      if (p !== confirmPw.trim()) {
        setPwMessage({ type: 'error', text: 'كلمتا المرور غير متطابقتين.' });
        return;
      }
      setPwSaving(true);
      try {
        if (localApkMode) {
          const res = await setupLocalOwnerPassword(p);
          if (!res.ok) {
            setPwMessage({ type: 'error', text: res.error });
            return;
          }
          onOwnerTokenIssued?.(res.token);
          setPwSource('store');
          setNewPw('');
          setConfirmPw('');
          setPwMessage({ type: 'success', text: 'تم تعيين باسورد المالك محلياً على الهاتف بنجاح.' });
          return;
        }
        const resp = await fetch('/api/owner/setup', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: p }),
        });
        const data = (await resp.json().catch(() => ({}))) as { token?: string; error?: string };
        if (!resp.ok || !data.token) {
          setPwMessage({ type: 'error', text: data.error || 'تعذّر حفظ الباسورد.' });
          return;
        }
        onOwnerTokenIssued?.(data.token);
        setPwSource('store');
        setNewPw('');
        setConfirmPw('');
        setPwMessage({ type: 'success', text: 'تم تعيين باسورد المالك بنجاح.' });
      } catch {
        setPwMessage({ type: 'error', text: 'تعذّر الاتصال بالخادم.' });
      } finally {
        setPwSaving(false);
      }
      return;
    }

    if (!canEditPassword) {
      const cur = currentPw.trim();
      if (!cur) {
        setPwMessage({ type: 'error', text: 'أدخل الباسورد الحالي لفتح التعديل.' });
        return;
      }
      setPwSaving(true);
      try {
        if (localApkMode) {
          const res = await verifyLocalOwnerPassword(cur);
          if (!res.ok) {
            setPwMessage({ type: 'error', text: res.error });
            return;
          }
          onOwnerTokenIssued?.(res.token);
          setCurrentPw('');
          setPwMessage({ type: 'success', text: 'تم التحقق. يمكنك الآن تغيير الباسورد.' });
          return;
        }
        const resp = await fetch('/api/owner/login', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: cur }),
        });
        const data = (await resp.json().catch(() => ({}))) as { token?: string; error?: string };
        if (!resp.ok || !data.token) {
          setPwMessage({ type: 'error', text: data.error || 'الباسورد غير صحيح.' });
          return;
        }
        onOwnerTokenIssued?.(data.token);
        setCurrentPw('');
        setPwMessage({ type: 'success', text: 'تم التحقق. يمكنك الآن تغيير الباسورد.' });
      } catch {
        setPwMessage({ type: 'error', text: 'تعذّر الاتصال بالخادم.' });
      } finally {
        setPwSaving(false);
      }
      return;
    }

    const cur = currentPw.trim();
    const nxt = newPw.trim();
    if (!cur || !nxt) {
      setPwMessage({ type: 'error', text: 'أدخل الباسورد الحالي والجديد.' });
      return;
    }
    if (nxt.length < 4 || nxt.length > 64) {
      setPwMessage({ type: 'error', text: 'يجب أن يكون الباسورد الجديد بين 4 و64 حرفاً أو رقماً.' });
      return;
    }
    if (nxt !== confirmPw.trim()) {
      setPwMessage({ type: 'error', text: 'تأكيد الباسورد الجديد غير مطابق.' });
      return;
    }
    setPwSaving(true);
    try {
      if (localApkMode) {
        const res = await changeLocalOwnerPassword(cur, nxt);
        if (!res.ok) {
          setPwMessage({ type: 'error', text: res.error });
          return;
        }
        onOwnerTokenIssued?.(res.token);
        setCurrentPw('');
        setNewPw('');
        setConfirmPw('');
        setPwMessage({ type: 'success', text: 'تم تحديث باسورد المالك محلياً على الهاتف بنجاح.' });
        onToast('تم تغيير باسورد المالك.', 'success');
        return;
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (ownerToken) headers.Authorization = `Bearer ${ownerToken}`;
      const resp = await fetch('/api/owner/change-password', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({ currentPassword: cur, newPassword: nxt }),
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        setPwMessage({ type: 'error', text: data.error || 'تعذّر تغيير الباسورد.' });
        return;
      }
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwMessage({ type: 'success', text: 'تم تحديث باسورد المالك بنجاح.' });
      onToast('تم تغيير باسورد المالك.', 'success');
    } catch {
      setPwMessage({ type: 'error', text: 'تعذّر الاتصال بالخادم.' });
    } finally {
      setPwSaving(false);
    }
  };

  const hasOwnerFsAuth = () => {
    const currentUser = auth.currentUser;
    return Boolean(hasFirebaseOwnerAuth && currentUser && currentUser.emailVerified && isOwnerEmail(currentUser.email));
  };

  const handleRegisterOwnerPasskey = async () => {
    setOwnerPasskeyMsg(null);
    if (localApkMode) {
      setOwnerPasskeyMsg({
        type: 'error',
        text: 'بصمة المدير تتطلب ربط التطبيق بخادم خارجي أو استخدامها من المتصفح.',
      });
      return;
    }
    if (!canEditPassword) {
      setOwnerPasskeyMsg({ type: 'error', text: 'أدخل باسورد المالك أولاً لتفعيل البصمة.' });
      return;
    }
    setOwnerPasskeyLoading(true);
    try {
      const res = await registerOwnerPasskey(config.appName || 'EditSat', ownerToken);
      if (!res.ok) {
        setOwnerPasskeyMsg({ type: 'error', text: res.error });
        return;
      }
      setOwnerPasskeyRegistered(true);
      setOwnerPasskeyMsg({ type: 'success', text: 'تم تفعيل بصمة المدير بنجاح.' });
      onToast('تم تفعيل بصمة المدير.', 'success');
    } finally {
      setOwnerPasskeyLoading(false);
    }
  };

  const handleDeleteOwnerPasskey = async () => {
    setOwnerPasskeyMsg(null);
    setOwnerPasskeyLoading(true);
    try {
      const resp = await ownerApiFetch('/api/owner/passkey', { method: 'DELETE' });
      if (!resp.ok) {
        const d = (await resp.json().catch(() => ({}))) as { error?: string };
        setOwnerPasskeyMsg({ type: 'error', text: d.error || 'تعذّر حذف بصمة المدير.' });
        return;
      }
      setOwnerPasskeyRegistered(false);
      setOwnerPasskeyMsg({ type: 'success', text: 'تم حذف بصمة المدير.' });
      onToast('تم حذف بصمة المدير.', 'success');
    } catch {
      setOwnerPasskeyMsg({ type: 'error', text: 'تعذّر الاتصال بالخادم.' });
    } finally {
      setOwnerPasskeyLoading(false);
    }
  };

  const handleGenerateCodes = async () => {
    const count = Math.max(1, Math.min(50, Math.floor(genCount) || 1));
    setGenerating(true);
    const createdPlain: string[] = [];
    try {
      const expiresAtIso =
        genDays > 0 ? new Date(Date.now() + genDays * 24 * 60 * 60 * 1000).toISOString() : null;
      const nowIso = new Date().toISOString();
      const payloadCodes: Array<Record<string, unknown>> = [];

      for (let i = 0; i < count; i++) {
        const plain = generateRandomAccessCode();
        const codeHash = await sha256Hex(plain);
        const mask = maskAccessCode(plain);
        payloadCodes.push({
          codeHash,
          plainCode: plain,
          mask,
          label: (genLabel.trim() || (count > 1 ? `دفعة ${i + 1}` : 'مستخدم')).slice(0, 80),
          active: true,
          expiresAt: expiresAtIso,
          receiverType: genReceiverType,
          durationDays: genDays > 0 ? genDays : null,
          createdAt: nowIso,
        });
        createdPlain.push(plain);
      }

      if (localApkMode) {
        const localItems: AccessCodeRecord[] = payloadCodes.map((item) => ({
          codeHash: String(item.codeHash),
          plainCode: String(item.plainCode || ''),
          mask: String(item.mask || ''),
          label: String(item.label || 'مستخدم'),
          active: true,
          expiresAt: (item.expiresAt as string | null) ?? null,
          deviceId: '',
          deviceFingerprint: '',
          deviceLabel: '',
          passkeyCredId: '',
          passkeyLabel: '',
          boundIp: '',
          lastIp: '',
          receiverType: String(item.receiverType || 'الكل'),
          durationDays: typeof item.durationDays === 'number' ? item.durationDays : null,
          renewCount: 0,
          lastRenewedAt: null,
          lastUsedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
          createdBy: 'local-owner',
        }));
        addLocalCodes(localItems);
        setGeneratedBatch(createdPlain);
        onToast(`تم إنشاء ${createdPlain.length} كود وحفظها محلياً على هذا الهاتف.`, 'success');
        await loadCodes();
        return;
      }

      if (canEditPassword) {
        const resp = await ownerApiFetch('/api/owner/codes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ codes: payloadCodes }),
        });
        if (!resp.ok) {
          const d = (await resp.json().catch(() => ({}))) as { error?: string };
          onToast(d.error || 'تعذّر إنشاء الأكواد.', 'error');
          return;
        }
        setGeneratedBatch(createdPlain);
        onToast(`تم إنشاء ${createdPlain.length} كود دخول وحفظها في صفحة المدير.`, 'success');
        await loadCodes();
        return;
      }

      // Fallback only if password session somehow missing and Google owner auth is active
      if (hasOwnerFsAuth()) {
        const verifiedUid = ownerUid || auth.currentUser?.uid || '';
        const expiresTs = expiresAtIso ? Timestamp.fromDate(new Date(expiresAtIso)) : null;
        for (const item of payloadCodes) {
          const codeHash = String(item.codeHash);
          await setDoc(doc(db, 'accessCodes', codeHash), {
            ...item,
            expiresAt: expiresTs,
            deviceId: '',
            deviceFingerprint: '',
            deviceLabel: '',
            passkeyCredId: '',
            passkeyLabel: '',
            boundIp: '',
            lastIp: '',
            renewCount: 0,
            lastRenewedAt: null,
            lastUsedAt: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: verifiedUid,
          });
        }
        setGeneratedBatch(createdPlain);
        onToast(`تم إنشاء ${createdPlain.length} كود دخول بنجاح.`, 'success');
        await loadCodes();
        return;
      }

      onToast('أدخل باسورد المالك أولاً لإنشاء الأكواد.', 'error');
    } catch {
      onToast('تعذّر إنشاء الأكواد. حاول مرة أخرى.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleActive = async (rec: AccessCodeRecord) => {
    const nextActive = !rec.active;
    try {
      if (localApkMode && vaultHashesRef.current.has(rec.codeHash)) {
        updateLocalCode(rec.codeHash, { active: nextActive });
      } else if (vaultHashesRef.current.has(rec.codeHash) && canEditPassword) {
        const resp = await ownerApiFetch(`/api/owner/codes/${rec.codeHash}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: nextActive }),
        });
        if (!resp.ok) throw new Error('vault');
      } else if (firestoreHashesRef.current.has(rec.codeHash) && hasOwnerFsAuth()) {
        await updateDoc(doc(db, 'accessCodes', rec.codeHash), {
          active: nextActive,
          updatedAt: serverTimestamp(),
        });
      } else {
        onToast('سجّل دخول المالك لتعديل هذا الكود.', 'error');
        return;
      }
      setCodes((prev) =>
        prev.map((c) => (c.codeHash === rec.codeHash ? { ...c, active: nextActive } : c))
      );
      onToast(rec.active ? 'تم إيقاف الكود.' : 'تم تفعيل الكود.', 'success');
    } catch {
      onToast('تعذّر تحديث حالة الكود.', 'error');
    }
  };

  const handleResetDevice = async (rec: AccessCodeRecord) => {
    try {
      if (localApkMode && vaultHashesRef.current.has(rec.codeHash)) {
        updateLocalCode(rec.codeHash, {
          deviceId: '',
          deviceFingerprint: '',
          deviceLabel: '',
          passkeyCredId: '',
          passkeyLabel: '',
          boundIp: '',
        });
      } else if (vaultHashesRef.current.has(rec.codeHash) && canEditPassword) {
        const resp = await ownerApiFetch(`/api/owner/codes/${rec.codeHash}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: '',
            deviceFingerprint: '',
            deviceLabel: '',
            passkeyCredId: '',
            passkeyLabel: '',
            boundIp: '',
          }),
        });
        if (!resp.ok) throw new Error('vault');
      } else if (firestoreHashesRef.current.has(rec.codeHash) && hasOwnerFsAuth()) {
        await updateDoc(doc(db, 'accessCodes', rec.codeHash), {
          deviceId: '',
          deviceFingerprint: '',
          deviceLabel: '',
          passkeyCredId: '',
          passkeyLabel: '',
          boundIp: '',
          updatedAt: serverTimestamp(),
        });
      } else {
        onToast('سجّل دخول المالك لفك ارتباط هذا الكود.', 'error');
        return;
      }
      setCodes((prev) =>
        prev.map((c) =>
          c.codeHash === rec.codeHash
            ? {
                ...c,
                deviceId: '',
                deviceFingerprint: '',
                deviceLabel: '',
                passkeyCredId: '',
                passkeyLabel: '',
                boundIp: '',
              }
            : c
        )
      );
      onToast('تم فك ربط الهاتف والبصمة.', 'success');
    } catch {
      onToast('تعذّر فك الارتباط.', 'error');
    }
  };

  const handleExtendCode = async (rec: AccessCodeRecord, daysToAdd: number | null) => {
    try {
      let nextIso: string | null = null;
      if (daysToAdd !== null) {
        const baseMs =
          rec.expiresAt && new Date(rec.expiresAt).getTime() > Date.now()
            ? new Date(rec.expiresAt).getTime()
            : Date.now();
        nextIso = new Date(baseMs + daysToAdd * 86400_000).toISOString();
      }
      const nextRenewCount = (rec.renewCount || 0) + 1;
      if (localApkMode && vaultHashesRef.current.has(rec.codeHash)) {
        updateLocalCode(rec.codeHash, {
          expiresAt: nextIso,
          active: true,
          durationDays: daysToAdd,
          renewCount: nextRenewCount,
          lastRenewedAt: new Date().toISOString(),
        });
      } else if (vaultHashesRef.current.has(rec.codeHash) && canEditPassword) {
        const resp = await ownerApiFetch(`/api/owner/codes/${rec.codeHash}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expiresAt: nextIso,
            active: true,
            durationDays: daysToAdd,
            renewCount: nextRenewCount,
            lastRenewedAt: new Date().toISOString(),
          }),
        });
        if (!resp.ok) throw new Error('vault');
      } else if (firestoreHashesRef.current.has(rec.codeHash) && hasOwnerFsAuth()) {
        await updateDoc(doc(db, 'accessCodes', rec.codeHash), {
          expiresAt: nextIso ? Timestamp.fromDate(new Date(nextIso)) : null,
          active: true,
          durationDays: daysToAdd,
          renewCount: nextRenewCount,
          lastRenewedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        onToast('سجّل دخول المالك لتمديد هذا الكود.', 'error');
        return;
      }
      await loadCodes();
      onToast(
        daysToAdd === null ? 'تم تحويل الكود إلى دائم وتفعيله.' : `تم زيادة مدة الكود +${daysToAdd} يوم.`,
        'success'
      );
    } catch {
      onToast('تعذّر تمديد مدة الكود.', 'error');
    }
  };

  const handleBulkExtendCodes = async (daysToAdd: number, labelText?: string) => {
    const targets = codes.filter((c) => (bulkScope === 'active' ? c.active : true));
    if (targets.length === 0) {
      onToast('لا توجد أكواد مطابقة للتجديد.', 'info');
      return;
    }
    if (!Number.isFinite(daysToAdd) || daysToAdd < 1) {
      onToast('أدخل مدة صحيحة للتجديد.', 'error');
      return;
    }
    setBulkUpdating(true);
    try {
      const cleanDays = Math.floor(daysToAdd);
      if (localApkMode && vaultHashesRef.current.size > 0) {
        bulkExtendLocalCodes(cleanDays, bulkScope);
      } else if (canEditPassword && vaultHashesRef.current.size > 0) {
        const resp = await ownerApiFetch('/api/owner/codes/bulk-extend', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ daysToAdd: cleanDays, scope: bulkScope }),
        });
        if (!resp.ok) throw new Error('vault');
      }
      const fsTargets = targets.filter(
        (c) => !vaultHashesRef.current.has(c.codeHash) && firestoreHashesRef.current.has(c.codeHash)
      );
      if (fsTargets.length > 0 && hasOwnerFsAuth()) {
        const nowMs = Date.now();
        const addedMs = cleanDays * 86400_000;
        for (let i = 0; i < fsTargets.length; i += 400) {
          const chunk = fsTargets.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const rec of chunk) {
            const baseMs =
              rec.expiresAt && new Date(rec.expiresAt).getTime() > nowMs
                ? new Date(rec.expiresAt).getTime()
                : nowMs;
            batch.update(doc(db, 'accessCodes', rec.codeHash), {
              expiresAt: Timestamp.fromDate(new Date(baseMs + addedMs)),
              active: true,
              durationDays: cleanDays,
              renewCount: (rec.renewCount || 0) + 1,
              lastRenewedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
      }
      await loadCodes();
      onToast(
        `تم تجديد ${targets.length} كود (${labelText || `+${cleanDays} يوم`}) بنجاح.`,
        'success'
      );
    } catch {
      onToast('تعذّر التجديد الجماعي للأكواد.', 'error');
    } finally {
      setBulkUpdating(false);
    }
  };

  const getActivityInfo = (rec: AccessCodeRecord, isExpired: boolean) => {
    if (!rec.active) return { label: 'موقوف', cls: 'text-red-600 dark:text-red-400', dot: 'bg-red-500' };
    if (isExpired) return { label: 'منتهي الصلاحية', cls: 'text-red-600 dark:text-red-400', dot: 'bg-red-500' };
    if (!rec.deviceId && !rec.deviceFingerprint && !rec.lastUsedAt) {
      return { label: 'غير مستخدم بعد', cls: 'text-[var(--sat-text-muted)]', dot: 'bg-slate-400' };
    }
    if (rec.lastUsedAt) {
      const mins = (Date.now() - new Date(rec.lastUsedAt).getTime()) / 60000;
      if (mins <= 20) return { label: 'المستخدم نشط الآن', cls: 'text-emerald-600 dark:text-emerald-400', dot: 'bg-emerald-500' };
      if (mins <= 1440) return { label: 'نشط اليوم', cls: 'text-emerald-600 dark:text-emerald-400', dot: 'bg-emerald-500' };
      const days = Math.floor(mins / 1440);
      return {
        label: `غير نشط منذ ${days} يوم`,
        cls: 'text-amber-600 dark:text-amber-400',
        dot: 'bg-amber-500',
      };
    }
    return { label: 'مربوط بجهاز', cls: 'text-[var(--sat-primary)]', dot: 'bg-[var(--sat-primary)]' };
  };

  const handleDeleteCode = async (rec: AccessCodeRecord) => {
    try {
      if (localApkMode && vaultHashesRef.current.has(rec.codeHash)) {
        deleteLocalCode(rec.codeHash);
        vaultHashesRef.current.delete(rec.codeHash);
      } else if (vaultHashesRef.current.has(rec.codeHash) && canEditPassword) {
        const resp = await ownerApiFetch(`/api/owner/codes/${rec.codeHash}`, { method: 'DELETE' });
        if (!resp.ok) throw new Error('vault');
        vaultHashesRef.current.delete(rec.codeHash);
      } else if (firestoreHashesRef.current.has(rec.codeHash) && hasOwnerFsAuth()) {
        await deleteDoc(doc(db, 'accessCodes', rec.codeHash));
        firestoreHashesRef.current.delete(rec.codeHash);
      } else {
        onToast('سجّل دخول المالك لحذف هذا الكود.', 'error');
        return;
      }
      setCodes((prev) => prev.filter((c) => c.codeHash !== rec.codeHash));
      onToast('تم حذف الكود نهائياً.', 'success');
    } catch {
      onToast('تعذّر حذف الكود.', 'error');
    }
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
      onToast('تم النسخ بنجاح.', 'success');
    } catch {
      onToast('تعذّر النسخ تلقائياً.', 'error');
    }
  };

  const handleSaveAll = async () => {
    if (!hasFirebaseOwnerAuth && !localApkMode) {
      onToast('اربط حساب Google أولاً لحفظ ونشر الإعدادات.', 'error');
      return;
    }
    setSaving(true);
    try {
      const cleanedLinks: CustomLinkItem[] = draft.customLinks
        .map((l) => ({ ...l, url: normalizeSafeUrl(l.url) }))
        .filter((l) => l.title.trim() && l.url);

      await onSaveConfig({
        ...draft,
        customLinks: cleanedLinks.slice(0, 12),
      });
      onToast(
        localApkMode && !hasFirebaseOwnerAuth
          ? 'تم حفظ الإعدادات وتطبيقها محلياً على هذا الهاتف.'
          : 'تم حفظ جميع إعدادات التطبيق ونشرها فوراً.',
        'success'
      );
    } catch {
      onToast('تعذّر حفظ الإعدادات. تأكد من اتصالك بالإنترنت.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportBackup = () => {
    triggerDownload(
      new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json;charset=utf-8' }),
      'editsat_config_backup.json'
    );
    onToast('تم تنزيل نسخة احتياطية للإعدادات.', 'success');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Partial<AppConfig>;
      setDraft((prev) => ({ ...prev, ...parsed }));
      onToast('تم استيراد النسخة الاحتياطية — اضغط «حفظ ونشر» لتطبيقها.', 'info');
    } catch {
      onToast('ملف النسخة الاحتياطية غير صالح.', 'error');
    }
    e.target.value = '';
  };

  const waPreview = normalizeWhatsAppUrl(draft.whatsappLink);
  const tgPreview = normalizeTelegramUrl(draft.telegramLink);

  const filteredCodes = useMemo(() => {
    const now = Date.now();
    return codes.filter((rec) => {
      const isExpired = Boolean(rec.expiresAt && new Date(rec.expiresAt).getTime() <= now);
      if (codeStatusFilter === 'active' && (!rec.active || isExpired)) return false;
      if (codeStatusFilter === 'disabled' && rec.active) return false;
      if (codeStatusFilter === 'expired' && !isExpired) return false;
      if (codeStatusFilter === 'bound' && !rec.deviceId && !rec.deviceFingerprint && !rec.boundIp) return false;
      if (codeStatusFilter === 'unused' && (rec.deviceId || rec.deviceFingerprint || rec.lastUsedAt)) return false;

      return matchesCodeSearch(rec, codeSearch);
    });
  }, [codes, codeSearch, codeStatusFilter]);

  const renderHighlightedCode = (value: string, rawQuery: string) => {
    const q = normalizeSearchDigits(rawQuery).trim().replace(/[\s\-_•*]/g, '');
    if (!q) return value;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${escaped})`, 'gi');
    const parts = value.split(regex);
    if (parts.length === 1) return value;
    return parts.map((part, idx) =>
      part.toLowerCase() === q.toLowerCase() ? (
        <mark key={idx} className="bg-amber-300/80 dark:bg-amber-500/40 text-inherit rounded px-0.5">
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  const toggleSelectCode = (hash: string) => {
    setSelectedCodeHashes((prev) => {
      const next = new Set(prev);
      if (next.has(hash)) next.delete(hash);
      else next.add(hash);
      return next;
    });
  };

  const selectCodesByPredicate = (predicate: (rec: AccessCodeRecord) => boolean, label: string) => {
    const matched = codes.filter(predicate).map((r) => r.codeHash);
    setSelectedCodeHashes(new Set(matched));
    onToast(
      matched.length > 0 ? `تم تحديد ${matched.length} كود (${label}).` : `لا توجد أكواد مطابقة (${label}).`,
      matched.length > 0 ? 'info' : 'info'
    );
  };

  const handleBulkDeleteSelected = async () => {
    const targets = Array.from(selectedCodeHashes);
    if (targets.length === 0) return;
    setBulkDeleting(true);
    try {
      const vaultTargets = targets.filter((h) => vaultHashesRef.current.has(h));
      const fsTargets = targets.filter((h) => !vaultHashesRef.current.has(h) && firestoreHashesRef.current.has(h));

      if (localApkMode && vaultTargets.length > 0) {
        bulkDeleteLocalCodes(vaultTargets);
        vaultTargets.forEach((h) => vaultHashesRef.current.delete(h));
      } else if (vaultTargets.length > 0 && canEditPassword) {
        const resp = await ownerApiFetch('/api/owner/codes/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ codeHashes: vaultTargets }),
        });
        if (!resp.ok) throw new Error('vault');
        vaultTargets.forEach((h) => vaultHashesRef.current.delete(h));
      }
      if (fsTargets.length > 0 && hasOwnerFsAuth()) {
        for (let i = 0; i < fsTargets.length; i += 400) {
          const chunk = fsTargets.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const hash of chunk) {
            batch.delete(doc(db, 'accessCodes', hash));
          }
          await batch.commit();
        }
        fsTargets.forEach((h) => firestoreHashesRef.current.delete(h));
      }
      const removedSet = new Set(targets);
      setCodes((prev) => prev.filter((c) => !removedSet.has(c.codeHash)));
      setSelectedCodeHashes(new Set());
      setConfirmBulkDelete(false);
      onToast(`تم حذف ${targets.length} كود بنجاح.`, 'success');
    } catch {
      onToast('تعذّر حذف بعض الأكواد. تحقق من الاتصال وأعد المحاولة.', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  const boundCodesCount = useMemo(
    () =>
      codes.filter((c) => Boolean(c.deviceId || c.deviceFingerprint || c.boundIp || c.passkeyCredId)).length,
    [codes]
  );

  const handleUnlinkAllDevices = async () => {
    const targets = codes.filter((c) =>
      Boolean(c.deviceId || c.deviceFingerprint || c.boundIp || c.passkeyCredId)
    );
    if (targets.length === 0) {
      setConfirmUnlinkAll(false);
      onToast('لا توجد أجهزة مرتبطة حالياً.', 'info');
      return;
    }
    setUnlinkingAll(true);
    try {
      if (localApkMode && vaultHashesRef.current.size > 0) {
        unlinkAllLocalCodes();
      } else if (canEditPassword && vaultHashesRef.current.size > 0) {
        const resp = await ownerApiFetch('/api/owner/codes/unlink-all', { method: 'POST' });
        if (!resp.ok) throw new Error('vault');
      }
      const fsTargets = targets.filter(
        (c) => !vaultHashesRef.current.has(c.codeHash) && firestoreHashesRef.current.has(c.codeHash)
      );
      if (fsTargets.length > 0 && hasOwnerFsAuth()) {
        for (let i = 0; i < fsTargets.length; i += 400) {
          const chunk = fsTargets.slice(i, i + 400);
          const batch = writeBatch(db);
          for (const rec of chunk) {
            batch.update(doc(db, 'accessCodes', rec.codeHash), {
              deviceId: '',
              deviceFingerprint: '',
              deviceLabel: '',
              boundIp: '',
              passkeyCredId: '',
              passkeyLabel: '',
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        }
      }
      const cleared = new Set(targets.map((t) => t.codeHash));
      setCodes((prev) =>
        prev.map((c) =>
          cleared.has(c.codeHash)
            ? {
                ...c,
                deviceId: '',
                deviceFingerprint: '',
                deviceLabel: '',
                boundIp: '',
                passkeyCredId: '',
                passkeyLabel: '',
              }
            : c
        )
      );
      setConfirmUnlinkAll(false);
      onToast(`تم فك ارتباط ${targets.length} جهاز بنجاح. يمكنهم إعادة الربط الآن.`, 'success');
    } catch {
      onToast('تعذّر فك ارتباط بعض الأجهزة. تحقق من الاتصال وأعد المحاولة.', 'error');
    } finally {
      setUnlinkingAll(false);
    }
  };

  const subTabs: Array<{ id: OwnerSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'codes', label: 'أكواد الدخول', icon: <KeyRound className="w-4 h-4" /> },
    { id: 'updates', label: 'إشعارات التحديث', icon: <BellRing className="w-4 h-4" /> },
    { id: 'identity', label: 'الإعدادات والباسورد', icon: <Settings className="w-4 h-4" /> },
    { id: 'theme', label: 'الألوان', icon: <Palette className="w-4 h-4" /> },
    { id: 'layout', label: 'التخطيط والأقسام', icon: <Layout className="w-4 h-4" /> },
    { id: 'links', label: 'التواصل والروابط', icon: <ExternalLink className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-5">
      {/* Header + Save Action */}
      <div className="sat-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold">لوحة تحكم المالك</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="min-h-[40px] px-3 rounded-xl border border-[var(--sat-border)] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[var(--sat-surface-muted)]"
          >
            <Download className="w-4 h-4" />
            <span>نسخ احتياطي</span>
          </button>
          <label className="min-h-[40px] px-3 rounded-xl border border-[var(--sat-border)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--sat-surface-muted)]">
            <Upload className="w-4 h-4" />
            <span>استعادة</span>
            <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
          </label>
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className="min-h-[40px] px-4 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>حفظ ونشر الإعدادات</span>
          </button>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[40px] px-3.5 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-extrabold inline-flex items-center gap-1.5 hover:brightness-95 transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج</span>
            </button>
          )}
        </div>
      </div>

      {/* Optional compact Google sync action ONLY for publishing global app config */}
      {!hasFirebaseOwnerAuth && onConnectOwnerGoogle && subTab !== 'codes' && (
        <div className="sat-card rounded-2xl p-3.5 border border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>لنشر إعدادات المظهر والأقسام للجميع:</span>
          </div>
          <button
            type="button"
            disabled={connectingGoogle}
            onClick={async () => {
              setConnectingGoogle(true);
              try {
                await onConnectOwnerGoogle();
              } finally {
                setConnectingGoogle(false);
              }
            }}
            className="min-h-[38px] px-4 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            {connectingGoogle ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            <span>ربط Google للنشر</span>
          </button>
        </div>
      )}

      {/* Sub Tabs — balanced 3x2 grid on mobile/tablet, 1 row on desktop */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`min-h-[44px] px-2.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
              subTab === t.id
                ? 'sat-btn-primary shadow-sm'
                : 'sat-card border border-[var(--sat-border)] hover:bg-[var(--sat-surface-muted)]'
            }`}
          >
            {t.icon}
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>

      {/* APP UPDATES BROADCAST TAB */}
      {subTab === 'updates' && (
        <OwnerUpdatesPanel
          ownerToken={ownerToken}
          hasFirebaseOwnerAuth={hasFirebaseOwnerAuth}
          onToast={onToast}
        />
      )}

      {/* ACCESS CODES TAB */}
      {subTab === 'codes' && (
        <div className="space-y-4">
          <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-4">
            <h3 className="text-base font-bold">إنشاء أكواد عشوائية للمستخدمين</h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--sat-text-muted)] mb-1">اسم / ملاحظة</label>
                <input
                  type="text"
                  value={genLabel}
                  onChange={(e) => setGenLabel(e.target.value)}
                  placeholder="مثال: أحمد"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--sat-text-muted)] mb-1">نوع الريسيفر</label>
                <select
                  value={genReceiverType}
                  onChange={(e) => setGenReceiverType(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
                >
                  {RECEIVER_CODE_GROUPS.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--sat-text-muted)] mb-1">العدد (حتى 50)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={genCount}
                  onChange={(e) => setGenCount(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--sat-text-muted)] mb-1">الصلاحية (يوم / 0 دائم)</label>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={genDays}
                  onChange={(e) => setGenDays(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm tabular-nums"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleGenerateCodes}
                  disabled={generating}
                  className="w-full min-h-[42px] rounded-xl sat-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>توليد الأكواد</span>
                </button>
              </div>
            </div>

            {generatedBatch.length > 0 && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    تم إنشاء {generatedBatch.length} كود — انسخها أو حمّلها الآن (تُحفظ مشفّرة فقط):
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(generatedBatch.join('\n'), 'batch')}
                      className="min-h-[36px] px-3 rounded-lg bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      {copiedId === 'batch' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>نسخ الكل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerDownload(
                          new Blob([generatedBatch.join('\n')], { type: 'text/plain;charset=utf-8' }),
                          `EditSat_codes_${new Date().toISOString().slice(0, 10)}.txt`
                        )
                      }
                      className="min-h-[36px] px-3 rounded-lg bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>TXT</span>
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {generatedBatch.map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => copyText(code, code)}
                      className="flex items-center justify-between px-3 py-2 rounded-lg sat-card font-mono-data text-sm font-bold hover:border-[var(--sat-primary)]"
                    >
                      <span dir="ltr">{code}</span>
                      {copiedId === code ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-[var(--sat-text-muted)]" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold">
                الأكواد المسجلة ({codeSearch.trim() || codeStatusFilter !== 'all' ? `${filteredCodes.length} من ${codes.length}` : codes.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                {!hasFirebaseOwnerAuth && onConnectOwnerGoogle && codes.length > 0 && (
                  <button
                    type="button"
                    disabled={connectingGoogle}
                    onClick={async () => {
                      setConnectingGoogle(true);
                      try {
                        await onConnectOwnerGoogle();
                      } finally {
                        setConnectingGoogle(false);
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)] sat-text-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    {connectingGoogle ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    <span>استيراد الأكواد السابقة</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={loadCodes}
                  className="min-h-[38px] px-3 rounded-xl border border-[var(--sat-border)] text-xs font-bold inline-flex items-center gap-1.5 hover:bg-[var(--sat-surface-muted)] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingCodes ? 'animate-spin' : ''}`} />
                  <span>تحديث</span>
                </button>
              </div>
            </div>

            {codes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-[var(--sat-text-muted)] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={codeSearch}
                    onChange={(e) => setCodeSearch(e.target.value)}
                    placeholder="ابحث بأي رقم أو حرف من الكود أو الاسم أو نوع الهاتف..."
                    className="w-full min-h-[42px] pr-9 pl-9 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]/25 focus:border-[var(--sat-primary)]"
                  />
                  {codeSearch && (
                    <button
                      type="button"
                      onClick={() => setCodeSearch('')}
                      aria-label="مسح البحث"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[var(--sat-text-muted)] hover:text-[var(--sat-text)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <select
                  value={codeStatusFilter}
                  onChange={(e) => setCodeStatusFilter(e.target.value as typeof codeStatusFilter)}
                  aria-label="تصفية حسب حالة الكود"
                  className="min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-xs font-bold"
                >
                  <option value="all">كل الحالات</option>
                  <option value="active">نشط</option>
                  <option value="unused">غير مستخدم</option>
                  <option value="bound">مربوط بجهاز</option>
                  <option value="expired">منتهي</option>
                  <option value="disabled">موقوف</option>
                </select>
              </div>
            )}

            {codes.length > 0 && (
              <div className="rounded-xl border border-[var(--sat-primary)]/30 bg-[var(--sat-primary-soft)]/35 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[var(--sat-primary)]">
                    تجديد جماعي للمدة ({bulkScope === 'all' ? `كل الأكواد: ${codes.length}` : `النشطة فقط: ${codes.filter((c) => c.active).length}`})
                  </span>
                  <div className="inline-flex rounded-lg border border-[var(--sat-border)] overflow-hidden bg-[var(--sat-surface)]">
                    <button
                      type="button"
                      onClick={() => setBulkScope('all')}
                      className={`px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        bulkScope === 'all' ? 'bg-[var(--sat-primary)] text-white' : 'text-[var(--sat-text-muted)]'
                      }`}
                    >
                      الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkScope('active')}
                      className={`px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                        bulkScope === 'active' ? 'bg-[var(--sat-primary)] text-white' : 'text-[var(--sat-text-muted)]'
                      }`}
                    >
                      النشطة فقط
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { d: 7, label: '+7 أيام' },
                    { d: 30, label: '+شهر (30 يوم)' },
                    { d: 90, label: '+3 شهور' },
                    { d: 180, label: '+6 شهور' },
                    { d: 365, label: '+سنة' },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={bulkUpdating}
                      onClick={() => handleBulkExtendCodes(opt.d, opt.label)}
                      className="min-h-[34px] px-2.5 rounded-lg sat-card border border-[var(--sat-primary)]/40 text-[var(--sat-primary)] text-[11px] font-bold hover:bg-[var(--sat-primary-soft)] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {opt.label}
                    </button>
                  ))}

                  <div className="inline-flex items-center gap-1.5 mr-auto flex-wrap">
                    <input
                      type="number"
                      min={1}
                      max={bulkUnit === 'months' ? 120 : 3650}
                      value={bulkAmount}
                      onChange={(e) => setBulkAmount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-20 min-h-[34px] px-2.5 rounded-lg border border-[var(--sat-border)] sat-card text-xs font-bold tabular-nums"
                    />
                    <select
                      value={bulkUnit}
                      onChange={(e) => setBulkUnit(e.target.value as 'days' | 'months')}
                      className="min-h-[34px] px-2 rounded-lg border border-[var(--sat-border)] sat-card text-xs font-bold"
                    >
                      <option value="days">أيام</option>
                      <option value="months">شهور</option>
                    </select>
                    <button
                      type="button"
                      disabled={bulkUpdating}
                      onClick={() => {
                        const days = bulkUnit === 'months' ? bulkAmount * 30 : bulkAmount;
                        const lbl = bulkUnit === 'months' ? `+${bulkAmount} شهر` : `+${bulkAmount} يوم`;
                        handleBulkExtendCodes(days, lbl);
                      }}
                      className="min-h-[34px] px-3.5 rounded-lg sat-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {bulkUpdating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                      <span>تجديد الكل</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {codes.length > 0 && (
              <div className="rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/70 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-extrabold text-[var(--sat-text-muted)] ml-1">تحديد سريع:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const now = Date.now();
                      const weekMs = 7 * 24 * 60 * 60 * 1000;
                      selectCodesByPredicate((r) => {
                        const isExpired = Boolean(r.expiresAt && new Date(r.expiresAt).getTime() <= now);
                        const stale = !r.lastUsedAt || now - new Date(r.lastUsedAt).getTime() > weekMs;
                        return !r.active || isExpired || stale;
                      }, 'غير نشطة');
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg sat-card border border-[var(--sat-border)] text-[11px] font-bold hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                  >
                    غير النشطة
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      selectCodesByPredicate((r) => Boolean(r.deviceId || r.deviceFingerprint || r.lastUsedAt || r.boundIp), 'مستخدمة')
                    }
                    className="min-h-[30px] px-2.5 rounded-lg sat-card border border-[var(--sat-border)] text-[11px] font-bold hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                  >
                    المستخدمة
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const now = Date.now();
                      selectCodesByPredicate(
                        (r) => Boolean(r.expiresAt && new Date(r.expiresAt).getTime() <= now),
                        'منتهية'
                      );
                    }}
                    className="min-h-[30px] px-2.5 rounded-lg sat-card border border-[var(--sat-border)] text-[11px] font-bold hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                  >
                    المنتهية
                  </button>
                  <button
                    type="button"
                    onClick={() => selectCodesByPredicate((r) => !r.active, 'موقوفة')}
                    className="min-h-[30px] px-2.5 rounded-lg sat-card border border-[var(--sat-border)] text-[11px] font-bold hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                  >
                    الموقوفة
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCodeHashes(new Set(filteredCodes.map((r) => r.codeHash)))}
                    className="min-h-[30px] px-2.5 rounded-lg sat-card border border-[var(--sat-border)] text-[11px] font-bold hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                  >
                    تحديد المعروض
                  </button>
                  {selectedCodeHashes.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedCodeHashes(new Set())}
                      className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold text-[var(--sat-text-muted)] hover:text-[var(--sat-text)] cursor-pointer whitespace-nowrap"
                    >
                      إلغاء التحديد
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={unlinkingAll || boundCodesCount === 0}
                    onClick={() => setConfirmUnlinkAll(true)}
                    className="min-h-[32px] px-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="tabular-nums">فك جميع الأجهزة ({boundCodesCount})</span>
                  </button>
                  {selectedCodeHashes.size > 0 && (
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() => setConfirmBulkDelete(true)}
                      className="min-h-[32px] px-3 rounded-lg sat-btn-danger text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="tabular-nums">حذف المحدد ({selectedCodeHashes.size})</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {loadingCodes ? (
              <div className="py-8 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin sat-text-primary" />
              </div>
            ) : codes.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-sm text-[var(--sat-text-muted)]">
                  لا توجد أكواد محفوظة في صفحة المدير بعد.
                </p>
                {!hasFirebaseOwnerAuth && onConnectOwnerGoogle && (
                  <button
                    type="button"
                    disabled={connectingGoogle}
                    onClick={async () => {
                      setConnectingGoogle(true);
                      try {
                        await onConnectOwnerGoogle();
                      } finally {
                        setConnectingGoogle(false);
                      }
                    }}
                    className="min-h-[42px] px-5 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {connectingGoogle ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span>استيراد الأكواد السابقة مرة واحدة</span>
                  </button>
                )}
              </div>
            ) : filteredCodes.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--sat-text-muted)]">
                  لا توجد أكواد مطابقة للبحث.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCodeSearch('');
                    setCodeStatusFilter('all');
                  }}
                  className="min-h-[36px] px-4 rounded-xl sat-btn-primary text-xs font-bold cursor-pointer"
                >
                  مسح البحث
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredCodes.map((rec) => {
                  const cd = computeCountdown(rec.expiresAt);
                  const act = getActivityInfo(rec, cd.status === 'expired');
                  const isSelected = selectedCodeHashes.has(rec.codeHash);
                  return (
                    <div
                      key={rec.codeHash}
                      className={`p-3 rounded-xl border space-y-2.5 transition ${
                        isSelected
                          ? 'border-red-500/60 bg-red-500/5'
                          : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="min-w-0 flex items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectCode(rec.codeHash)}
                            aria-label={`تحديد الكود ${rec.plainCode || rec.mask}`}
                            className="mt-1 w-4 h-4 rounded accent-[var(--sat-primary)] shrink-0 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                              <span dir="ltr" className="font-mono-data select-all text-[var(--sat-primary)]">
                                {renderHighlightedCode(rec.plainCode || rec.mask, codeSearch)}
                              </span>
                            {rec.plainCode && (
                              <button
                                type="button"
                                title="نسخ الكود"
                                onClick={() => {
                                  navigator.clipboard?.writeText(rec.plainCode!).catch(() => {});
                                  setCopiedId(rec.codeHash);
                                  onToast('تم نسخ الكود بالكامل.', 'success');
                                  window.setTimeout(() => setCopiedId(null), 1500);
                                }}
                                className="p-1 rounded-md hover:bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] cursor-pointer"
                              >
                                {copiedId === rec.codeHash ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                              </button>
                            )}
                            <span className="text-[var(--sat-text-muted)]">·</span>
                            <span className="truncate">{rec.label || 'مستخدم'}</span>
                            <span className="text-[var(--sat-text-muted)] text-xs font-semibold">({rec.receiverType || 'الكل'})</span>
                            <span className={`inline-flex items-center gap-1 text-xs font-bold ${act.cls}`}>
                              <span className={`w-2 h-2 rounded-full ${act.dot}`} />
                              {act.label}
                            </span>
                          </div>
                          <div className="text-xs text-[var(--sat-text-muted)] mt-0.5 flex flex-wrap items-center gap-2 tabular-nums">
                            <span className="font-semibold text-[var(--sat-text)]">{rec.active ? cd.label : 'موقوف'}</span>
                            <span>·</span>
                            <span>
                              {rec.deviceLabel
                                ? `مربوط: ${rec.deviceLabel}`
                                : rec.deviceFingerprint || rec.deviceId
                                ? 'مربوط بهاتف'
                                : 'متاح'}
                            </span>
                            {rec.passkeyCredId && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                                  <Fingerprint className="w-3 h-3" />
                                  بصمة مفعّلة
                                </span>
                              </>
                            )}
                            {rec.expiresAt && (
                              <>
                                <span>·</span>
                                <span>ينتهي: {rec.expiresAt.slice(0, 10)}</span>
                              </>
                            )}
                            {rec.lastUsedAt && (
                              <>
                                <span>·</span>
                                <span>آخر دخول: {new Date(rec.lastUsedAt).toLocaleString('ar-EG')}</span>
                              </>
                            )}
                            {rec.renewCount ? (
                              <>
                                <span>·</span>
                                <span>تجديدات: {rec.renewCount}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(rec.deviceId || rec.deviceFingerprint || rec.boundIp || rec.passkeyCredId) && (
                            <button
                              type="button"
                              onClick={() => handleResetDevice(rec)}
                              title="فك ربط الهاتف والبصمة"
                              className="min-h-[36px] px-2.5 rounded-lg sat-card text-xs font-bold inline-flex items-center gap-1 hover:border-[var(--sat-primary)] cursor-pointer"
                            >
                              <Smartphone className="w-3.5 h-3.5" />
                              <span>فك الربط</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleActive(rec)}
                            className={`min-h-[36px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                              rec.active ? 'bg-amber-600 text-white' : 'bg-emerald-600 text-white'
                            }`}
                          >
                            {rec.active ? 'إيقاف' : 'تفعيل'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCode(rec)}
                            aria-label="حذف الكود"
                            className="min-h-[36px] min-w-[36px] rounded-lg sat-btn-danger flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Inline Duration Extension Row */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--sat-border)]">
                        <span className="text-[11px] font-bold text-[var(--sat-text-muted)] ml-1">تمديد الفترة:</span>
                        {[
                          { d: 7, label: '+7 أيام' },
                          { d: 30, label: '+30 يوم' },
                          { d: 90, label: '+90 يوم' },
                          { d: 365, label: '+سنة' },
                          { d: null, label: 'دائم' },
                        ].map((opt) => (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() => handleExtendCode(rec, opt.d)}
                            className="min-h-[30px] px-2.5 rounded-lg border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)]/50 sat-text-primary text-[11px] font-bold hover:brightness-95 cursor-pointer whitespace-nowrap"
                          >
                            {opt.label}
                          </button>
                        ))}
                        <div className="inline-flex items-center gap-1 mr-auto">
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            placeholder="أيام"
                            value={customDaysByHash[rec.codeHash] || ''}
                            onChange={(e) =>
                              setCustomDaysByHash((prev) => ({ ...prev, [rec.codeHash]: e.target.value }))
                            }
                            className="w-16 min-h-[30px] px-2 rounded-lg border border-[var(--sat-border)] sat-card text-xs tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const n = Number(customDaysByHash[rec.codeHash]);
                              if (!n || n < 1) return;
                              handleExtendCode(rec, Math.floor(n));
                              setCustomDaysByHash((prev) => ({ ...prev, [rec.codeHash]: '' }));
                            }}
                            className="min-h-[30px] px-2.5 rounded-lg sat-btn-primary text-[11px] font-bold cursor-pointer"
                          >
                            إضافة
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* IDENTITY, OPTIONS & OWNER PASSWORD TAB */}
      {subTab === 'identity' && (
        <div className="space-y-4">
          {/* Owner Password Card */}
          <form onSubmit={handlePasswordAction} className="sat-card rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 sat-text-primary" />
                <h3 className="text-sm font-extrabold">باسورد المالك</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="text-xs font-bold text-[var(--sat-text-muted)] inline-flex items-center gap-1 cursor-pointer"
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                <span>{showPw ? 'إخفاء' : 'إظهار'}</span>
              </button>
            </div>

            {pwSource === 'loading' ? (
              <div className="py-3 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin sat-text-primary" />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {pwSource !== 'unset' && (
                  <input
                    type={showPw ? 'text' : 'password'}
                    dir="ltr"
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    placeholder="الباسورد الحالي"
                    autoComplete="current-password"
                    className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-sm"
                  />
                )}
                {(pwSource === 'unset' || canEditPassword) && (
                  <>
                    <input
                      type={showPw ? 'text' : 'password'}
                      dir="ltr"
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      placeholder="الباسورد الجديد"
                      autoComplete="new-password"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-sm"
                    />
                    <input
                      type={showPw ? 'text' : 'password'}
                      dir="ltr"
                      value={confirmPw}
                      onChange={(e) => setConfirmPw(e.target.value)}
                      placeholder="تأكيد الباسورد الجديد"
                      autoComplete="new-password"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-sm"
                    />
                  </>
                )}
                <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
                  {pwMessage ? (
                    <span
                      className={`text-xs font-bold ${
                        pwMessage.type === 'error' ? 'sat-text-danger' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {pwMessage.text}
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={pwSaving}
                    className="min-h-[40px] px-5 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                  >
                    {pwSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {pwSource === 'unset'
                        ? 'حفظ الباسورد'
                        : !canEditPassword
                        ? 'تحقق وفتح التعديل'
                        : 'تغيير الباسورد'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </form>

          {/* Owner Biometric Passkey Card */}
          <div className="sat-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[var(--sat-primary-soft)] sat-text-primary flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold">بصمة المدير</h3>
                <p className="text-xs text-[var(--sat-text-muted)]">
                  {ownerPasskeyMsg ? (
                    <span className={ownerPasskeyMsg.type === 'error' ? 'sat-text-danger font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}>
                      {ownerPasskeyMsg.text}
                    </span>
                  ) : ownerPasskeyRegistered ? (
                    'مفعّلة'
                  ) : (
                    'غير مفعّلة'
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={ownerPasskeyLoading || !canEditPassword}
                onClick={handleRegisterOwnerPasskey}
                className="min-h-[40px] px-4 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {ownerPasskeyLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
                <span>{ownerPasskeyRegistered ? 'تحديث البصمة' : 'تفعيل بصمة المدير'}</span>
              </button>
              {ownerPasskeyRegistered && (
                <button
                  type="button"
                  disabled={ownerPasskeyLoading || !canEditPassword}
                  onClick={handleDeleteOwnerPasskey}
                  className="min-h-[40px] px-3.5 rounded-xl border border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>حذف البصمة</span>
                </button>
              )}
            </div>
          </div>

          {/* Unlink All Devices Card in Options */}
          <div className="sat-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold">الأجهزة المرتبطة بالأكواد</h3>
                <p className="text-xs text-[var(--sat-text-muted)] tabular-nums">
                  {`${boundCodesCount} كود مرتبط بجهاز حالياً`}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={unlinkingAll || boundCodesCount === 0}
              onClick={() => setConfirmUnlinkAll(true)}
              className="min-h-[42px] px-4 rounded-xl border border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5 hover:brightness-95 transition disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {unlinkingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
              <span>فك جميع الأجهزة لربطها مرة أخرى</span>
            </button>
          </div>

          <div className="sat-card rounded-2xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold mb-1">اسم التطبيق</label>
            <input
              type="text"
              maxLength={60}
              value={draft.appName}
              onChange={(e) => setDraft({ ...draft, appName: e.target.value })}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">اسم المطور</label>
            <input
              type="text"
              maxLength={80}
              value={draft.developerName}
              onChange={(e) => setDraft({ ...draft, developerName: e.target.value })}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">اسم قناة المطور (آخر قناة على كل قمر)</label>
            <input
              type="text"
              maxLength={80}
              value={draft.developerChannelName}
              onChange={(e) => setDraft({ ...draft, developerChannelName: e.target.value })}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
          <label className="flex items-center gap-3 p-3 rounded-xl bg-[var(--sat-surface-muted)] cursor-pointer self-end min-h-[42px]">
            <input
              type="checkbox"
              checked={draft.autoAddDevChannel}
              onChange={(e) => setDraft({ ...draft, autoAddDevChannel: e.target.checked })}
              className="w-4 h-4 accent-[var(--sat-primary)]"
            />
            <span className="text-xs font-bold">إضافة قناة المطور تلقائياً كآخر قناة على كل قمر</span>
          </label>
          <div>
            <label className="block text-xs font-bold mb-1">عنوان شاشة الدخول</label>
            <input
              type="text"
              maxLength={100}
              value={draft.loginTitle}
              onChange={(e) => setDraft({ ...draft, loginTitle: e.target.value })}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">عبارة طلب كود الدخول (الخارجية)</label>
            <input
              type="text"
              maxLength={160}
              value={draft.loginRequestText}
              onChange={(e) => setDraft({ ...draft, loginRequestText: e.target.value })}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-bold mb-1">عبارة التواصل أسفل الصفحات</label>
            <input
              type="text"
              maxLength={160}
              value={draft.contactFooterText}
              onChange={(e) => setDraft({ ...draft, contactFooterText: e.target.value })}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
          <div className="md:col-span-2 space-y-2 pt-2 border-t border-[var(--sat-border)]">
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showAnnouncement}
                onChange={(e) => setDraft({ ...draft, showAnnouncement: e.target.checked })}
                className="w-4 h-4 accent-[var(--sat-primary)]"
              />
              <span>إظهار شريط إعلان أعلى التطبيق</span>
            </label>
            <textarea
              rows={2}
              maxLength={400}
              value={draft.announcement}
              onChange={(e) => setDraft({ ...draft, announcement: e.target.value })}
              placeholder="اكتب نص الإعلان أو التنبيه للمستخدمين..."
              className="w-full px-3 py-2 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
          <div className="md:col-span-2 space-y-2 pt-2 border-t border-[var(--sat-border)]">
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer text-red-600">
              <input
                type="checkbox"
                checked={draft.maintenanceMode}
                onChange={(e) => setDraft({ ...draft, maintenanceMode: e.target.checked })}
                className="w-4 h-4 accent-red-600"
              />
              <span>تفعيل وضع الصيانة (يغلق التطبيق مؤقتاً أمام المستخدمين فقط)</span>
            </label>
            <textarea
              rows={2}
              maxLength={400}
              value={draft.maintenanceMessage}
              onChange={(e) => setDraft({ ...draft, maintenanceMessage: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>
        </div>
        </div>
      )}

      {/* THEME COLORS TAB */}
      {subTab === 'theme' && (
        <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold mb-2">قوالب ألوان سريعة</h3>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {THEME_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => setDraft({ ...draft, ...p })}
                  className="p-3 rounded-xl border border-[var(--sat-border)] hover:border-[var(--sat-primary)] text-right space-y-2"
                >
                  <div className="flex gap-1.5">
                    <span className="w-5 h-5 rounded-full" style={{ backgroundColor: p.lightPrimary }} />
                    <span className="w-5 h-5 rounded-full" style={{ backgroundColor: p.lightAccent }} />
                    <span className="w-5 h-5 rounded-full" style={{ backgroundColor: p.lightDanger }} />
                  </div>
                  <p className="text-xs font-bold">{p.name}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-[var(--sat-border)]">
            <div className="space-y-3">
              <h4 className="text-sm font-bold">الوضع النهاري الساطع</h4>
              {(
                [
                  ['lightPrimary', 'اللون الأساسي'],
                  ['lightAccent', 'اللون الذهبي / الثانوي'],
                  ['lightDanger', 'لون الحذف / التنبيه'],
                  ['lightCanvas', 'لون الخلفية'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 text-sm">
                  <span>{label}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-data text-xs text-[var(--sat-text-muted)]">{draft[key]}</span>
                    <input
                      type="color"
                      value={draft[key]}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                      className="w-10 h-8 rounded cursor-pointer border-0"
                    />
                  </div>
                </label>
              ))}
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-bold">الوضع الليلي</h4>
              {(
                [
                  ['darkPrimary', 'اللون الأساسي'],
                  ['darkAccent', 'اللون الذهبي / الثانوي'],
                  ['darkDanger', 'لون الحذف / التنبيه'],
                  ['darkCanvas', 'لون الخلفية'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between gap-3 text-sm">
                  <span>{label}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-data text-xs text-[var(--sat-text-muted)]">{draft[key]}</span>
                    <input
                      type="color"
                      value={draft[key]}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                      className="w-10 h-8 rounded cursor-pointer border-0"
                    />
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* LAYOUT & SECTIONS TAB */}
      {subTab === 'layout' && (
        <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold mb-1">المظهر الافتراضي</label>
              <select
                value={draft.defaultTheme}
                onChange={(e) => setDraft({ ...draft, defaultTheme: e.target.value as 'light' | 'dark' })}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                <option value="light">نهاري ساطع</option>
                <option value="dark">ليلي مريح</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">طريقة عرض القنوات</label>
              <select
                value={draft.defaultViewMode}
                onChange={(e) => setDraft({ ...draft, defaultViewMode: e.target.value as 'cards' | 'table' })}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                <option value="cards">بطاقات</option>
                <option value="table">جدول مضغوط</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">كثافة البطاقات</label>
              <select
                value={draft.cardsDensity}
                onChange={(e) => setDraft({ ...draft, cardsDensity: e.target.value as 'comfortable' | 'compact' })}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                <option value="comfortable">مريحة</option>
                <option value="compact">مضغوطة (سريعة)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-3 border-t border-[var(--sat-border)]">
            {(
              [
                ['showSatellitesTab', 'إظهار تبويب الأقمار'],
                ['showImportTab', 'إظهار تبويب الاستيراد'],
                ['showFirmwareTab', 'إظهار تبويب السوفتات'],
                ['showBissTab', 'إظهار تبويب شفرات BISS'],
                ['showAiChatBubble', 'إظهار الدائرة المنبثقة للشات (AI)'],
                ['enableArabize', 'تفعيل ميزة التعريب'],
                ['enableExportAll', 'تفعيل زر حفظ بكل الصيغ'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--sat-surface-muted)] cursor-pointer text-xs font-bold">
                <input
                  type="checkbox"
                  checked={Boolean(draft[key])}
                  onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
                  className="w-4 h-4 accent-[var(--sat-primary)]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          {/* Mobile & Sidebar Navigation Ordering */}
          <div className="pt-3 border-t border-[var(--sat-border)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold">ترتيب شريط الموبايل السفلي</h4>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    mobileNavOrder: [...(DEFAULT_APP_CONFIG.mobileNavOrder || ['satellites', 'editor', 'ai', 'devices'])],
                    navOrder: [...(DEFAULT_APP_CONFIG.navOrder || [])],
                  })
                }
                className="min-h-[34px] px-3 rounded-xl border border-[var(--sat-border)] text-xs font-bold inline-flex items-center gap-1 hover:bg-[var(--sat-surface-muted)] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>الترتيب الافتراضي</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(draft.mobileNavOrder && draft.mobileNavOrder.length === 4
                ? draft.mobileNavOrder
                : (['satellites', 'editor', 'ai', 'devices'] as AppTab[])
              ).map((tabId, idx, arr) => {
                const moveMobile = (dir: -1 | 1) => {
                  const next = [...arr];
                  const target = idx + dir;
                  if (target < 0 || target >= next.length) return;
                  [next[idx], next[target]] = [next[target], next[idx]];
                  setDraft({ ...draft, mobileNavOrder: next });
                };
                const label = draft.navLabels[tabId as keyof typeof draft.navLabels] || DEFAULT_APP_CONFIG.navLabels[tabId as keyof typeof DEFAULT_APP_CONFIG.navLabels] || tabId;
                return (
                  <div
                    key={`mob-${tabId}-${idx}`}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                      idx === 2 ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/50' : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-[var(--sat-text-muted)]">
                        {idx === 2 ? '٣ (المنتصف)' : idx + 1}
                      </div>
                      <div className="text-xs font-extrabold truncate">{label}</div>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveMobile(-1)}
                        className="w-7 h-7 rounded-lg sat-card flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        aria-label="تقديم"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === arr.length - 1}
                        onClick={() => moveMobile(1)}
                        className="w-7 h-7 rounded-lg sat-card flex items-center justify-center disabled:opacity-30 cursor-pointer"
                        aria-label="تأخير"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2">
              <h4 className="text-sm font-bold">ترتيب أقسام القائمة الجانبية والمزيد</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(draft.navOrder && draft.navOrder.length > 0
                  ? draft.navOrder
                  : (DEFAULT_APP_CONFIG.navOrder || [])
                ).map((tabId, idx, arr) => {
                  const moveNav = (dir: -1 | 1) => {
                    const next = [...arr];
                    const target = idx + dir;
                    if (target < 0 || target >= next.length) return;
                    [next[idx], next[target]] = [next[target], next[idx]];
                    setDraft({ ...draft, navOrder: next });
                  };
                  const label = draft.navLabels[tabId as keyof typeof draft.navLabels] || DEFAULT_APP_CONFIG.navLabels[tabId as keyof typeof DEFAULT_APP_CONFIG.navLabels] || tabId;
                  return (
                    <div
                      key={`nav-${tabId}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-data text-[11px] font-bold text-[var(--sat-text-muted)] w-5">{idx + 1}</span>
                        <span className="text-xs font-bold truncate">{label}</span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveNav(-1)}
                          className="w-7 h-7 rounded-lg sat-card flex items-center justify-center disabled:opacity-30 cursor-pointer"
                          aria-label="أعلى"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === arr.length - 1}
                          onClick={() => moveNav(1)}
                          className="w-7 h-7 rounded-lg sat-card flex items-center justify-center disabled:opacity-30 cursor-pointer"
                          aria-label="أسفل"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--sat-border)]">
            <h4 className="text-sm font-bold mb-3">تعديل أسماء القوائم</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {(
                [
                  ['editor', 'محرر القنوات'],
                  ['satellites', 'الأقمار والترددات'],
                  ['devices', 'الأجهزة والرسيفرات'],
                  ['firmware', 'السوفتات والملفات'],
                  ['arabize', 'التعريب الاختياري'],
                  ['sorting', 'الترتيب الموحد'],
                  ['merge', 'دمج الملفات'],
                  ['converter', 'تحويل الصيغ'],
                  ['transfer', 'نقل قمر'],
                  ['duplicates', 'كشف المكرر'],
                  ['codes', 'الأكواد والتشفير'],
                  ['ai', 'EditSat AI'],
                  ['history', 'سجل التعديلات'],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="block text-xs text-[var(--sat-text-muted)] mb-1">{label}</label>
                  <input
                    type="text"
                    maxLength={28}
                    value={draft.navLabels[key] ?? DEFAULT_APP_CONFIG.navLabels[key]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        navLabels: { ...draft.navLabels, [key]: e.target.value },
                      })
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CONTACT & CUSTOM LINKS TAB */}
      {subTab === 'links' && (
        <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold mb-1">واتساب (رقم هاتف أو رابط wa.me)</label>
              <input
                type="text"
                dir="ltr"
                value={draft.whatsappLink}
                onChange={(e) => setDraft({ ...draft, whatsappLink: e.target.value })}
                placeholder="01012345678 أو https://wa.me/2010..."
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              />
              {draft.whatsappLink && (
                <p className={`text-xs mt-1 ${waPreview ? 'text-emerald-600' : 'text-red-500'}`}>
                  {waPreview ? `الرابط الجاهز: ${waPreview}` : 'صيغة غير واضحة — أدخل رقماً أو رابطاً صحيحاً'}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">تليجرام (يوزر @ أو رابط t.me)</label>
              <input
                type="text"
                dir="ltr"
                value={draft.telegramLink}
                onChange={(e) => setDraft({ ...draft, telegramLink: e.target.value })}
                placeholder="@username أو t.me/channel"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              />
              {draft.telegramLink && (
                <p className={`text-xs mt-1 ${tgPreview ? 'text-emerald-600' : 'text-red-500'}`}>
                  {tgPreview ? `الرابط الجاهز: ${tgPreview}` : 'صيغة غير واضحة — أدخل يوزر أو رابط تليجرام'}
                </p>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--sat-border)] space-y-3">
            <h4 className="text-sm font-bold">روابط مخصصة إضافية</h4>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newLinkTitle}
                onChange={(e) => setNewLinkTitle(e.target.value)}
                placeholder="عنوان الرابط"
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              />
              <input
                type="text"
                dir="ltr"
                value={newLinkUrl}
                onChange={(e) => setNewLinkUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              />
              <button
                type="button"
                onClick={() => {
                  const safe = normalizeSafeUrl(newLinkUrl);
                  if (!newLinkTitle.trim() || !safe) {
                    onToast('أدخل عنواناً ورابطاً يبدأ بـ https:// أو http://', 'error');
                    return;
                  }
                  setDraft({
                    ...draft,
                    customLinks: [
                      ...draft.customLinks,
                      { id: makeId('lnk'), title: newLinkTitle.trim(), url: safe },
                    ].slice(0, 12),
                  });
                  setNewLinkTitle('');
                  setNewLinkUrl('');
                }}
                className="min-h-[40px] px-4 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة</span>
              </button>
            </div>
            {draft.customLinks.length > 0 && (
              <div className="space-y-2">
                {draft.customLinks.map((lnk) => (
                  <div key={lnk.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--sat-surface-muted)]">
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">{lnk.title}</p>
                      <p dir="ltr" className="text-xs text-[var(--sat-text-muted)] truncate text-right">{lnk.url}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          customLinks: draft.customLinks.filter((x) => x.id !== lnk.id),
                        })
                      }
                      className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                      aria-label="حذف الرابط"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {confirmBulkDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm sat-card rounded-3xl p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold">تأكيد الحذف الجماعي</h3>
            <p className="text-sm text-[var(--sat-text-muted)] leading-relaxed">
              هل تريد حذف <strong className="text-[var(--sat-text)] tabular-nums">{selectedCodeHashes.size}</strong> كود نهائياً؟ لا يمكن التراجع عن هذا الإجراء.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmBulkDelete(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[var(--sat-border)] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={handleBulkDeleteSelected}
                className="min-h-[40px] px-5 rounded-xl sat-btn-danger text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {bulkDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                <span>تأكيد الحذف</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmUnlinkAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm sat-card rounded-3xl p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold">تأكيد فك ارتباط جميع الأجهزة</h3>
            <p className="text-sm text-[var(--sat-text-muted)] leading-relaxed">
              هل تريد فك ارتباط <strong className="text-[var(--sat-text)] tabular-nums">{boundCodesCount}</strong> جهاز وبصمة ليتم ربطها مرة أخرى؟
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={unlinkingAll}
                onClick={() => setConfirmUnlinkAll(false)}
                className="min-h-[40px] px-4 rounded-xl border border-[var(--sat-border)] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={unlinkingAll}
                onClick={handleUnlinkAllDevices}
                className="min-h-[40px] px-5 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {unlinkingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                <span>تأكيد فك الكل</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
