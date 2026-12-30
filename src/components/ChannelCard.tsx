import { ChevronDown, ChevronUp, Lock, Pencil, Star, Trash2 } from 'lucide-react';
import React from 'react';
import { getSmartSortRank } from '../lib/arabizeDictionary';
import type { Channel } from '../types';

interface ChannelItemProps {
  channel: Channel;
  index: number;
  selected: boolean;
  compact: boolean;
  onToggleSelect: (id: string) => void;
  onEdit: (ch: Channel) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, dir: 'up' | 'down') => void;
  onToggleFav: (id: string) => void;
}

function getCategoryMeta(channel: Channel): { label: string; cls: string } {
  const raw = channel.category?.trim();
  const resolved =
    raw && raw !== 'عام'
      ? raw
      : getSmartSortRank(channel.name, channel.type, raw).category || (channel.type === 'radio' ? 'راديو' : 'عام');

  const label =
    resolved === 'أفلام عربية' || resolved === 'أفلام أجنبية'
      ? 'أفلام'
      : resolved === 'طبخ وأسرة'
      ? 'طبخ'
      : resolved;

  switch (label) {
    case 'قرآن':
      return { label: 'قرآن', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' };
    case 'دينية':
      return { label: 'دينية', cls: 'bg-teal-500/12 text-teal-700 dark:text-teal-300 border-teal-500/25' };
    case 'أفلام':
      return { label: 'أفلام', cls: 'bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/25' };
    case 'دراما':
      return { label: 'دراما', cls: 'bg-pink-500/12 text-pink-700 dark:text-pink-300 border-pink-500/25' };
    case 'رياضة':
      return { label: 'رياضة', cls: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25' };
    case 'أخبار':
      return { label: 'أخبار', cls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/25' };
    case 'أطفال':
      return { label: 'أطفال', cls: 'bg-amber-500/14 text-amber-800 dark:text-amber-300 border-amber-500/30' };
    case 'وثائقيات':
      return { label: 'وثائقي', cls: 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300 border-cyan-500/25' };
    case 'طبخ':
      return { label: 'طبخ', cls: 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/25' };
    case 'أغاني':
      return { label: 'أغاني', cls: 'bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-500/25' };
    case 'تعليمي':
      return { label: 'تعليمي', cls: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25' };
    case 'راديو':
      return { label: 'راديو', cls: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-500/25' };
    default:
      return { label: label || 'عام', cls: 'bg-[var(--sat-surface-muted)] text-[var(--sat-text-muted)] border-[var(--sat-border)]' };
  }
}

export const ChannelCard: React.FC<ChannelItemProps> = React.memo(
  ({
    channel,
    index,
    selected,
    compact,
    onToggleSelect,
    onEdit,
    onDelete,
    onMove,
    onToggleFav,
  }) => {
    const isDev = Boolean(channel.isDeveloperChannel);
    const cat = getCategoryMeta(channel);
    return (
      <div
        className={`rounded-xl border transition-colors ${
          compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
        } ${
          selected
            ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/55'
            : isDev
            ? 'border-amber-300/80 dark:border-amber-600/50 bg-[var(--sat-surface)]'
            : 'border-[var(--sat-border)] bg-[var(--sat-surface)] hover:border-[var(--sat-primary)]/40'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(channel.id)}
            aria-label={`تحديد ${channel.name}`}
            className="w-4 h-4 rounded accent-[var(--sat-primary)] shrink-0 cursor-pointer"
          />

          <span className="font-mono-data text-[11px] font-bold text-[var(--sat-text-muted)] w-7 text-center shrink-0 tabular-nums">
            {index + 1}
          </span>

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
              <h3 dir="auto" className="text-[13px] sm:text-sm font-bold break-words whitespace-normal text-[var(--sat-text)] leading-snug">
                {channel.name}
              </h3>
              {channel.locked && <Lock className="w-3 h-3 sat-text-accent shrink-0" />}
              {channel.quality !== 'SD' && (
                <span className="text-[10px] font-extrabold sat-text-primary shrink-0 leading-none">
                  {channel.quality}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--sat-text-muted)] leading-tight flex-wrap">
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 leading-none ${cat.cls}`}>
                {cat.label}
              </span>
              <span dir="ltr" className="font-mono-data font-medium text-[var(--sat-text)]/75 shrink-0 tabular-nums">
                {channel.frequency > 0 ? `${channel.frequency} ${channel.polar}` : '—'}
              </span>
              <span aria-hidden="true" className="opacity-45">·</span>
              <span className="truncate max-w-[140px]">{channel.satelliteName}</span>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFav(channel.id)}
              aria-label="مفضلة"
              title="مفضلة"
              className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[var(--sat-surface-muted)] transition cursor-pointer"
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  channel.favorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--sat-text-muted)]/70'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => onMove(channel.id, 'up')}
              disabled={isDev}
              aria-label="تحريك لأعلى"
              title="تحريك لأعلى"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-muted)] hover:text-[var(--sat-text)] active:scale-95 transition disabled:opacity-30 cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onMove(channel.id, 'down')}
              disabled={isDev}
              aria-label="تحريك لأسفل"
              title="تحريك لأسفل"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-muted)] hover:text-[var(--sat-text)] active:scale-95 transition disabled:opacity-30 cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onEdit(channel)}
              aria-label="تعديل"
              title="تعديل"
              className="w-7 h-7 rounded-lg sat-btn-soft-primary flex items-center justify-center active:scale-95 transition cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(channel.id)}
              aria-label="حذف"
              title="حذف"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-red-500/80 hover:bg-red-500/10 hover:text-red-600 active:scale-95 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }
);
ChannelCard.displayName = 'ChannelCard';

export const ChannelTableRow: React.FC<ChannelItemProps> = React.memo(
  ({
    channel,
    index,
    selected,
    onToggleSelect,
    onEdit,
    onDelete,
    onMove,
    onToggleFav,
  }) => {
    const isDev = Boolean(channel.isDeveloperChannel);
    const cat = getCategoryMeta(channel);
    return (
      <tr className="border-b border-[var(--sat-border)] hover:bg-[var(--sat-surface-muted)]/60 transition-colors">
        <td className="px-2 py-2 text-center">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(channel.id)}
            className="w-4 h-4 accent-[var(--sat-primary)]"
          />
        </td>
        <td className="px-2 py-2 font-mono-data text-xs text-[var(--sat-text-muted)]">
          {index + 1}
        </td>
        <td className="px-2 py-2 min-w-[160px] max-w-[300px]">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span dir="auto" className="font-bold text-sm break-words whitespace-normal leading-snug">{channel.name}</span>
            <span
              className={`lg:hidden text-[10px] font-bold px-1.5 py-0.5 rounded-md border shrink-0 leading-none ${cat.cls}`}
            >
              {cat.label}
            </span>
          </div>
        </td>
        <td className="px-2 py-2 text-xs text-[var(--sat-text-muted)] hidden sm:table-cell">
          {channel.satelliteName}
        </td>
        <td dir="ltr" className="px-2 py-2 font-mono-data text-xs text-right">
          {channel.polar} {channel.frequency}/{channel.symbolRate}
        </td>
        <td className="px-2 py-2 text-xs font-bold sat-text-primary hidden md:table-cell">
          {channel.quality}
        </td>
        <td className="px-2 py-2 hidden lg:table-cell">
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border leading-none whitespace-nowrap ${cat.cls}`}>
            {cat.label}
          </span>
        </td>
        <td className="px-2 py-2">
          <div className="flex items-center justify-end gap-1">
            <button type="button" onClick={() => onToggleFav(channel.id)} className="p-1.5 rounded-lg hover:bg-[var(--sat-surface-muted)] transition" aria-label="مفضلة">
              <Star className={`w-3.5 h-3.5 ${channel.favorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--sat-text-muted)]'}`} />
            </button>
            <button type="button" onClick={() => onMove(channel.id, 'up')} disabled={isDev} className="p-1.5 rounded-lg hover:bg-[var(--sat-surface-muted)] disabled:opacity-30 transition" aria-label="أعلى">
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => onMove(channel.id, 'down')} disabled={isDev} className="p-1.5 rounded-lg hover:bg-[var(--sat-surface-muted)] disabled:opacity-30 transition" aria-label="أسفل">
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => onEdit(channel)} className="p-1.5 rounded-lg sat-text-primary hover:bg-[var(--sat-primary-soft)] transition" aria-label="تعديل">
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => onDelete(channel.id)} className="p-1.5 rounded-lg sat-text-danger hover:bg-[var(--sat-danger-soft)] transition" aria-label="حذف">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>
    );
  }
);
ChannelTableRow.displayName = 'ChannelTableRow';
