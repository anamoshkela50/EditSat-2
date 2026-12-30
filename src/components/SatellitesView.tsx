import { Eye, FolderOpen, Globe2, Languages, Pencil, Plus, Radio, Trash2, Tv, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { Channel, Satellite } from '../types';
import { makeId } from '../lib/utils';

interface SatellitesViewProps {
  satellites: Satellite[];
  channels: Channel[];
  enableArabize: boolean;
  encodingUsed?: string;
  onOpenEncodingPreview?: () => void;
  onEnterSatellite: (satelliteId: string) => void;
  onAddSatellite: (sat: Satellite) => void;
  onUpdateSatellite: (sat: Satellite) => void;
  onDeleteSatellite: (satelliteId: string, moveToId: string | null) => void;
  onArabizeSatellite: (satelliteId: string) => void;
}

interface SatStats {
  total: number;
  tv: number;
  radio: number;
  hd: number;
  tps: number;
}

export const SatellitesView: React.FC<SatellitesViewProps> = ({
  satellites,
  channels,
  enableArabize,
  encodingUsed,
  onOpenEncodingPreview,
  onEnterSatellite,
  onAddSatellite,
  onUpdateSatellite,
  onDeleteSatellite,
  onArabizeSatellite,
}) => {
  const [editing, setEditing] = useState<Satellite | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [deleting, setDeleting] = useState<Satellite | null>(null);
  const [moveTargetId, setMoveTargetId] = useState<string>('delete');

  const statsBySat = useMemo(() => {
    const map = new Map<string, SatStats & { tpKeys: Set<string> }>();
    for (const ch of channels) {
      let st = map.get(ch.satelliteId);
      if (!st) {
        st = { total: 0, tv: 0, radio: 0, hd: 0, tps: 0, tpKeys: new Set<string>() };
        map.set(ch.satelliteId, st);
      }
      st.total++;
      if (ch.type === 'radio') st.radio++;
      else st.tv++;
      if (ch.quality !== 'SD') st.hd++;
      if (ch.frequency > 0) st.tpKeys.add(`${ch.frequency}-${ch.polar}`);
    }
    const out = new Map<string, SatStats>();
    for (const [id, st] of map.entries()) {
      out.set(id, { total: st.total, tv: st.tv, radio: st.radio, hd: st.hd, tps: st.tpKeys.size });
    }
    return out;
  }, [channels]);

  const totalTps = useMemo(() => {
    const set = new Set<string>();
    for (const ch of channels) {
      if (ch.frequency > 0) set.add(`${ch.satelliteId}-${ch.frequency}-${ch.polar}`);
    }
    return set.size;
  }, [channels]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setPosition('');
    setShowAdd(true);
  };

  const openEdit = (sat: Satellite) => {
    setEditing(sat);
    setName(sat.name);
    setPosition(sat.position);
    setShowAdd(true);
  };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editing) {
      onUpdateSatellite({ ...editing, name: name.trim(), position: position.trim() });
    } else {
      onAddSatellite({ id: makeId('sat'), name: name.trim(), position: position.trim() });
    }
    setShowAdd(false);
  };

  return (
    <div className="space-y-4">
      <div className="sat-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-extrabold">أقمار الملف الحالي ({satellites.length})</h2>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-[var(--sat-text-muted)] tabular-nums">
            <span className="text-[var(--sat-text)]">{channels.length} قناة</span>
            <span aria-hidden="true" className="opacity-40">·</span>
            <span>{totalTps} تردد</span>
            {encodingUsed && (
              <>
                <span aria-hidden="true" className="opacity-40">·</span>
                <span className="sat-text-primary">الترميز: {encodingUsed}</span>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenEncodingPreview && (
            <button
              type="button"
              onClick={onOpenEncodingPreview}
              className="min-h-[40px] px-3.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-xs font-bold inline-flex items-center gap-1.5 hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4 sat-text-primary" />
              <span>فحص الترميزات</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة قمر</span>
          </button>
        </div>
      </div>

      {satellites.length === 0 ? (
        <div className="sat-card rounded-2xl p-10 text-center space-y-2">
          <Globe2 className="w-9 h-9 mx-auto text-[var(--sat-text-muted)] opacity-50" />
          <p className="text-sm font-bold text-[var(--sat-text)]">لا توجد أقمار في الملف الحالي</p>
          <p className="text-xs text-[var(--sat-text-muted)]">ارفع ملف قنوات أو أضف قمراً جديداً لبدء التعديل.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {satellites.map((sat) => {
            const st = statsBySat.get(sat.id) || { total: 0, tv: 0, radio: 0, hd: 0, tps: 0 };
            return (
              <div
                key={sat.id}
                className="sat-card rounded-2xl p-4 flex flex-col justify-between gap-3.5 hover:border-[var(--sat-primary)]/50 transition"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-[var(--sat-primary-soft)] flex items-center justify-center shrink-0">
                        <Globe2 className="w-5 h-5 sat-text-primary" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-extrabold text-sm sm:text-base truncate leading-snug">{sat.name}</h3>
                        {sat.position ? (
                          <span dir="ltr" className="inline-block text-[11px] font-mono-data font-bold sat-text-primary mt-0.5">
                            {sat.position}
                          </span>
                        ) : (
                          <span className="inline-block text-[11px] text-[var(--sat-text-muted)] mt-0.5">قمر ملف</span>
                        )}
                      </div>
                    </div>
                    <span className="text-xs font-extrabold tabular-nums px-2.5 py-1 rounded-xl sat-surface-muted border border-[var(--sat-border)] shrink-0">
                      {st.total} قناة
                    </span>
                  </div>

                  {/* Clean per-satellite stats bar */}
                  <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] tabular-nums">
                    <div className="rounded-xl sat-surface-muted px-2 py-1.5 border border-[var(--sat-border)]/70">
                      <div className="font-extrabold text-[var(--sat-text)] inline-flex items-center gap-1 justify-center">
                        <Tv className="w-3 h-3 sat-text-primary" />
                        <span>{st.tv}</span>
                      </div>
                      <div className="text-[10px] text-[var(--sat-text-muted)]">تلفزيون</div>
                    </div>
                    <div className="rounded-xl sat-surface-muted px-2 py-1.5 border border-[var(--sat-border)]/70">
                      <div className="font-extrabold text-[var(--sat-text)] inline-flex items-center gap-1 justify-center">
                        <Radio className="w-3 h-3 sat-text-accent" />
                        <span>{st.radio}</span>
                      </div>
                      <div className="text-[10px] text-[var(--sat-text-muted)]">راديو</div>
                    </div>
                    <div className="rounded-xl sat-surface-muted px-2 py-1.5 border border-[var(--sat-border)]/70">
                      <div className="font-extrabold text-[var(--sat-text)]">{st.tps}</div>
                      <div className="text-[10px] text-[var(--sat-text-muted)]">تردد</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-2.5 border-t border-[var(--sat-border)]">
                  <button
                    type="button"
                    onClick={() => onEnterSatellite(sat.id)}
                    className="flex-1 min-h-[38px] px-3 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>عرض القنوات</span>
                  </button>
                  {enableArabize && (
                    <button
                      type="button"
                      onClick={() => onArabizeSatellite(sat.id)}
                      title="تعريب قنوات هذا القمر"
                      aria-label="تعريب قنوات هذا القمر"
                      className="min-h-[38px] px-2.5 rounded-xl sat-surface-muted border border-[var(--sat-border)] text-xs font-bold inline-flex items-center gap-1 hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap"
                    >
                      <Languages className="w-3.5 h-3.5 sat-text-accent shrink-0" />
                      <span>تعريب</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(sat)}
                    aria-label="تعديل القمر"
                    className="min-h-[38px] min-w-[38px] rounded-xl sat-surface-muted border border-[var(--sat-border)] flex items-center justify-center hover:border-[var(--sat-primary)] cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const other = satellites.find((s) => s.id !== sat.id);
                      setMoveTargetId(other ? other.id : 'delete');
                      setDeleting(sat);
                    }}
                    aria-label="حذف القمر"
                    className="min-h-[38px] min-w-[38px] rounded-xl sat-btn-danger flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add/Edit Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm sat-card rounded-3xl p-5 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-extrabold">{editing ? 'تعديل القمر' : 'إضافة قمر جديد'}</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="p-1.5 rounded-lg hover:bg-[var(--sat-surface-muted)] cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={submitForm} className="space-y-3">
              <div>
                <label className="block text-xs font-bold mb-1">اسم القمر</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: Nilesat 7°W"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">الموقع المداري</label>
                <input
                  type="text"
                  dir="ltr"
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  placeholder="7.0°W"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] font-mono-data text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdd(false)} className="min-h-[40px] px-4 rounded-xl border border-[var(--sat-border)] text-xs font-bold cursor-pointer">
                  إلغاء
                </button>
                <button type="submit" className="min-h-[40px] px-5 rounded-xl sat-btn-primary text-xs font-bold cursor-pointer">
                  حفظ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm sat-card rounded-3xl p-5 shadow-xl space-y-4">
            <h3 className="text-base font-extrabold">حذف القمر: {deleting.name}</h3>
            <p className="text-xs text-[var(--sat-text-muted)]">
              اختر ما تريد فعله بالقنوات الموجودة داخل هذا القمر ({statsBySat.get(deleting.id)?.total || 0} قناة):
            </p>
            <select
              value={moveTargetId}
              onChange={(e) => setMoveTargetId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
            >
              {satellites
                .filter((s) => s.id !== deleting.id)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    نقل القنوات إلى: {s.name}
                  </option>
                ))}
              <option value="delete">حذف القمر وجميع قنواته</option>
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleting(null)} className="min-h-[40px] px-4 rounded-xl border border-[var(--sat-border)] text-xs font-bold cursor-pointer">
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteSatellite(deleting.id, moveTargetId === 'delete' ? null : moveTargetId);
                  setDeleting(null);
                }}
                className="min-h-[40px] px-5 rounded-xl sat-btn-danger text-xs font-bold cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
