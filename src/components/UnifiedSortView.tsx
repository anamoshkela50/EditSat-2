import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ListOrdered,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Tv,
} from 'lucide-react';
import {
  UNIFIED_CATEGORIES,
  type Channel,
  type Satellite,
  type SortingTemplate,
  type UnifiedCategoryKey,
} from '../types';
import { BUILTIN_SORTING_TEMPLATES, DEFAULT_UNIFIED_ORDER } from '../lib/encyclopediaData';
import { applySortingTemplate } from '../lib/channelOps';
import { loadRemoteSortingTemplates, saveRemoteSortingTemplate, deleteRemoteSortingTemplate } from '../lib/encyclopediaSync';

interface UnifiedSortViewProps {
  channels: Channel[];
  satellites: Satellite[];
  isOwner: boolean;
  ownerUid?: string;
  onApplySorted: (nextChannels: Channel[], label: string) => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const LOCAL_TEMPLATES_KEY = 'editsat_sorting_templates_v1';

export const UnifiedSortView: React.FC<UnifiedSortViewProps> = ({
  channels,
  satellites,
  isOwner,
  ownerUid,
  onApplySorted,
  notify,
}) => {
  const [templates, setTemplates] = useState<SortingTemplate[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_TEMPLATES_KEY) || '[]') as SortingTemplate[];
      return [...BUILTIN_SORTING_TEMPLATES, ...(Array.isArray(saved) ? saved : [])];
    } catch {
      return BUILTIN_SORTING_TEMPLATES;
    }
  });
  const [activeTemplateId, setActiveTemplateId] = useState<string>(BUILTIN_SORTING_TEMPLATES[0].id);
  const [customOrder, setCustomOrder] = useState<UnifiedCategoryKey[]>([...DEFAULT_UNIFIED_ORDER]);
  const [targetSatId, setTargetSatId] = useState<string>('all');
  const [smartTvMode, setSmartTvMode] = useState<'none' | 'samsung_tv' | 'lg_tv' | 'sony_tv'>('none');
  const [flattenSats, setFlattenSats] = useState(false);
  const [excludeSearch, setExcludeSearch] = useState('');
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [aiOverrides, setAiOverrides] = useState<Record<string, UnifiedCategoryKey>>({});
  const [classifying, setClassifying] = useState(false);
  const [newTplName, setNewTplName] = useState('');

  useEffect(() => {
    let active = true;
    loadRemoteSortingTemplates()
      .then((remote) => {
        if (!active || remote.length === 0) return;
        setTemplates((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...remote.filter((r) => !seen.has(r.id))];
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const selectTemplate = (tpl: SortingTemplate) => {
    setActiveTemplateId(tpl.id);
    setCustomOrder([...tpl.categoriesOrder]);
    if (tpl.targetPlatform === 'samsung_tv' || tpl.targetPlatform === 'lg_tv' || tpl.targetPlatform === 'sony_tv') {
      setSmartTvMode(tpl.targetPlatform);
    }
  };

  const moveCategory = (index: number, delta: number) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= customOrder.length) return;
    const copy = [...customOrder];
    const [item] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, item);
    setCustomOrder(copy);
  };

  const saveTemplate = async () => {
    const name = newTplName.trim();
    if (!name) {
      notify('اكتب اسماً للقالب قبل الحفظ.', 'error');
      return;
    }
    const tpl: SortingTemplate = {
      id: `tpl_${Date.now().toString(36)}`,
      name,
      description: 'قالب ترتيب مخصص محفوظ من EditSat',
      targetPlatform: smartTvMode === 'none' ? 'all' : smartTvMode,
      categoriesOrder: [...customOrder],
      updatedDate: new Date().toISOString().slice(0, 10),
      isGlobal: isOwner,
    };

    const next = [...templates, tpl];
    setTemplates(next);
    setActiveTemplateId(tpl.id);
    setNewTplName('');

    const customOnly = next.filter((t) => !BUILTIN_SORTING_TEMPLATES.some((b) => b.id === t.id) && !t.isGlobal);
    localStorage.setItem(LOCAL_TEMPLATES_KEY, JSON.stringify(customOnly));

    if (isOwner && ownerUid) {
      try {
        await saveRemoteSortingTemplate(tpl, ownerUid);
        notify('تم حفظ القالب ومشاركته سحابياً لجميع المستخدمين.', 'success');
        return;
      } catch {
        notify('تم حفظ القالب محلياً (تعذرت المزامنة السحابية).', 'info');
        return;
      }
    }
    notify('تم حفظ القالب في جهازك بنجاح.', 'success');
  };

  const handleDeleteTemplate = async (tpl: SortingTemplate) => {
    if (BUILTIN_SORTING_TEMPLATES.some((b) => b.id === tpl.id)) return;
    const next = templates.filter((t) => t.id !== tpl.id);
    setTemplates(next);
    const customOnly = next.filter((t) => !BUILTIN_SORTING_TEMPLATES.some((b) => b.id === t.id) && !t.isGlobal);
    localStorage.setItem(LOCAL_TEMPLATES_KEY, JSON.stringify(customOnly));
    if (tpl.isGlobal && isOwner) {
      await deleteRemoteSortingTemplate(tpl.id).catch(() => {});
    }
    notify('تم حذف القالب.', 'info');
  };

  const handleAiClassify = async () => {
    const sample = channels
      .filter((c) => targetSatId === 'all' || c.satelliteId === targetSatId)
      .map((c) => c.name)
      .slice(0, 120);
    if (sample.length === 0) {
      notify('ارفع ملف قنوات أولاً لتصنيفها بالذكاء الاصطناعي.', 'info');
      return;
    }
    setClassifying(true);
    try {
      const res = await fetch('/api/ai/classify-channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ names: sample }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر التصنيف بالذكاء الاصطناعي.');
      const cls = (data.classifications || {}) as Record<string, UnifiedCategoryKey>;
      setAiOverrides((prev) => ({ ...prev, ...cls }));
      notify(`تم تصنيف ${Object.keys(cls).length} قناة بالذكاء الاصطناعي — اضغط «تطبيق الترتيب الموحد».`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'فشل التصنيف الذكي.', 'error');
    } finally {
      setClassifying(false);
    }
  };

  const handleApply = () => {
    if (channels.length === 0) {
      notify('لا توجد قنوات حالياً لتطبيق الترتيب عليها.', 'info');
      return;
    }
    const tpl: SortingTemplate = {
      id: activeTemplateId,
      name: templates.find((t) => t.id === activeTemplateId)?.name || 'الترتيب الموحد',
      description: '',
      targetPlatform: smartTvMode === 'none' ? 'all' : smartTvMode,
      categoriesOrder: customOrder,
      updatedDate: new Date().toISOString().slice(0, 10),
    };
    const next = applySortingTemplate(channels, tpl, {
      targetSatId,
      excludedIds,
      flattenAcrossSatellites: flattenSats || smartTvMode !== 'none',
      aiOverrides,
    });
    onApplySorted(
      next,
      `تطبيق قالب الترتيب الموحد (${tpl.name})${excludedIds.size > 0 ? ` مع استثناء ${excludedIds.size} قناة` : ''}`
    );
    notify(`تم ترتيب ${next.length} قناة حسب القالب بدون حذف أي قناة غير مصنفة.`, 'success');
  };

  const matchingExclude = useMemo(() => {
    if (!excludeSearch.trim()) return [];
    const q = excludeSearch.trim().toLowerCase();
    return channels.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 15);
  }, [channels, excludeSearch]);

  const metaByKey = useMemo(() => {
    const m = new Map<UnifiedCategoryKey, (typeof UNIFIED_CATEGORIES)[number]>();
    UNIFIED_CATEGORIES.forEach((c) => m.set(c.key, c));
    return m;
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
            <ListOrdered className="w-5 h-5 text-[var(--sat-primary)]" />
            الترتيب الموحد للقنوات والشاشات الذكية
          </h2>

        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAiClassify}
            disabled={classifying || channels.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm font-semibold text-[var(--sat-ink)] hover:border-[var(--sat-primary)] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {classifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4 text-[var(--sat-primary)]" />}
            تصنيف مساعد بالـ AI
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={channels.length === 0}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            تطبيق الترتيب الموحد
          </button>
        </div>
      </div>

      {/* Templates selector */}
      <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
        <h3 className="text-sm font-bold text-[var(--sat-ink)]">القوالب المحفوظة</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {templates.map((tpl) => {
            const active = tpl.id === activeTemplateId;
            const builtin = BUILTIN_SORTING_TEMPLATES.some((b) => b.id === tpl.id);
            return (
              <div
                key={tpl.id}
                className={`rounded-xl border p-3 transition cursor-pointer ${
                  active
                    ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/60'
                    : 'border-[var(--sat-line)] bg-[var(--sat-surface-2)] hover:border-[var(--sat-primary)]/50'
                }`}
                onClick={() => selectTemplate(tpl)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold text-sm text-[var(--sat-ink)]">{tpl.name}</div>
                  {!builtin && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteTemplate(tpl);
                      }}
                      className="text-[var(--sat-danger)] p-1 rounded-lg hover:bg-[var(--sat-danger)]/10 cursor-pointer"
                      aria-label="حذف القالب"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <p className="text-xs text-[var(--sat-ink-muted)] mt-1 line-clamp-2">{tpl.description}</p>
              </div>
            );
          })}
        </div>

        {/* Save new named template */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--sat-line)]">
          <input
            type="text"
            value={newTplName}
            onChange={(e) => setNewTplName(e.target.value)}
            placeholder="اسم قالب جديد (مثال: ترتيب رمضان / ترتيب شاشة LG)..."
            className="flex-1 min-w-[200px] px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm text-[var(--sat-ink)]"
          />
          <button
            type="button"
            onClick={saveTemplate}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-primary)] text-[var(--sat-primary)] text-sm font-semibold hover:bg-[var(--sat-primary-soft)] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            حفظ القالب
          </button>
        </div>
      </div>

      {/* Scope & Smart TV Mode */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
          <h3 className="text-sm font-bold text-[var(--sat-ink)] flex items-center gap-2">
            <Tv className="w-4 h-4 text-[var(--sat-primary)]" />
            نطاق التطبيق ووضع الشاشات الذكية
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-[var(--sat-ink-muted)] block mb-1">القمر المستهدف</label>
              <select
                value={targetSatId}
                onChange={(e) => setTargetSatId(e.target.value)}
                className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm text-[var(--sat-ink)]"
              >
                <option value="all">جميع الأقمار</option>
                {satellites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-[var(--sat-ink-muted)] block mb-1">وضع الشاشة الذكية</label>
              <select
                value={smartTvMode}
                onChange={(e) => setSmartTvMode(e.target.value as typeof smartTvMode)}
                className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm text-[var(--sat-ink)]"
              >
                <option value="none">رسيفر خارجي (عادي)</option>
                <option value="samsung_tv">شاشة Samsung (رسيفر داخلي)</option>
                <option value="lg_tv">شاشة LG (رسيفر داخلي)</option>
                <option value="sony_tv">شاشة Sony BRAVIA</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--sat-ink)] cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={flattenSats || smartTvMode !== 'none'}
              onChange={(e) => setFlattenSats(e.target.checked)}
              className="w-4 h-4 accent-[var(--sat-primary)]"
            />
            توحيد الترتيب عبر كل الأقمار في قائمة رقمية متسلسلة واحدة (مناسب للشاشات الذكية)
          </label>
        </div>

        {/* Exclude channels */}
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
          <h3 className="text-sm font-bold text-[var(--sat-ink)]">استثناء قنوات محددة ({excludedIds.size})</h3>
          <input
            type="text"
            value={excludeSearch}
            onChange={(e) => setExcludeSearch(e.target.value)}
            placeholder="ابحث عن قناة لاستثنائها من إعادة الترتيب..."
            className="w-full px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm text-[var(--sat-ink)]"
          />
          {matchingExclude.length > 0 && (
            <div className="max-h-36 overflow-y-auto divide-y divide-[var(--sat-line)] border border-[var(--sat-line)] rounded-xl">
              {matchingExclude.map((ch) => {
                const ex = excludedIds.has(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() =>
                      setExcludedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(ch.id)) next.delete(ch.id);
                        else next.add(ch.id);
                        return next;
                      })
                    }
                    className="w-full flex items-center justify-between px-3 py-2 text-xs text-right hover:bg-[var(--sat-surface-2)] cursor-pointer"
                  >
                    <span className="truncate font-medium text-[var(--sat-ink)]">{ch.name}</span>
                    <span className={ex ? 'text-[var(--sat-accent)] font-bold' : 'text-[var(--sat-ink-muted)]'}>
                      {ex ? 'مستثناة' : 'استثناء'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Category Order Editor */}
      <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--sat-line)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--sat-ink)]">تخصيص ترتيب الفئات (أعلى / أسفل)</h3>
          <span className="text-xs text-[var(--sat-ink-muted)]">ترتيب مرن بدون حذف أي قناة</span>
        </div>
        <div className="divide-y divide-[var(--sat-line)]">
          {customOrder.map((key, idx) => {
            const meta = metaByKey.get(key);
            if (!meta) return null;
            return (
              <div key={key} className="flex items-center gap-3 px-4 py-3 hover:bg-[var(--sat-surface-2)]/50">
                <span className="w-7 text-center text-xs font-bold tabular-nums text-[var(--sat-primary)]">
                  {idx + 1}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-[var(--sat-ink)]">{meta.label}</div>
                  <div className="text-xs text-[var(--sat-ink-muted)]">النطاق القياسي: {meta.rangeHint}</div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveCategory(idx, -1)}
                    className="p-2 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface-2)] disabled:opacity-30 cursor-pointer"
                    aria-label="تحريك لأعلى"
                  >
                    <ArrowUp className="w-4 h-4 text-[var(--sat-ink)]" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === customOrder.length - 1}
                    onClick={() => moveCategory(idx, 1)}
                    className="p-2 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface-2)] disabled:opacity-30 cursor-pointer"
                    aria-label="تحريك لأسفل"
                  >
                    <ArrowDown className="w-4 h-4 text-[var(--sat-ink)]" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
