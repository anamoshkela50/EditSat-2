import { RotateCcw, X } from 'lucide-react';
import React, { useState } from 'react';
import {
  CHANNEL_CATEGORIES,
  type Channel,
  type ChannelQuality,
  type ChannelType,
  type Polarization,
  type Satellite,
} from '../types';
import { makeId } from '../lib/utils';

interface ChannelModalProps {
  channel: Channel | null;
  satellites: Satellite[];
  defaultSatelliteId: string;
  developerName: string;
  onClose: () => void;
  onSave: (channel: Channel) => void;
}

export const ChannelModal: React.FC<ChannelModalProps> = ({
  channel,
  satellites,
  defaultSatelliteId,
  developerName,
  onClose,
  onSave,
}) => {
  const initialSat =
    channel?.satelliteId || defaultSatelliteId || satellites[0]?.id || '';

  const [name, setName] = useState(channel?.name || '');
  const [satelliteId, setSatelliteId] = useState(initialSat);
  const [frequency, setFrequency] = useState(String(channel?.frequency || 11000));
  const [symbolRate, setSymbolRate] = useState(String(channel?.symbolRate || 27500));
  const [polar, setPolar] = useState<Polarization>(channel?.polar || 'H');
  const [type, setType] = useState<ChannelType>(channel?.type || 'tv');
  const [quality, setQuality] = useState<ChannelQuality>(channel?.quality || 'HD');
  const [category, setCategory] = useState(channel?.category || 'عام');
  const [provider, setProvider] = useState(channel?.provider || developerName);
  const [favorite, setFavorite] = useState(Boolean(channel?.favorite));
  const [locked, setLocked] = useState(Boolean(channel?.locked));
  const [scrambled, setScrambled] = useState(Boolean(channel?.scrambled));
  const [sid, setSid] = useState(channel?.sid || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const sat = satellites.find((s) => s.id === satelliteId) || satellites[0];
    if (!sat) return;
    onSave({
      id: channel?.id || makeId('ch'),
      order: channel?.order || 999999,
      name: name.trim(),
      originalName: channel?.originalName,
      satelliteId: sat.id,
      satelliteName: sat.name,
      frequency: Math.max(3000, Math.min(15000, Number(frequency) || 11000)),
      symbolRate: Math.max(500, Math.min(65000, Number(symbolRate) || 27500)),
      polar,
      type,
      quality,
      category,
      provider: provider.trim() || developerName,
      favorite,
      locked,
      scrambled,
      sid: sid.trim() || undefined,
      byteOffset: channel?.byteOffset,
      recordLength: channel?.recordLength,
      rawNameMaxBytes: channel?.rawNameMaxBytes,
      sourceEncoding: channel?.sourceEncoding,
      isDeveloperChannel: channel?.isDeveloperChannel,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="w-full max-w-lg sat-card rounded-3xl p-5 sm:p-6 shadow-xl my-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-extrabold">
            {channel ? 'تعديل القناة' : 'إضافة قناة جديدة'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="p-2 rounded-xl hover:bg-[var(--sat-surface-muted)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-xs font-bold">اسم القناة</label>
              {channel?.originalName && channel.originalName !== name && (
                <button
                  type="button"
                  onClick={() => setName(channel.originalName!)}
                  className="text-[11px] font-bold sat-text-accent inline-flex items-center gap-1 hover:underline"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>الرجوع للأصل: {channel.originalName}</span>
                </button>
              )}
            </div>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-bold"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">القمر الصناعي</label>
              <select
                value={satelliteId}
                onChange={(e) => setSatelliteId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                {satellites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">التصنيف</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                {CHANNEL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">التردد</label>
              <input
                type="number"
                dir="ltr"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] font-mono-data text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">معدل الترميز</label>
              <input
                type="number"
                dir="ltr"
                value={symbolRate}
                onChange={(e) => setSymbolRate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] font-mono-data text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">الاستقطاب</label>
              <select
                value={polar}
                onChange={(e) => setPolar(e.target.value as Polarization)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                <option value="H">H (أفقي)</option>
                <option value="V">V (رأسي)</option>
                <option value="L">L</option>
                <option value="R">R</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">النوع</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as ChannelType)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                <option value="tv">تلفزيون</option>
                <option value="radio">راديو</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">الجودة</label>
              <select
                value={quality}
                onChange={(e) => setQuality(e.target.value as ChannelQuality)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
              >
                <option value="SD">SD</option>
                <option value="HD">HD</option>
                <option value="UHD">UHD</option>
                <option value="4K">4K</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">SID</label>
              <input
                type="text"
                dir="ltr"
                value={sid}
                onChange={(e) => setSid(e.target.value)}
                placeholder="اختياري"
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] font-mono-data text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">اسم المزوّد / المطور</label>
            <input
              type="text"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            />
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-xs font-bold">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} className="w-4 h-4 accent-[var(--sat-primary)]" />
              <span>مفضلة</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} className="w-4 h-4 accent-[var(--sat-primary)]" />
              <span>مقفلة</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={scrambled} onChange={(e) => setScrambled(e.target.checked)} className="w-4 h-4 accent-[var(--sat-primary)]" />
              <span>مشفّرة</span>
            </label>
          </div>

          {channel?.byteOffset !== undefined && (
            <div className="rounded-xl sat-surface-muted px-3 py-2 text-xs text-[var(--sat-text-muted)] flex flex-wrap gap-x-3 gap-y-1">
              <span>
                عنوان البايت: <strong dir="ltr" className="font-mono-data text-[var(--sat-text)]">0x{channel.byteOffset.toString(16).toUpperCase()}</strong>
              </span>
              {channel.rawNameMaxBytes && (
                <span>
                  الحد الأقصى للاسم: <strong className="font-mono-data text-[var(--sat-text)]">{channel.rawNameMaxBytes}</strong> بايت
                </span>
              )}
              {channel.sourceEncoding && (
                <span>
                  الترميز: <strong className="font-mono-data text-[var(--sat-text)]">{channel.sourceEncoding}</strong>
                </span>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--sat-border)]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-[var(--sat-border)] text-sm font-bold hover:bg-[var(--sat-surface-muted)]"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-xl sat-btn-primary text-sm font-bold"
            >
              حفظ القناة
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
