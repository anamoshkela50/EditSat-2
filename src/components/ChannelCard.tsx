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
        className={`sat-card sat-card-interactive rounded-2xl ${compact ? 'p-3' : 'p-3.5 sm:p-4'} ${
          selected ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/50' : ''
        } ${isDev ? 'border-amber-300/80 dark:border-amber-600/50' : ''}`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(channel.id)}
              aria-label={`تحديد ${channel.name}`}
              className="mt-1 w-4 h-4 rounded accent-[var(--sat-primary)] shrink-0 cursor-pointer"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono-data text-xs font-bold text-[var(--sat-text-muted)] shrink-0">
                  #{index + 1}
                </span>
                <h3 className="text-base font-extrabold truncate text-[var(--sat-text)]">
                  {channel.name}
                </h3>
                {channel.locked && <Lock className="w-3.5 h-3.5 sat-text-accent shrink-0" />}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--sat-text-muted)]">
                <span className={isDev ? 'font-bold sat-text-accent' : ''}>
                  {channel.provider}
                </span>
                <span aria-hidden="true">·</span>
                <span>{channel.category}</span>
                <span aria-hidden="true">·</span>
                <span>{channel.type === 'radio' ? 'راديو' : 'تلفزيون'}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-bold ${channel.quality === 'SD' ? 'text-[var(--sat-text-muted)]' : 'sat-text-primary'}`}>
                  {channel.quality}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[var(--sat-text-muted)]">
                <span className="truncate max-w-[160px]">{channel.satelliteName}</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono-data font-semibold text-[var(--sat-text)]">
                  {channel.polar} {channel.frequency}/{channel.symbolRate}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Clean touch-friendly action row */}
        <div className={`flex items-center gap-1.5 ${compact ? 'mt-2.5 pt-2' : 'mt-3 pt-2.5'} border-t border-[var(--sat-border)]`}>
          <button
            type="button"
            onClick={() => onDelete(channel.id)}
            aria-label="حذف"
            title="حذف"
            className="min-h-[38px] min-w-[40px] rounded-xl sat-btn-soft-danger flex items-center justify-center active:scale-95 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(channel)}
            aria-label="تعديل"
            title="تعديل"
            className="min-h-[38px] min-w-[40px] rounded-xl sat-btn-soft-primary flex items-center justify-center active:scale-95 transition"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onMove(channel.id, 'down')}
            disabled={isDev}
            aria-label="تحريك لأسفل"
            title="تحريك لأسفل"
            className="min-h-[38px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:brightness-95 active:scale-95 transition disabled:opacity-40"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onMove(channel.id, 'up')}
            disabled={isDev}
            aria-label="تحريك لأعلى"
            title="تحريك لأعلى"
            className="min-h-[38px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:brightness-95 active:scale-95 transition disabled:opacity-40"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onToggleFav(channel.id)}
            aria-label="مفضلة"
            title="مفضلة"
            className="mr-auto min-h-[38px] min-w-[40px] rounded-xl flex items-center justify-center hover:bg-[var(--sat-surface-muted)] transition"
          >
            <Star
              className={`w-4 h-4 ${
                channel.favorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--sat-text-muted)]'
              }`}
            />
          </button>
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
