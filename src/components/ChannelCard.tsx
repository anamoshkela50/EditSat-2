import { ChevronDown, ChevronUp, Lock, Pencil, Star, Trash2 } from 'lucide-react';
import React from 'react';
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
    return (
      <div
        className={`sat-card sat-card-interactive rounded-xl ${
          compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
        } ${
          selected ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/50' : ''
        } ${isDev ? 'border-amber-300/80 dark:border-amber-600/50' : ''}`}
      >
        <div className="flex items-center gap-2 min-w-0">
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

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <h3 className="text-[13px] sm:text-sm font-extrabold truncate text-[var(--sat-text)] leading-tight">
                {channel.name}
              </h3>
              {channel.locked && <Lock className="w-3 h-3 sat-text-accent shrink-0" />}
              {channel.quality !== 'SD' && (
                <span className="text-[10px] font-bold sat-text-primary shrink-0 leading-none">
                  {channel.quality}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-[var(--sat-text-muted)] leading-tight mt-0.5 truncate">
              <span dir="ltr" className="font-mono-data font-semibold text-[var(--sat-text)]/80 shrink-0">
                {channel.frequency > 0 ? `${channel.frequency} ${channel.polar}` : '—'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{channel.satelliteName}</span>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFav(channel.id)}
              aria-label="مفضلة"
              title="مفضلة"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg flex items-center justify-center hover:bg-[var(--sat-surface-muted)] transition cursor-pointer"
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  channel.favorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--sat-text-muted)]'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={() => onMove(channel.id, 'up')}
              disabled={isDev}
              aria-label="تحريك لأعلى"
              title="تحريك لأعلى"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sat-surface-muted flex items-center justify-center hover:brightness-95 active:scale-95 transition disabled:opacity-35 cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onMove(channel.id, 'down')}
              disabled={isDev}
              aria-label="تحريك لأسفل"
              title="تحريك لأسفل"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sat-surface-muted flex items-center justify-center hover:brightness-95 active:scale-95 transition disabled:opacity-35 cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onEdit(channel)}
              aria-label="تعديل"
              title="تعديل"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sat-btn-soft-primary flex items-center justify-center active:scale-95 transition cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(channel.id)}
              aria-label="حذف"
              title="حذف"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg sat-btn-soft-danger flex items-center justify-center active:scale-95 transition cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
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
        <td className="px-2 py-2 font-bold text-sm truncate max-w-[200px]">
          {channel.name}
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
        <td className="px-2 py-2 text-xs text-[var(--sat-text-muted)] hidden lg:table-cell">
          {channel.category}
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
