import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Download,
  Loader2,
  Upload,
} from 'lucide-react';
import type {
  Channel,
  ConversionReport,
  ConvertibleFormat,
  ParsedDataset,
  Satellite,
} from '../types';
import { convertAndDownloadDataset } from '../lib/receiverExporter';
import { parseReceiverFile } from '../lib/receiverParser';

interface ConverterViewProps {
  activeDataset: ParsedDataset | null;
  activeSatellites: Satellite[];
  activeChannels: Channel[];
  developerName: string;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const SUPPORTED_TARGETS: Array<{
  id: ConvertibleFormat;
  label: string;
  ext: string;
  note: string;
}> = [
  { id: 'original', label: 'نفس الصيغة الأصلية (حفظ آمن)', ext: 'BIN / XML / ...', note: 'يُعدّل الأسماء داخل الملف الثنائي الأصلي دون المساس ببقية البايتات.' },
  { id: 'xml', label: 'EditSat / Receiver XML', ext: '.xml', note: 'يحفظ كل الأقمار والترددات والجودة والفئة والمفضلة والقفل وSID.' },
  { id: 'csv', label: 'جدول إكسل CSV (UTF-8)', ext: '.csv', note: 'مناسب للطباعة والمراجعة السريعة أو التحرير في Excel.' },
  { id: 'json', label: 'بيانات JSON كاملة', ext: '.json', note: 'يحفظ كامل بيانات القنوات والأقمار كنسخة احتياطية.' },
  { id: 'txt', label: 'قائمة نصية منظمة', ext: '.txt', note: 'للعرض والأرشفة فقط (ليست للتمرير المباشر للريسيفر).' },
  { id: 'm3u', label: 'فهرس M3U', ext: '.m3u', note: 'فهرس منظم بالمجموعات والأقمار (بدون روابط بث).' },
  { id: 'enigma2_tv', label: 'Enigma2 Bouquet', ext: '.tv', note: 'باقة userbouquet جاهزة لرفعها إلى /etc/enigma2/.' },
  { id: 'enigma2_lamedb', label: 'Enigma2 lamedb', ext: 'lamedb', note: 'جدول الترددات والخدمات بصيغة eDVB services /4/.' },
  { id: 'samsung_xml', label: 'Samsung Smart TV XML', ext: '.xml', note: 'متوافق مع قوائم شاشات سامسونج المستخرجة بصيغة XML.' },
  { id: 'lg_xml', label: 'LG Smart TV GlobalClone', ext: '.tll', note: 'هيكل TLLDATA XML المتوافق مع شاشات LG webOS.' },
  { id: 'lg_json', label: 'LG webOS JSON', ext: '.json', note: 'قائمة مهيكلة لأنظمة LG الحديثة.' },
  { id: 'sony_sdb_xml', label: 'Sony BRAVIA sdb.xml', ext: 'sdb.xml', note: 'قائمة قنوات سوني أندرويد/جوجل تي في.' },
];

export const ConverterView: React.FC<ConverterViewProps> = ({
  activeDataset,
  activeSatellites,
  activeChannels,
  developerName,
  notify,
}) => {
  const [localDataset, setLocalDataset] = useState<ParsedDataset | null>(null);
  const [loading, setLoading] = useState(false);
  const [target, setTarget] = useState<ConvertibleFormat>('xml');
  const [report, setReport] = useState<ConversionReport | null>(null);

  const effectiveDataset = localDataset || activeDataset;
  const effectiveSats = localDataset ? localDataset.satellites : activeSatellites;
  const effectiveChannels = localDataset ? localDataset.channels : activeChannels;

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setReport(null);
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
      setLocalDataset(ds);
      notify(`تم التعرف تلقائياً على الصيغة: ${ds.detectedFormat} (${ds.channels.length} قناة).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر قراءة الملف.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleConvert = () => {
    if (effectiveChannels.length === 0) {
      notify('ارفع ملفاً أو افتح ملفاً في المحرر أولاً.', 'info');
      return;
    }
    const res = convertAndDownloadDataset(effectiveDataset, effectiveSats, effectiveChannels, target);
    setReport(res);
    notify('تم التحويل وتنزيل الملف الجديد بنجاح دون المساس بالملف الأصلي.', 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[var(--sat-ink)] flex items-center gap-2">
            <ArrowLeftRight className="w-5 h-5 text-[var(--sat-primary)]" />
            تحويل صيغ الملفات (تحويل حقيقي وموثوق)
          </h2>

        </div>
        <label className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm font-semibold text-[var(--sat-ink)] hover:border-[var(--sat-primary)] cursor-pointer whitespace-nowrap">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4 text-[var(--sat-primary)]" />}
          رفع ملف آخر للتحويل
          <input
            type="file"
            className="hidden"
            accept=".bin,.xml,.sdx,.udf,.abs,.csv,.txt,.m3u,.json,.tv,.radio,.scm,.tll,.zip,.rar,.gz"
            onChange={(e) => {
              handleUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {/* Source Info */}
      <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-[var(--sat-ink-muted)]">الملف المصدر (لن يتم إتلافه أو تعديله)</div>
          <div className="text-sm font-bold text-[var(--sat-ink)] mt-0.5 tabular-nums">
            {effectiveDataset ? effectiveDataset.fileName : effectiveChannels.length > 0 ? 'ملف مساحة العمل الحالية' : 'لم يُحدد ملف بعد'}
          </div>
          {effectiveChannels.length > 0 && (
            <div className="text-xs text-[var(--sat-ink-muted)] mt-0.5 tabular-nums">
              الصيغة المكتشفة: {effectiveDataset?.detectedFormat || 'مساحة العمل'} · {effectiveChannels.length} قناة · {effectiveSats.length} قمر
            </div>
          )}
        </div>
        {localDataset && (
          <button
            type="button"
            onClick={() => {
              setLocalDataset(null);
              setReport(null);
            }}
            className="text-xs font-semibold text-[var(--sat-primary)] cursor-pointer"
          >
            استخدام الملف المفتوح في المحرر
          </button>
        )}
      </div>

      {/* Target format grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {SUPPORTED_TARGETS.map((item) => {
          const active = target === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTarget(item.id)}
              className={`rounded-2xl border p-4 text-right transition cursor-pointer ${
                active
                  ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/50'
                  : 'border-[var(--sat-line)] bg-[var(--sat-surface)] hover:border-[var(--sat-primary)]/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[var(--sat-ink)]">{item.label}</span>
                <span dir="ltr" className="text-xs font-mono-data text-[var(--sat-primary)] shrink-0">
                  {item.ext}
                </span>
              </div>
              <p className="text-xs text-[var(--sat-ink-muted)] mt-1.5 leading-relaxed">{item.note}</p>
            </button>
          );
        })}
      </div>

      {/* Convert CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4">
        <div className="text-xs text-[var(--sat-ink-muted)] leading-relaxed max-w-xl">
          لا يدّعي المحوّل تحويل الملفات الثنائية المشفرة لرسيفرات مختلفة إلى .bin متوافق بالكامل دون ملف مطابق — للتحويل الآمن بين المعالجات استخدم XML أو ملف نفس الموديل.
        </div>
        <button
          type="button"
          onClick={handleConvert}
          disabled={effectiveChannels.length === 0}
          className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold hover:opacity-90 disabled:opacity-40 cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          تحويل وتنزيل الآن
        </button>
      </div>

      {/* Honest Report */}
      {report && (
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            تقرير التحويل — تم تصدير {report.exportedCount} قناة في {report.satellitesCount} قمر
          </div>
          <div className="text-xs text-[var(--sat-ink)]">
            <span className="font-semibold">الحقول المحوّلة:</span> {report.convertedFields.join(' · ')}
          </div>
          {report.unconvertedWarnings.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-[var(--sat-line)]">
              {report.unconvertedWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2 text-xs text-[var(--sat-accent)]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
