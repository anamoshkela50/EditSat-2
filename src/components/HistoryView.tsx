import React from 'react';
import {
  History,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { HistoryLogEntry } from '../types';

interface HistoryViewProps {
  logs: HistoryLogEntry[];
  canUndo: boolean;
  canRedo: boolean;
  hasOriginalSnapshot: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRestoreOriginal: () => void;
  onClearLogs: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  logs,
  canUndo,
  canRedo,
  hasOriginalSnapshot,
  onUndo,
  onRedo,
  onRestoreOriginal,
  onClearLogs,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
            <History className="w-5 h-5 text-[var(--sat-primary)]" />
            سجل الملفات والتعديلات
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm font-semibold text-[var(--sat-ink)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Undo2 className="w-4 h-4" />
            تراجع
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm font-semibold text-[var(--sat-ink)] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            <Redo2 className="w-4 h-4" />
            إعادة
          </button>
          {hasOriginalSnapshot && (
            <button
              type="button"
              onClick={onRestoreOriginal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-accent)] bg-[var(--sat-accent-soft)] text-[var(--sat-accent)] text-sm font-bold cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              استرجاع الملف الأصلي
            </button>
          )}
          {logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl text-[var(--sat-danger)] text-sm font-semibold hover:bg-[var(--sat-danger)]/10 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              مسح السجل
            </button>
          )}
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--sat-line)] bg-[var(--sat-surface)] p-10 text-center text-sm text-[var(--sat-ink-muted)]">
          لا توجد عمليات مسجّلة حتى الآن. ستظهر هنا كل عملية رفع أو تعديل تلقائياً.
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] divide-y divide-[var(--sat-line)] overflow-hidden">
          {logs.map((entry) => (
            <div key={entry.id} className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--sat-ink)]">{entry.action}</div>
                <div className="text-xs text-[var(--sat-ink-muted)] mt-0.5 break-words">
                  {entry.details}
                  {entry.fileName ? ` · ${entry.fileName}` : ''}
                </div>
              </div>
              <div className="text-xs text-[var(--sat-ink-muted)] tabular-nums text-left shrink-0">
                <div>{new Date(entry.timestamp).toLocaleString('ar-EG')}</div>
                <div>{entry.channelCount} قناة · {entry.satelliteCount} قمر</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
