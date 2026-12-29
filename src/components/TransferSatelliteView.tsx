import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  Loader2,
  Satellite as SatelliteIcon,
  Square,
  Upload,
} from 'lucide-react';
import type { Channel, ParsedDataset, Satellite } from '../types';
import { parseReceiverFile } from '../lib/receiverParser';
import { transferSatellites } from '../lib/channelOps';
import { exportAsXml } from '../lib/receiverExporter';

interface TransferSatelliteViewProps {
  activeSatellites: Satellite[];
  activeChannels: Channel[];
  developerName: string;
  onApplyTransfer: (satellites: Satellite[], channels: Channel[], label: string) => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const TransferSatelliteView: React.FC<TransferSatelliteViewProps> = ({
  activeSatellites,
  activeChannels,
  developerName,
  onApplyTransfer,
  notify,
}) => {
  const [sourceDs, setSourceDs] = useState<ParsedDataset | null>(null);
  const [targetDs, setTargetDs] = useState<ParsedDataset | null>(null);
  const [useActiveAsTarget, setUseActiveAsTarget] = useState(true);
  const [selectedSatIds, setSelectedSatIds] = useState<Set<string>>(new Set());
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [loadingSrc, setLoadingSrc] = useState(false);
  const [loadingDst, setLoadingDst] = useState(false);

  const loadFile = async (file: File | undefined, kind: 'source' | 'target') => {
    if (!file) return;
    if (kind === 'source') setLoadingSrc(true);
    else setLoadingDst(true);
    try {
      const ds = await parseReceiverFile(file, {
        profile: 'auto',
        encoding: 'auto',
        developerName,
        developerChannelName: developerName,
        autoAddDevChannel: false,
        preserveOriginalStrictly: true,
      });
      if (ds.channels.length === 0) {
        notify(ds.warnings[0] || 'لم يتم العثور على قنوات داخل الملف.', 'error');
        return;
      }
      if (kind === 'source') {
        setSourceDs(ds);
        setSelectedSatIds(new Set(ds.satellites.slice(0, 1).map((s) => s.id)));
        notify(`تم فتح الملف المصدر: ${ds.fileName} (${ds.satellites.length} قمر · ${ds.channels.length} قناة).`, 'success');
      } else {
        setTargetDs(ds);
        setUseActiveAsTarget(false);
        notify(`تم فتح الملف الهدف: ${ds.fileName} (${ds.satellites.length} قمر · ${ds.channels.length} قناة).`, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر قراءة الملف.', 'error');
    } finally {
      setLoadingSrc(false);
      setLoadingDst(false);
    }
  };

  const targetSats = useActiveAsTarget ? activeSatellites : targetDs?.satellites || [];
  const targetChs = useActiveAsTarget ? activeChannels : targetDs?.channels || [];

  const preview = useMemo(() => {
    if (!sourceDs || selectedSatIds.size === 0) return null;
    return transferSatellites(
      sourceDs.satellites,
      sourceDs.channels,
      targetSats,
      targetChs,
      { selectedSatelliteIds: selectedSatIds, skipDuplicates }
    );
  }, [sourceDs, targetSats, targetChs, selectedSatIds, skipDuplicates]);

  const toggleSat = (id: string) => {
    setSelectedSatIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApply = () => {
    if (!preview || preview.addedChannels === 0) {
      notify('لا توجد قنوات جديدة للإضافة.', 'info');
      return;
    }
    if (useActiveAsTarget) {
      onApplyTransfer(
        preview.satellites,
        preview.channels,
        `نقل ${selectedSatIds.size} قمر (${preview.addedChannels} قناة جديدة)`
      );
      notify(`تم نقل ${preview.addedChannels} قناة بنجاح إلى ملفك الحالي مع إمكانية التراجع.`, 'success');
    } else {
      exportAsXml(preview.satellites, preview.channels, 'EditSat_Transferred.xml');
      notify(`تم تنزيل الملف الهدف بعد إضافة ${preview.addedChannels} قناة.`, 'success');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
          <SatelliteIcon className="w-5 h-5 text-[var(--sat-primary)]" />
          نقل ونسخ الأقمار بين الملفات
        </h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Source file */}
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--sat-ink)]">1. الملف المصدر (الذي سننسخ منه)</h3>
              <p className="text-xs text-[var(--sat-ink-muted)]">
                {sourceDs ? `${sourceDs.fileName} (${sourceDs.satellites.length} قمر)` : 'اختر ملف قنوات مصدر'}
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-xl bg-[var(--sat-primary)] text-white text-xs font-bold cursor-pointer whitespace-nowrap">
              {loadingSrc ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              اختيار ملف
              <input
                type="file"
                className="hidden"
                accept=".bin,.xml,.sdx,.udf,.abs,.csv,.txt,.json,.tv,.radio,.scm,.tll,.zip,.rar,.gz"
                onChange={(e) => {
                  loadFile(e.target.files?.[0], 'source');
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          {sourceDs ? (
            <div className="divide-y divide-[var(--sat-line)] border border-[var(--sat-line)] rounded-xl max-h-64 overflow-y-auto">
              {sourceDs.satellites.map((sat) => {
                const checked = selectedSatIds.has(sat.id);
                const chCount = sourceDs.channels.filter((c) => c.satelliteId === sat.id).length;
                return (
                  <button
                    key={sat.id}
                    type="button"
                    onClick={() => toggleSat(sat.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-3 text-right cursor-pointer transition ${
                      checked ? 'bg-[var(--sat-primary-soft)]/50' : 'hover:bg-[var(--sat-surface-2)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-[var(--sat-primary)] shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-[var(--sat-ink-muted)] shrink-0" />
                      )}
                      <span className="text-sm font-semibold text-[var(--sat-ink)] truncate">{sat.name}</span>
                    </div>
                    <span className="text-xs text-[var(--sat-ink-muted)] tabular-nums shrink-0">{chCount} قناة</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--sat-line)] p-6 text-center text-xs text-[var(--sat-ink-muted)]">
              بعد رفع الملف المصدر ستظهر هنا جميع الأقمار لتحديد المطلوب نقله.
            </div>
          )}
        </div>

        {/* Target file */}
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--sat-ink)]">2. الملف الهدف (الذي سننقل إليه)</h3>
              <p className="text-xs text-[var(--sat-ink-muted)] tabular-nums">
                {useActiveAsTarget
                  ? `ملفك الحالي المفتوح (${activeSatellites.length} قمر · ${activeChannels.length} قناة)`
                  : targetDs
                  ? `${targetDs.fileName} (${targetDs.satellites.length} قمر · ${targetDs.channels.length} قناة)`
                  : 'اختر ملف هدف'}
              </p>
            </div>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-xs font-bold text-[var(--sat-ink)] cursor-pointer whitespace-nowrap">
              {loadingDst ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              رفع ملف آخر
              <input
                type="file"
                className="hidden"
                accept=".bin,.xml,.sdx,.udf,.abs,.csv,.txt,.json,.tv,.radio,.scm,.tll,.zip,.rar,.gz"
                onChange={(e) => {
                  loadFile(e.target.files?.[0], 'target');
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => setUseActiveAsTarget(true)}
            className={`w-full px-3.5 py-2.5 rounded-xl border text-xs font-semibold text-right cursor-pointer ${
              useActiveAsTarget
                ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                : 'border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-[var(--sat-ink-muted)]'
            }`}
          >
            النسخ مباشرة إلى ملفك الحالي المفتوح في المحرر
          </button>

          <label className="flex items-center gap-2 text-xs text-[var(--sat-ink)] cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={skipDuplicates}
              onChange={(e) => setSkipDuplicates(e.target.checked)}
              className="w-4 h-4 accent-[var(--sat-primary)]"
            />
            تخطّي القنوات المكررة تلقائياً أثناء النقل
          </label>
        </div>
      </div>

      {/* Preview & Apply */}
      {preview && (
        <div className="rounded-2xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)]/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold text-[var(--sat-ink)] tabular-nums">
            معاينة النقل: +{preview.addedSatellites} قمر جديد · +{preview.addedChannels} قناة مضافة · تخطّي {preview.skippedChannels} مكررة
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleApply}
              disabled={preview.addedChannels === 0}
              className="px-5 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              {useActiveAsTarget ? 'تطبيق النقل على الملف الحالي' : 'تنزيل الملف بعد النقل'}
            </button>
            <button
              type="button"
              onClick={() => exportAsXml(preview.satellites, preview.channels, 'EditSat_Transferred.xml')}
              disabled={preview.addedChannels === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-primary)] bg-[var(--sat-surface)] text-[var(--sat-primary)] text-sm font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              تنزيل XML
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
