import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Check,
  Clock,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  RECEIVER_CODE_GROUPS,
  type AccessCodeRecord,
  type AuthSession,
  type BissKeyItem,
  type EncryptionGuideEntry,
  type ReceiverCodeGroup,
} from '../types';
import { auth, db, isOwnerEmail } from '../lib/firebase';
import { BUILTIN_ENCRYPTION_GUIDES } from '../lib/encyclopediaData';
import { computeCountdown } from '../lib/channelOps';
import { matchesCodeSearch } from '../lib/deviceAuth';
import {
  deleteRemoteEncryptionGuide,
  loadRemoteEncryptionGuides,
  saveRemoteEncryptionGuide,
} from '../lib/encyclopediaSync';
import { BissView } from './BissView';

interface CodesEncryptionViewProps {
  session: AuthSession;
  isOwner: boolean;
  canConnectOwnerGoogle?: boolean;
  onConnectOwnerGoogle?: () => Promise<void>;
  pinnedBiss: BissKeyItem[];
  onPinBiss: (item: BissKeyItem) => Promise<void>;
  onUnpinBiss: (item: BissKeyItem) => Promise<void>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const CodesEncryptionView: React.FC<CodesEncryptionViewProps> = ({
  session,
  isOwner,
  canConnectOwnerGoogle = false,
  onConnectOwnerGoogle,
  pinnedBiss,
  onPinBiss,
  onUnpinBiss,
  notify,
}) => {
  const [subTab, setSubTab] = useState<'codes' | 'encryption' | 'biss'>('codes');
  const [tick, setTick] = useState(0);

  // Access Codes state
  const [codes, setCodes] = useState<AccessCodeRecord[]>([]);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);
  const [loadingCodes, setLoadingCodes] = useState(false);
  const [codeSearch, setCodeSearch] = useState('');
  const [codeStatusFilter, setCodeStatusFilter] = useState<'all' | 'active' | 'expiring_soon' | 'expired' | 'bound' | 'unused'>('all');
  const [receiverGroup, setReceiverGroup] = useState<ReceiverCodeGroup>('الكل');
  const [customDaysByHash, setCustomDaysByHash] = useState<Record<string, string>>({});

  // Encryption Guides state
  const [guides, setGuides] = useState<EncryptionGuideEntry[]>(BUILTIN_ENCRYPTION_GUIDES);
  const [guideSearch, setGuideSearch] = useState('');
  const [showAddGuide, setShowAddGuide] = useState(false);
  const [guideDraft, setGuideDraft] = useState({
    title: '',
    system: 'BISS',
    receiverBrand: '',
    remoteCombo: '',
    steps: '',
    notes: '',
  });

  // Live countdown ticker (every 30s)
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(id);
  }, []);

  const loadCodes = async () => {
    setLoadingCodes(true);
    try {
      const currentUser = auth.currentUser;
      const canListAll =
        isOwner &&
        Boolean(currentUser && currentUser.emailVerified && isOwnerEmail(currentUser.email));
      if (canListAll) {
        const snap = await getDocs(query(collection(db, 'accessCodes'), limit(500)));
        const list: AccessCodeRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            codeHash: d.id,
            plainCode: String(data.plainCode || ''),
            mask: String(data.mask || ''),
            label: String(data.label || ''),
            active: Boolean(data.active),
            expiresAt: data.expiresAt?.toDate ? data.expiresAt.toDate().toISOString() : null,
            deviceId: String(data.deviceId || ''),
            deviceFingerprint: String(data.deviceFingerprint || ''),
            deviceLabel: String(data.deviceLabel || ''),
            passkeyCredId: String(data.passkeyCredId || ''),
            passkeyLabel: String(data.passkeyLabel || ''),
            boundIp: String(data.boundIp || ''),
            lastIp: String(data.lastIp || ''),
            receiverType: String(data.receiverType || 'الكل'),
            durationDays: typeof data.durationDays === 'number' ? data.durationDays : null,
            renewCount: typeof data.renewCount === 'number' ? data.renewCount : 0,
            lastRenewedAt: data.lastRenewedAt?.toDate ? data.lastRenewedAt.toDate().toISOString() : null,
            lastUsedAt: data.lastUsedAt?.toDate ? data.lastUsedAt.toDate().toISOString() : null,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : '',
            updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
            createdBy: String(data.createdBy || ''),
          };
        });
        setCodes(list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
      } else if (session.codeHash) {
        const snap = await getDoc(doc(db, 'accessCodes', session.codeHash));
        if (snap.exists()) {
          const data = snap.data();
          setCodes([
            {
              codeHash: snap.id,
              mask: String(data.mask || ''),
              label: String(data.label || session.label),
              active: Boolean(data.active),
              expiresAt: data.expiresAt?.toDate ? data.expiresAt.toDate().toISOString() : null,
              deviceId: String(data.deviceId || ''),
              deviceFingerprint: String(data.deviceFingerprint || ''),
              deviceLabel: String(data.deviceLabel || ''),
              passkeyCredId: String(data.passkeyCredId || ''),
              passkeyLabel: String(data.passkeyLabel || ''),
              receiverType: String(data.receiverType || 'الكل'),
              durationDays: typeof data.durationDays === 'number' ? data.durationDays : null,
              renewCount: typeof data.renewCount === 'number' ? data.renewCount : 0,
              lastRenewedAt: data.lastRenewedAt?.toDate ? data.lastRenewedAt.toDate().toISOString() : null,
              lastUsedAt: data.lastUsedAt?.toDate ? data.lastUsedAt.toDate().toISOString() : null,
              createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : '',
              updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : null,
              createdBy: String(data.createdBy || ''),
            },
          ]);
        }
      }
    } catch {
      notify('تعذر تحميل بيانات الأكواد حالياً.', 'error');
    } finally {
      setLoadingCodes(false);
    }
  };

  useEffect(() => {
    loadCodes();
    loadRemoteEncryptionGuides()
      .then((remote) => {
        if (remote.length === 0) return;
        setGuides((prev) => {
          const seen = new Set(prev.map((g) => g.id));
          return [...remote.filter((r) => !seen.has(r.id)), ...prev];
        });
      })
      .catch(() => {});
  }, [isOwner, session.codeHash]);

  const handleRenewCode = async (rec: AccessCodeRecord, daysToAdd: number | null) => {
    if (!isOwner) return;
    try {
      let nextExpiry: Timestamp | null = null;
      if (daysToAdd !== null) {
        const baseMs =
          rec.expiresAt && new Date(rec.expiresAt).getTime() > Date.now()
            ? new Date(rec.expiresAt).getTime()
            : Date.now();
        nextExpiry = Timestamp.fromDate(new Date(baseMs + daysToAdd * 86400_000));
      }
      await updateDoc(doc(db, 'accessCodes', rec.codeHash), {
        expiresAt: nextExpiry,
        active: true,
        durationDays: daysToAdd,
        renewCount: (rec.renewCount || 0) + 1,
        lastRenewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await loadCodes();
      notify(daysToAdd === null ? 'تم تجديد الكود إلى دائم.' : `تم تجديد صلاحية الكود +${daysToAdd} يوم.`, 'success');
    } catch {
      notify('تعذر تجديد الكود.', 'error');
    }
  };

  const handleChangeReceiverType = async (rec: AccessCodeRecord, nextType: string) => {
    if (!isOwner) return;
    try {
      await updateDoc(doc(db, 'accessCodes', rec.codeHash), {
        receiverType: nextType,
        updatedAt: serverTimestamp(),
      });
      setCodes((prev) => prev.map((c) => (c.codeHash === rec.codeHash ? { ...c, receiverType: nextType } : c)));
      notify('تم تحديث تصنيف الريسيفر للكود.', 'success');
    } catch {
      notify('تعذر تحديث التصنيف.', 'error');
    }
  };

  const filteredCodes = useMemo(() => {
    void tick;
    return codes.filter((rec) => {
      const cd = computeCountdown(rec.expiresAt);
      if (receiverGroup !== 'الكل' && (rec.receiverType || 'الكل') !== receiverGroup) return false;
      if (codeStatusFilter === 'active' && (!rec.active || cd.status === 'expired')) return false;
      if (codeStatusFilter === 'expiring_soon' && cd.status !== 'expiring_soon') return false;
      if (codeStatusFilter === 'expired' && cd.status !== 'expired') return false;
      if (codeStatusFilter === 'bound' && !rec.deviceId && !rec.deviceFingerprint) return false;
      if (codeStatusFilter === 'unused' && (rec.deviceId || rec.deviceFingerprint)) return false;
      return matchesCodeSearch(rec, codeSearch);
    });
  }, [codes, receiverGroup, codeStatusFilter, codeSearch, tick]);

  const filteredGuides = useMemo(() => {
    if (!guideSearch.trim()) return guides;
    const q = guideSearch.trim().toLowerCase();
    return guides.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.system.toLowerCase().includes(q) ||
        g.receiverBrand.toLowerCase().includes(q) ||
        g.remoteCombo.toLowerCase().includes(q) ||
        g.steps.toLowerCase().includes(q)
    );
  }, [guides, guideSearch]);

  const handleSaveGuide = async () => {
    if (!isOwner || !session.ownerUid || !guideDraft.title.trim()) return;
    const entry: EncryptionGuideEntry = {
      id: `enc_${Date.now().toString(36)}`,
      title: guideDraft.title.trim(),
      system: guideDraft.system.trim(),
      receiverBrand: guideDraft.receiverBrand.trim(),
      remoteCombo: guideDraft.remoteCombo.trim(),
      steps: guideDraft.steps.trim(),
      notes: guideDraft.notes.trim() || undefined,
      updatedDate: new Date().toISOString().slice(0, 10),
      isGlobal: true,
    };
    try {
      await saveRemoteEncryptionGuide(entry, session.ownerUid);
      setGuides((prev) => [entry, ...prev]);
      setShowAddGuide(false);
      setGuideDraft({ title: '', system: 'BISS', receiverBrand: '', remoteCombo: '', steps: '', notes: '' });
      notify('تم حفظ طريقة التشفير/الوصول بنجاح.', 'success');
    } catch {
      notify('تعذر حفظ الدليل.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-[var(--sat-primary)]" />
          الأكواد والتشفير والقوائم السرية
        </h2>

      </div>

      {/* Subtabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {[
          { id: 'codes' as const, label: isOwner ? `إدارة الأكواد والتجديد (${codes.length})` : 'مدة الكود الخاص بي' },
          { id: 'encryption' as const, label: 'طرق التشفير والقوائم السرية' },
          { id: 'biss' as const, label: 'شفرات BISS و SoftCam.Key' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-4 py-2.5 min-h-[44px] rounded-xl border text-sm font-semibold cursor-pointer whitespace-nowrap ${
              subTab === t.id
                ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'biss' && (
        <BissView
          pinnedItems={pinnedBiss}
          isOwner={isOwner}
          onPinItem={onPinBiss}
          onUnpinItem={onUnpinBiss}
          onToast={notify}
        />
      )}

      {subTab === 'codes' && (
        <div className="space-y-4">
          {isOwner && (
            <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
              <div className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-[var(--sat-ink-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={codeSearch}
                    onChange={(e) => setCodeSearch(e.target.value)}
                    placeholder="ابحث بأي رقم أو حرف من الكود أو الاسم أو نوع الريسيفر..."
                    className="w-full pr-10 pl-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm"
                  />
                </div>
                <select
                  value={codeStatusFilter}
                  onChange={(e) => setCodeStatusFilter(e.target.value as typeof codeStatusFilter)}
                  className="px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm"
                >
                  <option value="all">كل الحالات</option>
                  <option value="active">نشط</option>
                  <option value="expiring_soon">قارب على الانتهاء (≤ 3 أيام)</option>
                  <option value="expired">منتهي</option>
                  <option value="bound">مربوط بجهاز</option>
                  <option value="unused">غير مستخدم</option>
                </select>
                <button
                  type="button"
                  onClick={loadCodes}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  تحديث
                </button>
              </div>

              {/* Separate receiver type lists */}
              <div className="flex flex-wrap gap-2 pt-1">
                {RECEIVER_CODE_GROUPS.map((grp) => (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => setReceiverGroup(grp)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                      receiverGroup === grp
                        ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                        : 'border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-[var(--sat-ink-muted)]'
                    }`}
                  >
                    {grp}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isOwner && canConnectOwnerGoogle && onConnectOwnerGoogle ? (
            <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-6 text-center space-y-3">
              <button
                type="button"
                onClick={onConnectOwnerGoogle}
                className="min-h-[44px] px-5 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
              >
                <Shield className="w-4 h-4" />
                <span>ربط حساب Google لعرض الأكواد</span>
              </button>
            </div>
          ) : loadingCodes ? (
            <div className="p-8 text-center text-sm text-[var(--sat-ink-muted)]">جاري تحميل بيانات الأكواد...</div>
          ) : filteredCodes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--sat-line)] bg-[var(--sat-surface)] p-8 text-center text-sm text-[var(--sat-ink-muted)]">
              {isOwner ? 'لا توجد أكواد مطابقة للفلتر الحالي.' : 'لا توجد بيانات كود.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCodes.map((rec) => {
                const cd = computeCountdown(rec.expiresAt);
                const statusClass =
                  !rec.active || cd.status === 'expired'
                    ? 'text-[var(--sat-danger)]'
                    : cd.status === 'expiring_soon'
                    ? 'text-[var(--sat-accent)]'
                    : 'text-emerald-700 dark:text-emerald-400';

                const minsSinceUse = rec.lastUsedAt
                  ? (Date.now() - new Date(rec.lastUsedAt).getTime()) / 60000
                  : Infinity;
                const activityLabel = !rec.active
                  ? 'موقوف'
                  : cd.status === 'expired'
                  ? 'منتهي'
                  : !rec.deviceId && !rec.deviceFingerprint && !rec.lastUsedAt
                  ? 'غير مستخدم بعد'
                  : minsSinceUse <= 20
                  ? 'المستخدم نشط الآن'
                  : minsSinceUse <= 1440
                  ? 'نشط اليوم'
                  : rec.lastUsedAt
                  ? `غير نشط منذ ${Math.floor(minsSinceUse / 1440)} يوم`
                  : rec.deviceLabel
                  ? `مربوط: ${rec.deviceLabel}`
                  : 'مربوط بهاتف';
                const activityDot =
                  !rec.active || cd.status === 'expired'
                    ? 'bg-red-500'
                    : minsSinceUse <= 1440
                    ? 'bg-emerald-500'
                    : rec.deviceId || rec.deviceFingerprint
                    ? 'bg-amber-500'
                    : 'bg-slate-400';

                return (
                  <div key={rec.codeHash} className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-base font-bold text-[var(--sat-ink)] flex flex-wrap items-center gap-2">
                          <span>{rec.label || 'كود مستخدم'}</span>
                          <span dir="ltr" className="font-mono-data text-xs select-all text-[var(--sat-primary)]">
                            {isOwner && rec.plainCode ? rec.plainCode : rec.mask}
                          </span>
                          {isOwner && rec.plainCode && (
                            <button
                              type="button"
                              aria-label="نسخ الكود"
                              onClick={() => {
                                navigator.clipboard?.writeText(rec.plainCode!).catch(() => {});
                                setCopiedHash(rec.codeHash);
                                notify('تم نسخ الكود بالكامل.', 'success');
                                window.setTimeout(() => setCopiedHash(null), 1500);
                              }}
                              className="p-1 rounded-md hover:bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] cursor-pointer"
                            >
                              {copiedHash === rec.codeHash ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          )}
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--sat-ink)]">
                            <span className={`w-2 h-2 rounded-full ${activityDot}`} />
                            {activityLabel}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--sat-ink-muted)] mt-1 tabular-nums">
                          النوع: {rec.receiverType || 'الكل'} · الإنشاء: {rec.createdAt ? new Date(rec.createdAt).toLocaleDateString('ar-EG') : '—'}
                          {' · '}الانتهاء: {rec.expiresAt ? new Date(rec.expiresAt).toLocaleDateString('ar-EG') : 'دائم'}
                          {rec.lastUsedAt ? ` · آخر دخول: ${new Date(rec.lastUsedAt).toLocaleString('ar-EG')}` : ''}
                          {rec.renewCount ? ` · عدد التجديدات: ${rec.renewCount}` : ''}
                        </div>
                      </div>
                      <div className={`inline-flex items-center gap-1.5 text-sm font-bold tabular-nums ${statusClass}`}>
                        <Clock className="w-4 h-4" />
                        <span>{rec.active ? cd.label : 'موقوف'}</span>
                      </div>
                    </div>

                    {isOwner && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--sat-line)]">
                        <select
                          value={rec.receiverType || 'الكل'}
                          onChange={(e) => handleChangeReceiverType(rec, e.target.value)}
                          className="px-2.5 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-xs font-semibold"
                        >
                          {RECEIVER_CODE_GROUPS.map((g) => (
                            <option key={g} value={g}>{g}</option>
                          ))}
                        </select>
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
                            onClick={() => handleRenewCode(rec, opt.d)}
                            className="px-3 py-2 rounded-xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)]/50 text-[var(--sat-primary)] text-xs font-bold cursor-pointer whitespace-nowrap"
                          >
                            {opt.label}
                          </button>
                        ))}
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            placeholder="أيام"
                            value={customDaysByHash[rec.codeHash] || ''}
                            onChange={(e) =>
                              setCustomDaysByHash((prev) => ({ ...prev, [rec.codeHash]: e.target.value }))
                            }
                            className="w-20 px-2.5 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-xs tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const n = Number(customDaysByHash[rec.codeHash]);
                              if (!n || n < 1) return;
                              handleRenewCode(rec, Math.floor(n));
                              setCustomDaysByHash((prev) => ({ ...prev, [rec.codeHash]: '' }));
                            }}
                            className="px-3 py-2 rounded-xl bg-[var(--sat-primary)] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                          >
                            تجديد
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'encryption' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--sat-ink-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={guideSearch}
                onChange={(e) => setGuideSearch(e.target.value)}
                placeholder="ابحث بنوع الجهاز أو النظام (Sunplus, GX, F1+000, BISS, PowerVU, OSCam)..."
                className="w-full pr-10 pl-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm"
              />
            </div>
            {isOwner && (
              <button
                type="button"
                onClick={() => setShowAddGuide((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                إضافة دليل تشفير
              </button>
            )}
          </div>

          {isOwner && showAddGuide && (
            <div className="rounded-2xl border border-[var(--sat-primary)]/40 bg-[var(--sat-surface)] p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input value={guideDraft.title} onChange={(e) => setGuideDraft({ ...guideDraft, title: e.target.value })} placeholder="العنوان" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
                <input value={guideDraft.system} onChange={(e) => setGuideDraft({ ...guideDraft, system: e.target.value })} placeholder="النظام (BISS / Tandberg / Forever...)" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
                <input value={guideDraft.receiverBrand} onChange={(e) => setGuideDraft({ ...guideDraft, receiverBrand: e.target.value })} placeholder="الماركات / المعالجات" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
                <input value={guideDraft.remoteCombo} onChange={(e) => setGuideDraft({ ...guideDraft, remoteCombo: e.target.value })} placeholder="أزرار الريموت (مثال: F1 + 333)" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
              </div>
              <textarea value={guideDraft.steps} onChange={(e) => setGuideDraft({ ...guideDraft, steps: e.target.value })} placeholder="خطوات التفعيل والدخول" rows={2} className="w-full px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddGuide(false)} className="px-4 py-2 rounded-xl border border-[var(--sat-line)] text-sm cursor-pointer">إلغاء</button>
                <button type="button" onClick={handleSaveGuide} className="px-5 py-2 rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer">حفظ الدليل</button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredGuides.map((g) => (
              <div key={g.id} className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[var(--sat-ink)] flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[var(--sat-primary)] shrink-0" />
                      {g.title}
                    </h3>
                    <div className="text-xs text-[var(--sat-ink-muted)] mt-0.5">
                      {g.system} · {g.receiverBrand}
                    </div>
                  </div>
                  {isOwner && g.isGlobal && (
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteRemoteEncryptionGuide(g.id).catch(() => {});
                        setGuides((prev) => prev.filter((x) => x.id !== g.id));
                      }}
                      className="p-2 rounded-lg text-[var(--sat-danger)] hover:bg-[var(--sat-danger)]/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div dir="ltr" className="rounded-xl bg-[var(--sat-surface-2)] px-3 py-2 font-mono-data text-xs font-semibold text-[var(--sat-primary)] text-center">
                  {g.remoteCombo}
                </div>
                <p className="text-xs text-[var(--sat-ink)] leading-relaxed">{g.steps}</p>
                {g.notes && <p className="text-xs text-[var(--sat-ink-muted)] leading-relaxed border-t border-[var(--sat-line)] pt-2">{g.notes}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
