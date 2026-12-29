import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  GitMerge,
  Loader2,
  Plus,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Channel, ParsedDataset, Satellite } from '../types';
import { parseReceiverFile } from '../lib/receiverParser';
import { mergeDatasets } from '../lib/channelOps';
import { exportAsXml } from '../lib/receiverExporter';

interface MergeSourceItem {
  id: string;
  dataset: ParsedDataset;
  selectedSatIds: Set<string>;
}

interface MergeFilesViewProps {
  activeDataset: ParsedDataset | null;
  activeSatellites: Satellite[];
  activeChannels: Channel[];
  developerName: string;
  onApplyMerged: (satellites: Satellite[], channels: Channel[], fileName: string, label: string) => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const MergeFilesView: React.FC<MergeFilesViewProps> = ({
  activeDataset,
  activeSatellites,
  activeChannels,
  developerName,
  onApplyMerged,
  notify,
}) => {
  const [sources, setSources] = useState<MergeSourceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [policy, setPolicy] = useState<'keep_best' | 'keep_first' | 'keep_all'>('keep_best');

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setLoading(true);
    try {
      const added: MergeSourceItem[] = [];
      for (const file of Array.from(fileList)) {
        const ds = await parseReceiverFile(file, {
          profile: 'auto',
          encoding: 'auto',
          developerName,
          developerChannelName: developerName,
          autoAddDevChannel: false,
          preserveOriginalStrictly: true,
        });
        if (ds.channels.length === 0) {
          notify(`الملف ${file.name} لا يحتوي على قنوات قابلة للقراءة.`, 'error');
          continue;
        }
        added.push({
          id: `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          dataset: ds,
          selectedSatIds: new Set(ds.satellites.map((s) => s.id)),
        });
      }
      if (added.length > 0) {
        setSources((prev) => [...prev, ...added]);
        notify(`تمت إضافة ${added.length} ملف للدمج بنفس ترتيبه الأصلي.`, 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر قراءة الملف.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const addActiveWorkspace = () => {
    if (activeChannels.length === 0) {
      notify('مساحة العمل الحالية فارغة.', 'info');
      return;
    }
    const ds: ParsedDataset = activeDataset
      ? { ...activeDataset, satellites: activeSatellites, channels: activeChannels }
      : {
          fileName: 'الملف_الحالي.xml',
          fileExtension: 'xml',
          profileUsed: 'auto',
          detectedFormat: 'مساحة العمل الحالية',
          encodingUsed: 'utf-8',
          satellites: activeSatellites,
          channels: activeChannels,
          warnings: [],
        };
    setSources((prev) => [
      ...prev,
      {
        id: `src_active_${Date.now().toString(36)}`,
        dataset: ds,
        selectedSatIds: new Set(ds.satellites.map((s) => s.id)),
      },
    ]);
    notify('تمت إضافة الملف الحالي إلى قائمة الدمج.', 'success');
  };

  const toggleSat = (sourceId: string, satId: string) => {
    setSources((prev) =>
      prev.map((item) => {
        if (item.id !== sourceId) return item;
        const next = new Set(item.selectedSatIds);
        if (next.has(satId)) next.delete(satId);
        else next.add(satId);
        return { ...item, selectedSatIds: next };
      })
    );
  };

  const removeSource = (sourceId: string) => {
    setSources((prev) => prev.filter((s) => s.id !== sourceId));
  };

  const preview = useMemo(() => {
    if (sources.length < 1) return null;
    return mergeDatasets(
      sources.map((s) => ({ dataset: s.dataset, selectedSatelliteIds: s.selectedSatIds })),
      policy
    );
  }, [sources, policy]);

  const handleApplyToWorkspace = () => {
    if (!preview || preview.channels.length === 0) return;
    onApplyMerged(
      preview.satellites,
      preview.channels,
      `merged_${sources.length}_files.xml`,
      `دمج ${sources.length} ملفات (${preview.mergedCount} قناة، تخطي ${preview.skippedDuplicates} مكرر)`
    );
    notify(`تم دمج الملفات داخل مساحة العمل (${preview.mergedCount} قناة في ${preview.satellites.length} قمر).`, 'success');
  };

  const handleDirectDownload = () => {
    if (!preview || preview.channels.length === 0) return;
    exportAsXml(preview.satellites, preview.channels, `EditSat_Merged_${Date.now().toString(36)}.xml`);
    notify('تم تنزيل الملف المدمج بصيغة XML متوافقة.', 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
            <GitMerge className="w-5 h-5 text-[var(--sat-primary)]" />
            دمج ملفات القنوات
          </h2>

        </div>
        <div className="flex flex-wrap gap-2">
          {activeChannels.length > 0 && (
            <button
              type="button"
              onClick={addActiveWorkspace}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm font-semibold text-[var(--sat-ink)] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-[var(--sat-primary)]" />
              إضافة الملف الحالي
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold hover:opacity-90 cursor-pointer whitespace-nowrap">
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            رفع ملفات للدمج
            <input
              type="file"
              multiple
              className="hidden"
              accept=".bin,.xml,.sdx,.udf,.abs,.csv,.txt,.m3u,.json,.tv,.radio,.scm,.tll,.zip,.rar,.gz"
              onChange={(e) => {
                handleUploadFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {/* Duplicate Policy */}
      <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4">
        <div className="text-xs font-bold text-[var(--sat-ink-muted)] mb-2">أسلوب التعامل مع القنوات المكررة أثناء الدمج</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { id: 'keep_best' as const, label: 'الإبقاء على الأعلى جودة وبيانات' },
            { id: 'keep_first' as const, label: 'الإبقاء على النسخة الأولى' },
            { id: 'keep_all' as const, label: 'إبقاء جميع النسخ دون حذف' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPolicy(opt.id)}
              className={`px-3 py-2.5 min-h-[42px] rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer transition ${
                policy === opt.id
                  ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                  : 'border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-[var(--sat-ink-muted)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Uploaded Sources */}
      {sources.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--sat-line)] bg-[var(--sat-surface)] p-10 text-center space-y-2">
          <GitMerge className="w-8 h-8 text-[var(--sat-ink-muted)] mx-auto" />
          <p className="text-sm font-semibold text-[var(--sat-ink)]">ابدأ برفع ملفين أو أكثر للدمج</p>
          <p className="text-xs text-[var(--sat-ink-muted)]">يدعم ملفات XML / BIN / SDX / CSV / JSON / Enigma2 / Smart TV (.scm / .tll / sdb.xml) والأرشيفات المضغوطة.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {sources.map((src, idx) => (
            <div key={src.id} className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] overflow-hidden">
              <div className="px-4 py-3 bg-[var(--sat-surface-2)] border-b border-[var(--sat-line)] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[var(--sat-ink)] truncate">
                    ملف {idx + 1}: {src.dataset.fileName}
                  </div>
                  <div className="text-xs text-[var(--sat-ink-muted)] tabular-nums">
                    {src.dataset.detectedFormat} · {src.dataset.channels.length} قناة · {src.dataset.satellites.length} قمر
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removeSource(src.id)}
                  className="p-2 rounded-lg text-[var(--sat-danger)] hover:bg-[var(--sat-danger)]/10 cursor-pointer shrink-0"
                  aria-label="إزالة الملف"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="divide-y divide-[var(--sat-line)] max-h-56 overflow-y-auto">
                {src.dataset.satellites.map((sat) => {
                  const checked = src.selectedSatIds.has(sat.id);
                  const count = src.dataset.channels.filter((c) => c.satelliteId === sat.id).length;
                  return (
                    <button
                      key={sat.id}
                      type="button"
                      onClick={() => toggleSat(src.id, sat.id)}
                      className="w-full flex items-center justify-between px-4 py-2.5 text-right hover:bg-[var(--sat-surface-2)]/60 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-[var(--sat-primary)] shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-[var(--sat-ink-muted)] shrink-0" />
                        )}
                        <span className="text-sm font-medium text-[var(--sat-ink)] truncate">{sat.name}</span>
                      </div>
                      <span className="text-xs text-[var(--sat-ink-muted)] tabular-nums shrink-0">{count} قناة</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview & Actions */}
      {preview && sources.length >= 1 && (
        <div className="rounded-2xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)]/40 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5 tabular-nums">
            <div className="text-sm font-bold text-[var(--sat-ink)]">
              معاينة نتيجة الدمج: {preview.mergedCount} قناة · {preview.satellites.length} قمر
            </div>
            <div className="text-xs text-[var(--sat-ink-muted)]">
              {preview.skippedDuplicates > 0
                ? `تم تخطي/دمج ${preview.skippedDuplicates} قناة مكررة حسب السياسة المختارة.`
                : 'لا توجد قنوات مكررة متعارضة بين الملفات المحددة.'}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleApplyToWorkspace}
              disabled={preview.mergedCount === 0}
              className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              فتح النتيجة في المحرر
            </button>
            <button
              type="button"
              onClick={handleDirectDownload}
              disabled={preview.mergedCount === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-primary)] bg-[var(--sat-surface)] text-[var(--sat-primary)] text-sm font-bold cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              تنزيل الملف المدمج
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
