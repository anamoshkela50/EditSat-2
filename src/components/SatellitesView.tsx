import { FolderOpen, Globe2, Languages, Pencil, Plus, Trash2, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import type { Channel, Satellite } from '../types';
import { makeId } from '../lib/utils';

interface SatellitesViewProps {
  satellites: Satellite[];
  channels: Channel[];
  enableArabize: boolean;
  onEnterSatellite: (satelliteId: string) => void;
  onAddSatellite: (sat: Satellite) => void;
  onUpdateSatellite: (sat: Satellite) => void;
  onDeleteSatellite: (satelliteId: string, moveToId: string | null) => void;
  onArabizeSatellite: (satelliteId: string) => void;
}

export const SatellitesView: React.FC<SatellitesViewProps> = ({
  satellites,
  channels,
  enableArabize,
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

  const countBySat = useMemo(() => {
    const map = new Map<string, number>();
    for (const ch of channels) {
      map.set(ch.satelliteId, (map.get(ch.satelliteId) || 0) + 1);
    }
    return map;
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
      <div className="sat-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold">إدارة الأقمار الصناعية ({satellites.length})</h2>
          <p className="text-xs text-[var(--sat-text-muted)]">
            الأقمار منفصلة تماماً عن القنوات ولا تُحتسب كقنوات. ادخل أي قمر لتعديل قنواته أو تعريبها وحدها.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[40px] px-4 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة قمر</span>
          </button>
        </div>
      </div>

      {satellites.length === 0 ? (
        <div className="sat-card rounded-2xl p-8 text-center text-sm text-[var(--sat-text-muted)]">
          لا توجد أقمار حالياً. أضف قمراً جديداً أو استورد ملف قنوات.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {satellites.map((sat) => {
            const count = countBySat.get(sat.id) || 0;
            return (
              <div key={sat.id} className="sat-card rounded-2xl p-4 flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl sat-surface-muted flex items-center justify-center shrink-0">
                      <Globe2 className="w-5 h-5 sat-text-primary" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-extrabold text-base truncate">{sat.name}</h3>
                      <p className="text-xs text-[var(--sat-text-muted)] flex items-center gap-2">
                        {sat.position && <span dir="ltr" className="font-mono-data">{sat.position}</span>}
                        {sat.position && <span>·</span>}
                        <span className="tabular-nums font-bold text-[var(--sat-text)]">{count} قناة</span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[var(--sat-border)]">
                  <button
                    type="button"
                    onClick={() => onEnterSatellite(sat.id)}
                    className="flex-1 min-h-[40px] px-3 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>دخول القمر</span>
                  </button>
                  {enableArabize && (
                    <button
                      type="button"
                      onClick={() => onArabizeSatellite(sat.id)}
                      title="تعريب قنوات هذا القمر"
                      className="min-h-[40px] px-3 rounded-xl sat-surface-muted text-xs font-bold inline-flex items-center gap-1 hover:brightness-95"
                    >
                      <Languages className="w-4 h-4 sat-text-accent" />
                      <span>تعريب</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(sat)}
                    aria-label="تعديل القمر"
                    className="min-h-[40px] min-w-[40px] rounded-xl sat-surface-muted flex items-center justify-center hover:brightness-95"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const other = satellites.find((s) => s.id !== sat.id);
                      setMoveTargetId(other ? other.id : 'delete');
                      setDeleting(sat);
                    }}
                    aria-label="حذف القمر"
                    className="min-h-[40px] min-w-[40px] rounded-xl sat-btn-danger flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" />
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
              <button type="button" onClick={() => setShowAdd(false)} className="p-1.5 rounded-lg hover:bg-[var(--sat-surface-muted)]">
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
                <button type="button" onClick={() => setShowAdd(false)} className="min-h-[40px] px-4 rounded-xl border border-[var(--sat-border)] text-xs font-bold">
                  إلغاء
                </button>
                <button type="submit" className="min-h-[40px] px-5 rounded-xl sat-btn-primary text-xs font-bold">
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
              اختر ما تريد فعله بالقنوات الموجودة داخل هذا القمر ({countBySat.get(deleting.id) || 0} قناة):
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
              <button type="button" onClick={() => setDeleting(null)} className="min-h-[40px] px-4 rounded-xl border border-[var(--sat-border)] text-xs font-bold">
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteSatellite(deleting.id, moveTargetId === 'delete' ? null : moveTargetId);
                  setDeleting(null);
                }}
                className="min-h-[40px] px-5 rounded-xl sat-btn-danger text-xs font-bold"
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
