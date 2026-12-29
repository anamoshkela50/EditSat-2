import React, { useEffect, useMemo, useState } from 'react';
import {
  Cpu,
  HardDrive,
  Loader2,
  MonitorSmartphone,
  Plus,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Tv,
  Wifi,
} from 'lucide-react';
import type { DeviceCategory, DeviceEncyclopediaEntry } from '../types';
import { BUILTIN_DEVICES_DB, DEVICE_CATEGORIES } from '../lib/encyclopediaData';
import { generateModelVariants, normalizeModelName } from '../lib/channelOps';
import { deleteRemoteDevice, loadRemoteDevices, saveRemoteDevice } from '../lib/encyclopediaSync';

interface DevicesDbViewProps {
  isOwner: boolean;
  ownerUid?: string;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const CATEGORY_ICON: Record<DeviceCategory, React.FC<{ className?: string }>> = {
  'رسيفر ساتلايت': Radio,
  'سيت توب بوكس': MonitorSmartphone,
  'سمارت تي في': Tv,
  'سات فيندر': Wifi,
  'ملفات دامب وفلاش': HardDrive,
};

export const DevicesDbView: React.FC<DevicesDbViewProps> = ({ isOwner, ownerUid, notify }) => {
  const [devices, setDevices] = useState<DeviceEncyclopediaEntry[]>(BUILTIN_DEVICES_DB);
  const [category, setCategory] = useState<DeviceCategory | 'الكل'>('الكل');
  const [eraFilter, setEraFilter] = useState<'الكل' | 'SD' | 'HD' | '4K' | 'Smart'>('الكل');
  const [query, setQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDevice, setAiDevice] = useState<DeviceEncyclopediaEntry | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState({
    brand: '',
    model: '',
    category: 'رسيفر ساتلايت' as DeviceCategory,
    era: 'HD' as 'SD' | 'HD' | '4K' | 'Smart',
    chipset: '',
    system: '',
    supportedFormats: '.bin, .xml',
    latestFirmware: '',
    releaseDate: '',
    secretMenuCode: '',
    updateInstructions: '',
    notes: '',
  });

  useEffect(() => {
    let active = true;
    loadRemoteDevices()
      .then((remote) => {
        if (!active || remote.length === 0) return;
        setDevices((prev) => {
          const seen = new Set(prev.map((d) => d.id));
          return [...remote.filter((r) => !seen.has(r.id)), ...prev];
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const searchVariants = useMemo(() => generateModelVariants(query), [query]);

  const filtered = useMemo(() => {
    const normQ = normalizeModelName(query);
    return devices.filter((d) => {
      if (category !== 'الكل' && d.category !== category) return false;
      if (eraFilter !== 'الكل' && d.era !== eraFilter) return false;
      if (!normQ) return true;
      const hay = normalizeModelName(`${d.brand} ${d.model} ${d.chipset} ${d.system} ${d.notes}`);
      return hay.includes(normQ);
    });
  }, [devices, category, eraFilter, query]);

  const handleAiLookup = async () => {
    const q = query.trim();
    if (q.length < 2) {
      notify('اكتب اسم أو موديل الجهاز أولاً (يدعم أجهزة SD القديمة أيضاً).', 'info');
      return;
    }
    setAiLoading(true);
    setAiDevice(null);
    try {
      const res = await fetch('/api/ai/device-info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر جلب مواصفات الجهاز.');
      const d = data.device || {};
      const entry: DeviceEncyclopediaEntry = {
        id: `ai_dev_${Date.now().toString(36)}`,
        brand: String(d.brand || q),
        model: String(d.model || q),
        category: (['رسيفر ساتلايت', 'سيت توب بوكس', 'سمارت تي في', 'سات فيندر', 'ملفات دامب وفلاش'].includes(d.category)
          ? d.category
          : 'رسيفر ساتلايت') as DeviceCategory,
        era: (['SD', 'HD', '4K', 'Smart'].includes(d.era) ? d.era : 'HD') as DeviceEncyclopediaEntry['era'],
        chipset: String(d.chipset || 'غير مؤكد'),
        system: String(d.system || 'غير مؤكد'),
        supportedFormats: Array.isArray(d.supportedFormats) ? d.supportedFormats.map(String) : ['.bin'],
        latestFirmware: d.latestFirmware ? String(d.latestFirmware) : undefined,
        releaseDate: d.releaseDate ? String(d.releaseDate) : undefined,
        secretMenuCode: d.secretMenuCode ? String(d.secretMenuCode) : undefined,
        changelog: d.changelog ? String(d.changelog) : undefined,
        updateInstructions: d.updateInstructions ? String(d.updateInstructions) : undefined,
        notes: String(d.notes || ''),
      };
      setAiDevice(entry);
      notify('تم استخراج بطاقة المواصفات والتوافق — بدون روابط تحميل غير مؤكدة.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'فشل البحث الذكي عن الجهاز.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveNewDevice = async () => {
    if (!isOwner || !ownerUid) return;
    if (!draft.brand.trim() || !draft.model.trim()) {
      notify('أدخل الماركة والموديل.', 'error');
      return;
    }
    const entry: DeviceEncyclopediaEntry = {
      id: `dev_${Date.now().toString(36)}`,
      brand: draft.brand.trim(),
      model: draft.model.trim(),
      category: draft.category,
      era: draft.era,
      chipset: draft.chipset.trim(),
      system: draft.system.trim(),
      supportedFormats: draft.supportedFormats
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      latestFirmware: draft.latestFirmware.trim() || undefined,
      releaseDate: draft.releaseDate.trim() || undefined,
      secretMenuCode: draft.secretMenuCode.trim() || undefined,
      updateInstructions: draft.updateInstructions.trim() || undefined,
      notes: draft.notes.trim(),
      isGlobal: true,
    };
    try {
      await saveRemoteDevice(entry, ownerUid);
      setDevices((prev) => [entry, ...prev]);
      setShowAdd(false);
      notify('تم حفظ الجهاز في قاعدة البيانات المشتركة.', 'success');
    } catch {
      notify('تعذر حفظ الجهاز في قاعدة البيانات.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    if (!isOwner) return;
    try {
      await deleteRemoteDevice(id);
      setDevices((prev) => prev.filter((d) => d.id !== id));
      notify('تم حذف الجهاز.', 'info');
    } catch {
      notify('تعذر الحذف.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
            <Cpu className="w-5 h-5 text-[var(--sat-primary)]" />
            قاعدة بيانات الأجهزة والريسيفرات
          </h2>

        </div>
        {isOwner && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            إضافة جهاز للقاعدة
          </button>
        )}
      </div>

      {/* Category Browser Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <button
          type="button"
          onClick={() => setCategory('الكل')}
          className={`rounded-2xl border p-3.5 text-right transition cursor-pointer ${
            category === 'الكل'
              ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/60'
              : 'border-[var(--sat-line)] bg-[var(--sat-surface)] hover:border-[var(--sat-primary)]/40'
          }`}
        >
          <div className="text-sm font-bold text-[var(--sat-ink)]">الكل</div>
          <div className="text-xs text-[var(--sat-ink-muted)] tabular-nums mt-0.5">{devices.length} جهاز</div>
        </button>
        {DEVICE_CATEGORIES.map((cat) => {
          const Icon = CATEGORY_ICON[cat.id];
          const active = category === cat.id;
          const cnt = devices.filter((d) => d.category === cat.id).length;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded-2xl border p-3.5 text-right transition cursor-pointer ${
                active
                  ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/60'
                  : 'border-[var(--sat-line)] bg-[var(--sat-surface)] hover:border-[var(--sat-primary)]/40'
              }`}
            >
              <Icon className="w-5 h-5 text-[var(--sat-primary)] mb-1.5" />
              <div className="text-xs sm:text-sm font-bold text-[var(--sat-ink)] leading-snug">{cat.label}</div>
              <div className="text-[11px] text-[var(--sat-ink-muted)] tabular-nums mt-0.5">{cnt} سجل</div>
            </button>
          );
        })}
      </div>

      {/* Smart Variant Search Bar */}
      <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[var(--sat-ink-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="مثال: HANISTAR-X11 أو Truman 150 SD أو GX6605S..."
              className="w-full pr-10 pl-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm text-[var(--sat-ink)]"
            />
          </div>
          <select
            value={eraFilter}
            onChange={(e) => setEraFilter(e.target.value as typeof eraFilter)}
            className="px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm text-[var(--sat-ink)]"
          >
            <option value="الكل">كل الأجيال</option>
            <option value="SD">SD قديم</option>
            <option value="HD">HD</option>
            <option value="4K">4K</option>
            <option value="Smart">Smart TV</option>
          </select>
          <button
            type="button"
            onClick={handleAiLookup}
            disabled={aiLoading}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            بحث ذكي بالـ AI
          </button>
        </div>

        {query.trim().length >= 3 && searchVariants.length > 1 && (
          <div className="text-xs text-[var(--sat-ink-muted)] flex flex-wrap items-center gap-2">
            <span>صيغ الاسم المتطابقة تلقائياً:</span>
            {searchVariants.slice(0, 4).map((v) => (
              <span key={v} dir="ltr" className="font-mono-data text-[var(--sat-primary)]">
                {v}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Owner Add Form */}
      {isOwner && showAdd && (
        <div className="rounded-2xl border border-[var(--sat-primary)]/40 bg-[var(--sat-surface)] p-4 space-y-3">
          <h3 className="text-sm font-bold text-[var(--sat-ink)]">إضافة جهاز جديد للقاعدة المشتركة</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input value={draft.brand} onChange={(e) => setDraft({ ...draft, brand: e.target.value })} placeholder="الماركة (Brand)" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
            <input value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="الموديل" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
            <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as DeviceCategory })} className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm">
              {DEVICE_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            <select value={draft.era} onChange={(e) => setDraft({ ...draft, era: e.target.value as typeof draft.era })} className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm">
              <option value="SD">SD قديم</option>
              <option value="HD">HD</option>
              <option value="4K">4K</option>
              <option value="Smart">Smart TV</option>
            </select>
            <input value={draft.chipset} onChange={(e) => setDraft({ ...draft, chipset: e.target.value })} placeholder="المعالج / Chipset" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
            <input value={draft.supportedFormats} onChange={(e) => setDraft({ ...draft, supportedFormats: e.target.value })} placeholder="الصيغ المدعومة (.bin, .xml)" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
            <input value={draft.secretMenuCode} onChange={(e) => setDraft({ ...draft, secretMenuCode: e.target.value })} placeholder="كود القائمة السرية" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
            <input value={draft.latestFirmware} onChange={(e) => setDraft({ ...draft, latestFirmware: e.target.value })} placeholder="آخر إصدار سوفت" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
            <input value={draft.releaseDate} onChange={(e) => setDraft({ ...draft, releaseDate: e.target.value })} placeholder="تاريخ التحديث" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
          </div>
          <textarea value={draft.updateInstructions} onChange={(e) => setDraft({ ...draft, updateInstructions: e.target.value })} placeholder="طريقة التحديث الآمن" rows={2} className="w-full px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
          <textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="ملاحظات التوافق" rows={2} className="w-full px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-xl border border-[var(--sat-line)] text-sm cursor-pointer">إلغاء</button>
            <button type="button" onClick={handleSaveNewDevice} className="px-5 py-2 rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer">حفظ الجهاز</button>
          </div>
        </div>
      )}

      {/* AI Result Card (honest: no fake download link) */}
      {aiDevice && (
        <div className="rounded-2xl border border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/35 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[var(--sat-ink)]">
              نتيجة البحث الذكي: {aiDevice.brand} — {aiDevice.model}
            </h3>
            <span className="text-xs font-semibold text-[var(--sat-accent)]">
              معلومات توافق فقط (لا يوجد رابط تحميل مباشر)
            </span>
          </div>
          <div className="text-xs text-[var(--sat-ink)]">
            {aiDevice.category} · {aiDevice.era} · المعالج: {aiDevice.chipset} · النظام: {aiDevice.system} · الصيغ: {aiDevice.supportedFormats.join(' / ')}
          </div>
          {aiDevice.secretMenuCode && (
            <div className="text-xs text-[var(--sat-ink)]"><span className="font-bold">القائمة السرية:</span> {aiDevice.secretMenuCode}</div>
          )}
          {aiDevice.updateInstructions && (
            <div className="text-xs text-[var(--sat-ink-muted)] leading-relaxed">{aiDevice.updateInstructions}</div>
          )}
          {aiDevice.notes && (
            <div className="text-xs text-[var(--sat-ink-muted)] leading-relaxed">{aiDevice.notes}</div>
          )}
        </div>
      )}

      {/* Devices Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filtered.map((d) => (
          <div key={d.id} className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-base font-bold text-[var(--sat-ink)]">
                  {d.brand} — {d.model}
                </div>
                <div className="text-xs text-[var(--sat-ink-muted)] mt-0.5 tabular-nums">
                  {d.category} · الجيل {d.era} · المعالج: {d.chipset}
                </div>
              </div>
              {isOwner && d.isGlobal && (
                <button
                  type="button"
                  onClick={() => handleDelete(d.id)}
                  className="p-2 rounded-lg text-[var(--sat-danger)] hover:bg-[var(--sat-danger)]/10 cursor-pointer shrink-0"
                  aria-label="حذف"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="text-xs text-[var(--sat-ink)] flex flex-wrap gap-x-3 gap-y-1">
              <span><strong className="text-[var(--sat-ink-muted)]">النظام:</strong> {d.system}</span>
              <span dir="ltr"><strong className="text-[var(--sat-ink-muted)]" dir="rtl">الصيغ:</strong> {d.supportedFormats.join(' ')}</span>
              {d.releaseDate && <span className="tabular-nums"><strong className="text-[var(--sat-ink-muted)]">التحديث:</strong> {d.releaseDate}</span>}
            </div>

            {d.secretMenuCode && (
              <div className="text-xs rounded-xl bg-[var(--sat-surface-2)] px-3 py-2 text-[var(--sat-ink)]">
                <strong>أكواد القائمة السرية:</strong> {d.secretMenuCode}
              </div>
            )}

            {d.updateInstructions && (
              <p className="text-xs text-[var(--sat-ink-muted)] leading-relaxed">
                <strong className="text-[var(--sat-ink)]">طريقة التحديث:</strong> {d.updateInstructions}
              </p>
            )}

            {d.notes && (
              <p className="text-xs text-[var(--sat-ink-muted)] leading-relaxed border-t border-[var(--sat-line)] pt-2">
                {d.notes}
              </p>
            )}
          </div>
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--sat-line)] bg-[var(--sat-surface)] p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--sat-ink)]">لم نجد هذا الموديل محلياً.</p>
          <p className="text-xs text-[var(--sat-ink-muted)]">اضغط «بحث ذكي بالـ AI» بالأعلى لجلب المواصفات والمعالج والصيغ المدعومة فوراً.</p>
        </div>
      )}
    </div>
  );
};
