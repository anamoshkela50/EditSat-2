import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  CopyCheck,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import type { Channel } from '../types';
import { findDuplicateGroups } from '../lib/channelOps';

interface DuplicatesViewProps {
  channels: Channel[];
  onDeleteSelected: (idsToDelete: Set<string>, label: string) => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const DuplicatesView: React.FC<DuplicatesViewProps> = ({
  channels,
  onDeleteSelected,
  notify,
}) => {
  const [mode, setMode] = useState<'exact_name' | 'same_tp_sid' | 'fuzzy_name'>('exact_name');
  const [selectedToDelete, setSelectedToDelete] = useState<Set<string>>(new Set());

  const groups = useMemo(() => findDuplicateGroups(channels, mode), [channels, mode]);

  const toggleDelete = (id: string) => {
    setSelectedToDelete((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllExtraDuplicates = () => {
    const next = new Set<string>();
    for (const g of groups) {
      for (const ch of g.channels) {
        if (ch.id !== g.suggestedKeepId) next.add(ch.id);
      }
    }
    setSelectedToDelete(next);
    notify(`تم تحديد ${next.size} نسخة إضافية مع الإبقاء على أفضل جودة/بيانات لكل قناة. راجع القائمة قبل الحذف.`, 'info');
  };

  const handleConfirmDelete = () => {
    if (selectedToDelete.size === 0) return;
    onDeleteSelected(new Set(selectedToDelete), `حذف ${selectedToDelete.size} قناة مكررة بعد المراجعة`);
    notify(`تم حذف ${selectedToDelete.size} قناة مكررة. يمكنك التراجع في أي وقت من زر «تراجع».`, 'success');
    setSelectedToDelete(new Set());
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
            <CopyCheck className="w-5 h-5 text-[var(--sat-primary)]" />
            اكتشاف وإدارة القنوات المكررة
          </h2>

        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={groups.length === 0}
            onClick={selectAllExtraDuplicates}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm font-semibold text-[var(--sat-ink)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="w-4 h-4 text-[var(--sat-primary)]" />
            تحديد الزائد تلقائياً
          </button>
          <button
            type="button"
            disabled={selectedToDelete.size === 0}
            onClick={handleConfirmDelete}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-danger)] text-white text-sm font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4" />
            حذف المحدد ({selectedToDelete.size})
          </button>
        </div>
      </div>

      {/* Mode tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {[
          { id: 'exact_name' as const, label: 'تطابق الاسم بالكامل' },
          { id: 'same_tp_sid' as const, label: 'نفس التردد / SID' },
          { id: 'fuzzy_name' as const, label: 'تشابه بالاسم (HD/SD)' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setMode(tab.id);
              setSelectedToDelete(new Set());
            }}
            className={`px-4 py-2.5 min-h-[44px] rounded-xl border text-sm font-semibold cursor-pointer transition whitespace-nowrap ${
              mode === tab.id
                ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {channels.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--sat-line)] bg-[var(--sat-surface)] p-10 text-center text-sm text-[var(--sat-ink-muted)]">
          ارفع ملف قنوات أولاً لفحص القنوات المكررة.
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-8 text-center">
          <p className="text-sm font-bold text-[var(--sat-ink)]">ممتاز — لا توجد قنوات مكررة بهذا المعيار.</p>
          <p className="text-xs text-[var(--sat-ink-muted)] mt-1">يمكنك تجربة معيار الفحص الآخر (مثل تشابه الأسماء أو نفس التردد).</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-xs font-semibold text-[var(--sat-ink-muted)] tabular-nums">
            تم اكتشاف {groups.length} مجموعة مكررة ({groups.reduce((acc, g) => acc + g.channels.length, 0)} قناة إجمالاً)
          </div>
          {groups.slice(0, 80).map((g) => (
            <div key={g.id} className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--sat-line)] bg-[var(--sat-surface-2)] flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-[var(--sat-ink)]">{g.keyLabel}</span>
                <span className="text-xs text-[var(--sat-ink-muted)]">{g.reasonLabel} · {g.channels.length} نسخ</span>
              </div>
              <div className="divide-y divide-[var(--sat-line)]">
                {g.channels.map((ch) => {
                  const isSuggestedKeep = ch.id === g.suggestedKeepId;
                  const markedDelete = selectedToDelete.has(ch.id);
                  return (
                    <div
                      key={ch.id}
                      onClick={() => toggleDelete(ch.id)}
                      className={`flex items-center gap-3 px-4 py-3 cursor-pointer transition ${
                        markedDelete ? 'bg-[var(--sat-danger)]/8' : 'hover:bg-[var(--sat-surface-2)]/50'
                      }`}
                    >
                      {markedDelete ? (
                        <CheckSquare className="w-5 h-5 text-[var(--sat-danger)] shrink-0" />
                      ) : (
                        <Square className="w-5 h-5 text-[var(--sat-ink-muted)] shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-[var(--sat-ink)] flex flex-wrap items-center gap-2">
                          <span>#{ch.order} {ch.name}</span>
                          {isSuggestedKeep && (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              مقترح الإبقاء (الأفضل بيانات)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--sat-ink-muted)] mt-0.5 tabular-nums">
                          {ch.satelliteName} · {ch.frequency > 0 ? `${ch.frequency}/${ch.polar}/${ch.symbolRate}` : 'بدون تردد'} · {ch.quality} · {ch.type === 'radio' ? 'راديو' : 'تلفزيون'}
                          {ch.sid ? ` · SID ${ch.sid}` : ''}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-[var(--sat-ink-muted)] shrink-0">
                        {markedDelete ? 'سيُحذف' : 'إبقاء'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
