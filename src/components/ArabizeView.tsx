import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Languages, Loader2, Sparkles, Undo2, X } from 'lucide-react';
import type { Channel, Satellite } from '../types';
import { arabizeWithDictionary } from '../lib/arabizeDictionary';

interface ArabizeViewProps {
  channels: Channel[];
  satellites: Satellite[];
  selectedSatId: string;
  onApplyNames: (updates: Record<string, string>, label: string) => void;
  onRevertAll: () => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  isModal?: boolean;
  autoStart?: boolean;
  onClose?: () => void;
}

type PostMode = 'arabic_only' | 'both' | 'original_only';

interface AppliedRow {
  id: string;
  order: number;
  original: string;
  arabic: string;
  satelliteName: string;
}

const CHUNK_SIZE = 40;

export const ArabizeView: React.FC<ArabizeViewProps> = ({
  channels,
  satellites,
  selectedSatId,
  onApplyNames,
  onRevertAll,
  notify,
  isModal = false,
  autoStart = false,
  onClose,
}) => {
  const [satFilter, setSatFilter] = useState<string>(selectedSatId || 'all');
  const [loadingAi, setLoadingAi] = useState(false);
  const [progressDone, setProgressDone] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [translatedCount, setTranslatedCount] = useState(0);
  const [postMode, setPostMode] = useState<PostMode>('arabic_only');
  const [appliedRows, setAppliedRows] = useState<AppliedRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [showPopup, setShowPopup] = useState(false);
  const autoStartedRef = useRef(false);

  const targetChannels = useMemo(() => {
    return channels.filter((c) => satFilter === 'all' || c.satelliteId === satFilter);
  }, [channels, satFilter]);

  const modifiedCount = useMemo(
    () => channels.filter((c) => c.originalName && c.originalName !== c.name).length,
    [channels]
  );

  const handleSmartArabizeNow = useCallback(async () => {
    if (targetChannels.length === 0 || loadingAi) return;
    setLoadingAi(true);
    setProgressDone(0);
    setProgressTotal(targetChannels.length);
    setTranslatedCount(0);

    try {
      // Collect unique Latin channel names for fast chunked AI enhancement (falls back cleanly offline)
      const uniqueLatin = Array.from(
        new Set(
          targetChannels
            .map((c) => (c.originalName || c.name).trim())
            .filter((n) => /[A-Za-z]{2,}/.test(n))
        )
      );

      const aiMap: Record<string, string> = {};
      if (navigator.onLine && uniqueLatin.length > 0) {
        const aiBatches: string[][] = [];
        for (let i = 0; i < Math.min(uniqueLatin.length, 200); i += 50) {
          aiBatches.push(uniqueLatin.slice(i, i + 50));
        }
        await Promise.all(
          aiBatches.map(async (batch) => {
            try {
              const res = await fetch('/api/ai/arabize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ names: batch }),
              });
              if (res.ok) {
                const data = await res.json();
                Object.assign(aiMap, (data.translations || {}) as Record<string, string>);
              }
            } catch {
              // stay seamless with offline dictionary
            }
          })
        );
      }

      const updates: Record<string, string> = {};
      const rows: AppliedRow[] = [];

      // Process in smooth animated chunks so the user sees the moving bar & exact channel count
      for (let i = 0; i < targetChannels.length; i += CHUNK_SIZE) {
        const slice = targetChannels.slice(i, i + CHUNK_SIZE);
        for (const ch of slice) {
          const baseOriginal = (ch.originalName || ch.name).trim();
          const arabic = (
            aiMap[baseOriginal] ||
            aiMap[ch.name] ||
            arabizeWithDictionary(baseOriginal, 'egyptian') ||
            ''
          ).trim();
          if (arabic && arabic !== baseOriginal) {
            updates[ch.id] = arabic;
            rows.push({
              id: ch.id,
              order: ch.order,
              original: baseOriginal,
              arabic,
              satelliteName: ch.satelliteName,
            });
          }
        }
        setProgressDone(Math.min(i + slice.length, targetChannels.length));
        setTranslatedCount(rows.length);
        // Yield briefly to paint progress bar smoothly
        await new Promise((r) => window.setTimeout(r, 18));
      }

      if (rows.length === 0) {
        notify('القنوات معربة بالفعل.', 'info');
        return;
      }

      onApplyNames(updates, `تعريب ذكي (${rows.length} قناة)`);
      setAppliedRows(rows);
      setPostMode('arabic_only');
      if (!isModal) {
        setShowPopup(true);
      }
      notify(`تم تعريب ${rows.length} قناة بنجاح.`, 'success');
    } finally {
      setLoadingAi(false);
    }
  }, [targetChannels, loadingAi, isModal, notify, onApplyNames]);

  // Auto-run immediately when opened as modal from the editor's "تعريب ذكي" button
  useEffect(() => {
    if (autoStart && !autoStartedRef.current && targetChannels.length > 0) {
      autoStartedRef.current = true;
      handleSmartArabizeNow();
    }
  }, [autoStart, targetChannels.length, handleSmartArabizeNow]);

  const handleSwitchPostMode = (mode: PostMode) => {
    setPostMode(mode);
    if (!appliedRows || appliedRows.length === 0) return;

    if (mode === 'original_only') {
      const revertUpdates: Record<string, string> = {};
      for (const r of appliedRows) revertUpdates[r.id] = r.original;
      onApplyNames(revertUpdates, 'استعادة الأصل');
      return;
    }

    const updates: Record<string, string> = {};
    for (const r of appliedRows) {
      updates[r.id] = mode === 'both' ? `${r.arabic} (${r.original})` : r.arabic;
    }
    onApplyNames(updates, mode === 'both' ? 'عرض اللغتين معاً' : 'عرض العربية فقط');
  };

  const handleRevertOne = (row: AppliedRow) => {
    onApplyNames({ [row.id]: row.original }, 'إرجاع قناة');
    setAppliedRows((prev) => (prev ? prev.filter((r) => r.id !== row.id) : null));
  };

  const visibleRows = useMemo(() => {
    if (!appliedRows) return [];
    const q = search.trim().toLowerCase();
    if (!q) return appliedRows;
    return appliedRows.filter(
      (r) => r.arabic.toLowerCase().includes(q) || r.original.toLowerCase().includes(q)
    );
  }, [appliedRows, search]);

  const progressPct =
    progressTotal > 0 ? Math.min(100, Math.round((progressDone / progressTotal) * 100)) : 0;

  const resultsContent = appliedRows && appliedRows.length > 0 && (
    <div className="rounded-2xl border border-emerald-500/35 bg-[var(--sat-surface)] overflow-hidden flex flex-col flex-1 min-h-0">
      <div className="p-3 bg-[var(--sat-surface-2)] border-b border-[var(--sat-line)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { id: 'arabic_only' as const, label: 'العربية' },
              { id: 'both' as const, label: 'اللغتين معاً' },
              { id: 'original_only' as const, label: 'الأصل' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSwitchPostMode(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                  postMode === opt.id
                    ? 'border-[var(--sat-primary)] bg-[var(--sat-primary)] text-white'
                    : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            تم تعريب {appliedRows.length} قناة
          </span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث..."
            className="w-36 sm:w-44 px-3 py-1.5 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface)] text-xs"
          />
          <button
            type="button"
            onClick={() => {
              setShowPopup(false);
              onClose?.();
            }}
            className="px-3.5 py-1.5 rounded-lg bg-[var(--sat-primary)] text-white text-xs font-bold cursor-pointer"
          >
            تم
          </button>
        </div>
      </div>

      <div className="overflow-y-auto divide-y divide-[var(--sat-line)] max-h-[58vh]">
        {visibleRows.slice(0, 400).map((row) => {
          const shown =
            postMode === 'original_only'
              ? row.original
              : postMode === 'both'
              ? `${row.arabic} (${row.original})`
              : row.arabic;
          return (
            <div key={row.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
              <div className="min-w-0 flex-1 flex items-center gap-2">
                <span className="font-mono-data text-[var(--sat-ink-muted)] w-9 shrink-0">#{row.order}</span>
                <span className="font-bold text-[var(--sat-ink)] truncate">{shown}</span>
                {postMode === 'arabic_only' && (
                  <span dir="ltr" className="font-mono text-[11px] text-[var(--sat-ink-muted)] truncate hidden sm:inline">
                    {row.original}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleRevertOne(row)}
                className="px-2 py-1 rounded-lg border border-[var(--sat-line)] text-[11px] font-bold text-[var(--sat-accent)] shrink-0 cursor-pointer"
              >
                إرجاع
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className={isModal ? 'flex flex-col max-h-[82vh] space-y-4' : 'space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <h2 className="text-lg font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
          <Languages className="w-5 h-5 text-[var(--sat-primary)]" />
          تعريب ذكي
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={satFilter}
            onChange={(e) => setSatFilter(e.target.value)}
            disabled={loadingAi}
            className="px-3 py-2 min-h-[40px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-xs font-semibold text-[var(--sat-ink)]"
          >
            <option value="all">كل الأقمار ({channels.length})</option>
            {satellites.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          {modifiedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onRevertAll();
                setAppliedRows(null);
                setShowPopup(false);
                setTranslatedCount(0);
                setProgressDone(0);
                setProgressTotal(0);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-xs font-bold text-[var(--sat-accent)] cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-4 h-4" />
              الأصل ({modifiedCount})
            </button>
          )}
          <button
            type="button"
            onClick={handleSmartArabizeNow}
            disabled={loadingAi || targetChannels.length === 0}
            className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-extrabold disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            {loadingAi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {loadingAi ? 'جاري التعريب...' : 'تعريب ذكي'}
          </button>
          {isModal && onClose && (
            <button
              type="button"
              aria-label="إغلاق"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] rounded-xl bg-[var(--sat-surface-2)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Live Animated Progress Bar & Counter */}
      {(loadingAi || progressTotal > 0) && (
        <div className="rounded-2xl border border-[var(--sat-primary)]/25 bg-[var(--sat-surface)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-bold tabular-nums">
            <span className="text-[var(--sat-ink)] flex items-center gap-2">
              {loadingAi && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--sat-primary)]" />}
              {loadingAi
                ? `جارٍ التعريب: ${progressDone} / ${progressTotal} قناة`
                : `اكتمل الفحص: ${progressTotal} قناة`}
            </span>
            <span className="text-[var(--sat-primary)]">
              تم تعريب {translatedCount} قناة · {progressPct}%
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-[var(--sat-surface-2)] overflow-hidden">
            <div
              className={`h-full rounded-full bg-gradient-to-l from-[var(--sat-primary)] to-emerald-500 transition-all duration-150 ${
                loadingAi ? 'animate-pulse' : ''
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Results rendered inline ONLY when already inside a popup modal */}
      {isModal && resultsContent}

      {/* Standalone mode: show results in a clean popup modal instead of cluttering the outer page */}
      {!isModal && showPopup && appliedRows && appliedRows.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
          onClick={() => setShowPopup(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[86vh] flex flex-col sat-card rounded-3xl p-4 sm:p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--sat-primary)]" />
                نتيجة التعريب الذكي
              </h3>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setShowPopup(false)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-[var(--sat-surface-2)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {resultsContent}
          </div>
        </div>
      )}
    </div>
  );
};
