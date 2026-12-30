import React, { useEffect, useMemo, useState } from 'react';
import {
  FileUp,
  Globe,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Channel, FrequencyItem, Satellite, SatelliteEncyclopediaEntry } from '../types';
import { BUILTIN_SATELLITES_DB } from '../lib/encyclopediaData';
import { deleteRemoteSatellite, loadRemoteSatellites, saveRemoteSatellite } from '../lib/encyclopediaSync';
import { SatellitesView } from './SatellitesView';
import { FrequenciesView } from './FrequenciesView';

interface SatellitesEncyclopediaViewProps {
  fileSatellites: Satellite[];
  fileChannels: Channel[];
  enableArabize: boolean;
  onAddFileSatellite: (sat: Satellite) => void;
  onUpdateFileSatellite: (sat: Satellite) => void;
  onDeleteFileSatellite: (satId: string, moveToId: string | null) => void;
  onOpenSatelliteChannels: (id: string) => void;
  onArabizeSatellite: (satId: string) => void;
  onAddFrequencyChannel: (item: FrequencyItem) => void;
  onFileSelected?: (file: File) => void;
  importing?: boolean;
  encodingUsed?: string;
  onOpenEncodingPreview?: () => void;
  isOwner: boolean;
  ownerUid?: string;
  focusWorkspaceKey?: number;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const SatellitesEncyclopediaView: React.FC<SatellitesEncyclopediaViewProps> = ({
  fileSatellites,
  fileChannels,
  enableArabize,
  onAddFileSatellite,
  onUpdateFileSatellite,
  onDeleteFileSatellite,
  onOpenSatelliteChannels,
  onArabizeSatellite,
  onAddFrequencyChannel,
  onFileSelected,
  importing = false,
  encodingUsed,
  onOpenEncodingPreview,
  isOwner,
  ownerUid,
  focusWorkspaceKey = 0,
  notify,
}) => {
  const [subTab, setSubTab] = useState<'workspace' | 'encyclopedia' | 'channel_freq'>('workspace');
  useEffect(() => {
    if (focusWorkspaceKey > 0) setSubTab('workspace');
  }, [focusWorkspaceKey]);
  const [entries, setEntries] = useState<SatelliteEncyclopediaEntry[]>(BUILTIN_SATELLITES_DB);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(BUILTIN_SATELLITES_DB[0].id);
  const [tpTypeFilter, setTpTypeFilter] = useState<string>('الكل');
  const [aiLoading, setAiLoading] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [newSat, setNewSat] = useState({ name: '', arabicName: '', orbitalPosition: '', coverage: '' });

  useEffect(() => {
    let active = true;
    loadRemoteSatellites()
      .then((remote) => {
        if (!active || remote.length === 0) return;
        setEntries((prev) => {
          const seen = new Set(prev.map((e) => e.id));
          return [...remote.filter((r) => !seen.has(r.id)), ...prev];
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const filteredEntries = useMemo(() => {
    if (!search.trim()) return entries;
    const q = search.trim().toLowerCase();
    return entries.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        (e.arabicName || '').toLowerCase().includes(q) ||
        e.orbitalPosition.toLowerCase().includes(q)
    );
  }, [entries, search]);

  const activeEntry = useMemo(
    () => entries.find((e) => e.id === selectedId) || filteredEntries[0] || entries[0],
    [entries, selectedId, filteredEntries]
  );

  const tpCategories = useMemo(() => {
    const cats = new Set<string>(['الكل']);
    activeEntry?.transponders.forEach((tp) => {
      if (tp.category) cats.add(tp.category);
    });
    return Array.from(cats);
  }, [activeEntry]);

  const visibleTps = useMemo(() => {
    if (!activeEntry) return [];
    return activeEntry.transponders.filter((tp) => tpTypeFilter === 'الكل' || tp.category === tpTypeFilter);
  }, [activeEntry, tpTypeFilter]);

  const handleAiLookupSat = async () => {
    const q = search.trim() || activeEntry?.name || '';
    if (q.length < 2) {
      notify('اختر قمراً أو اكتب اسمه.', 'info');
      return;
    }
    setAiLoading(true);
    try {
      const res = await fetch('/api/ai/satellite-tps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ satellite: q }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر جلب ترددات القمر.');
      const tps = Array.isArray(data.transponders) ? data.transponders : [];
      if (tps.length === 0) {
        notify('تعذّر جلب ترددات إضافية حالياً — حاول مرة أخرى.', 'info');
        return;
      }
      const mappedTps = tps
        .map((tp: Record<string, unknown>) => ({
          frequency: String(tp.frequency || '').replace(/[^\d]/g, ''),
          polar: (String(tp.polar || 'H').toUpperCase().startsWith('V') ? 'V' : 'H') as 'H' | 'V',
          symbolRate: String(tp.symbolRate || '27500').replace(/[^\d]/g, '') || '27500',
          fec: String(tp.fec || '5/6'),
          category: String(tp.category || 'عامة'),
          status: (String(tp.status || 'نشط') === 'قديم' ? 'قديم' : 'نشط') as 'نشط' | 'قديم',
          channels: Array.isArray(tp.channels) ? tp.channels.map(String) : [],
        }))
        .filter((tp: { frequency: string }) => tp.frequency.length >= 4);

      const qLow = q.toLowerCase();
      const targetMatch = entries.find(
        (e) =>
          (activeEntry && e.id === activeEntry.id && (!search.trim() || e.name.toLowerCase().includes(qLow))) ||
          e.name.toLowerCase() === qLow ||
          (e.arabicName && e.arabicName.toLowerCase() === qLow) ||
          (data.name && e.name.toLowerCase().includes(String(data.name).toLowerCase().split(' ')[0]))
      );

      if (targetMatch) {
        const seen = new Set<string>();
        const merged = [...targetMatch.transponders, ...mappedTps].filter((tp) => {
          const key = `${tp.frequency}-${tp.polar}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const addedCount = merged.length - targetMatch.transponders.length;
        const updatedDate = String(data.updatedDate || new Date().toISOString().slice(0, 10));
        setEntries((prev) =>
          prev.map((e) => (e.id === targetMatch.id ? { ...e, transponders: merged, updatedDate } : e))
        );
        setSelectedId(targetMatch.id);
        setTpTypeFilter('الكل');
        notify(
          addedCount > 0
            ? `تمت إضافة ${addedCount} تردد جديد للقمر ${targetMatch.arabicName || targetMatch.name} (الإجمالي ${merged.length}).`
            : `جميع الترددات (${merged.length}) محدّثة بالفعل.`,
          'success'
        );
      } else {
        const generated: SatelliteEncyclopediaEntry = {
          id: `sat_ai_${Date.now().toString(36)}`,
          name: String(data.name || q),
          orbitalPosition: String(data.orbitalPosition || ''),
          coverage: String(data.coverage || ''),
          updatedDate: String(data.updatedDate || new Date().toISOString().slice(0, 10)),
          transponders: mappedTps,
        };
        setEntries((prev) => [generated, ...prev]);
        setSelectedId(generated.id);
        setTpTypeFilter('الكل');
        notify(`تم جلب ${generated.transponders.length} تردد للقمر ${generated.name}.`, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'فشل جلب ترددات القمر.', 'error');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveNewSat = async () => {
    if (!isOwner || !ownerUid || !newSat.name.trim() || !newSat.orbitalPosition.trim()) {
      notify('أدخل اسم القمر وموقعه المداري.', 'error');
      return;
    }
    const entry: SatelliteEncyclopediaEntry = {
      id: `sat_${Date.now().toString(36)}`,
      name: newSat.name.trim(),
      arabicName: newSat.arabicName.trim() || undefined,
      orbitalPosition: newSat.orbitalPosition.trim(),
      coverage: newSat.coverage.trim(),
      transponders: [],
      updatedDate: new Date().toISOString().slice(0, 10),
      isGlobal: true,
    };
    try {
      await saveRemoteSatellite(entry, ownerUid);
      setEntries((prev) => [entry, ...prev]);
      setSelectedId(entry.id);
      setShowAdd(false);
      setNewSat({ name: '', arabicName: '', orbitalPosition: '', coverage: '' });
      notify('تمت إضافة القمر للموسوعة المشتركة.', 'success');
    } catch {
      notify('تعذر حفظ القمر.', 'error');
    }
  };

  const handleDeleteSat = async (id: string) => {
    if (!isOwner) return;
    await deleteRemoteSatellite(id).catch(() => {});
    setEntries((prev) => prev.filter((e) => e.id !== id));
    notify('تم حذف القمر من الموسوعة.', 'info');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="text-lg font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
          <Globe className="w-5 h-5 text-[var(--sat-primary)]" />
          الأقمار الصناعية
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {onFileSelected && (
            <label className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-xl sat-btn-primary text-xs sm:text-sm font-extrabold cursor-pointer whitespace-nowrap shadow-sm">
              {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
              <span>{importing ? 'جاري القراءة...' : 'رفع ملف قنوات'}</span>
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onFileSelected(f);
                  e.target.value = '';
                }}
              />
            </label>
          )}
          {isOwner && subTab === 'encyclopedia' && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              إضافة قمر
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation (current file satellites first and default) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {[
          { id: 'workspace' as const, label: `أقمار الملف الحالي (${fileSatellites.length})` },
          { id: 'encyclopedia' as const, label: 'موسوعة الأقمار والترددات' },
          { id: 'channel_freq' as const, label: 'بحث تردد قناة مباشر' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-4 py-2.5 min-h-[44px] rounded-xl border text-sm font-bold cursor-pointer whitespace-nowrap transition ${
              subTab === t.id
                ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)] hover:border-[var(--sat-primary)]/40'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'workspace' && (
        <SatellitesView
          satellites={fileSatellites}
          channels={fileChannels}
          enableArabize={enableArabize}
          encodingUsed={encodingUsed}
          onOpenEncodingPreview={onOpenEncodingPreview}
          onEnterSatellite={onOpenSatelliteChannels}
          onAddSatellite={onAddFileSatellite}
          onUpdateSatellite={onUpdateFileSatellite}
          onDeleteSatellite={onDeleteFileSatellite}
          onArabizeSatellite={onArabizeSatellite}
        />
      )}

      {subTab === 'channel_freq' && (
        <FrequenciesView onAddChannel={onAddFrequencyChannel} onToast={notify} />
      )}

      {subTab === 'encyclopedia' && (
        <div className="space-y-4">
          {/* Search + AI */}
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--sat-ink-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث باسم القمر (مثال: Nilesat / Badr / Hotbird / Amos / Turksat)..."
                className="w-full pr-10 pl-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm text-[var(--sat-ink)]"
              />
            </div>
            <button
              type="button"
              onClick={handleAiLookupSat}
              disabled={aiLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              جلب كل الترددات بالـ AI
            </button>
          </div>

          {isOwner && showAdd && (
            <div className="rounded-2xl border border-[var(--sat-primary)]/40 bg-[var(--sat-surface)] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input value={newSat.name} onChange={(e) => setNewSat({ ...newSat, name: e.target.value })} placeholder="الاسم بالإنجليزية" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
              <input value={newSat.arabicName} onChange={(e) => setNewSat({ ...newSat, arabicName: e.target.value })} placeholder="الاسم بالعربية" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
              <input value={newSat.orbitalPosition} onChange={(e) => setNewSat({ ...newSat, orbitalPosition: e.target.value })} placeholder="الموقع (مثال: 7.0°W)" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm" />
              <button type="button" onClick={handleSaveNewSat} className="px-4 py-2.5 rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer">حفظ القمر</button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Satellites List */}
            <div className="lg:col-span-4 rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] overflow-hidden max-h-[540px] overflow-y-auto divide-y divide-[var(--sat-line)]">
              {filteredEntries.map((sat) => {
                const active = activeEntry?.id === sat.id;
                return (
                  <button
                    key={sat.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(sat.id);
                      setTpTypeFilter('الكل');
                    }}
                    className={`w-full px-4 py-3 text-right flex items-center justify-between gap-2 cursor-pointer transition ${
                      active ? 'bg-[var(--sat-primary-soft)]/70' : 'hover:bg-[var(--sat-surface-2)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--sat-ink)] truncate">
                        {sat.arabicName || sat.name}
                      </div>
                      <div className="text-xs text-[var(--sat-ink-muted)] tabular-nums">
                        {sat.orbitalPosition} · {sat.transponders.length} تردد
                      </div>
                    </div>
                    {isOwner && sat.isGlobal && (
                      <Trash2
                        className="w-4 h-4 text-[var(--sat-danger)] shrink-0"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSat(sat.id);
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Transponders Detail Table */}
            <div className="lg:col-span-8 rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] overflow-hidden">
              {activeEntry ? (
                <>
                  <div className="px-4 py-3.5 bg-[var(--sat-surface-2)] border-b border-[var(--sat-line)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[var(--sat-ink)]">
                        {activeEntry.arabicName ? `${activeEntry.arabicName} (${activeEntry.name})` : activeEntry.name}
                      </h3>
                      <div className="text-xs text-[var(--sat-ink-muted)] mt-0.5 tabular-nums">
                        الموقع: {activeEntry.orbitalPosition} · التغطية: {activeEntry.coverage || 'غير محدد'} · آخر تحديث: {activeEntry.updatedDate || '—'}
                      </div>
                    </div>
                    <select
                      value={tpTypeFilter}
                      onChange={(e) => setTpTypeFilter(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-xs font-semibold text-[var(--sat-ink)]"
                    >
                      {tpCategories.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right text-sm">
                      <thead className="bg-[var(--sat-surface-2)]/60 text-xs text-[var(--sat-ink-muted)] border-b border-[var(--sat-line)]">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">التردد</th>
                          <th className="px-3 py-2.5 font-semibold">Pol</th>
                          <th className="px-3 py-2.5 font-semibold">SR</th>
                          <th className="px-3 py-2.5 font-semibold">FEC</th>
                          <th className="px-3 py-2.5 font-semibold">النوع</th>
                          <th className="px-3 py-2.5 font-semibold">الحالة</th>
                          <th className="px-4 py-2.5 font-semibold">أبرز القنوات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--sat-line)]">
                        {visibleTps.map((tp, idx) => (
                          <tr key={`${tp.frequency}-${tp.polar}-${idx}`} className="hover:bg-[var(--sat-surface-2)]/40">
                            <td className="px-4 py-3 font-mono-data font-bold text-[var(--sat-primary)] tabular-nums">{tp.frequency}</td>
                            <td className="px-3 py-3 font-mono-data">{tp.polar}</td>
                            <td className="px-3 py-3 font-mono-data tabular-nums">{tp.symbolRate}</td>
                            <td className="px-3 py-3 font-mono-data tabular-nums">{tp.fec}</td>
                            <td className="px-3 py-3 text-xs">{tp.category}</td>
                            <td className={`px-3 py-3 text-xs font-semibold ${tp.status === 'قديم' ? 'text-[var(--sat-accent)]' : 'text-emerald-700 dark:text-emerald-400'}`}>
                              {tp.status}
                            </td>
                            <td className="px-4 py-3 text-xs text-[var(--sat-ink-muted)]">
                              {tp.channels.join(' · ') || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
