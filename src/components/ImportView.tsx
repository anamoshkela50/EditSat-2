import { CheckCircle2, Eye, FileUp, Loader2, RefreshCw } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  ENCODING_OPTIONS,
  RECEIVER_PROFILES,
  type EncodingOption,
  type ParsedDataset,
  type ReceiverProfileId,
} from '../types';
import type { EncodingPreviewItem } from '../types';

interface ImportViewProps {
  profile: ReceiverProfileId;
  encoding: EncodingOption;
  currentDataset: ParsedDataset | null;
  importing: boolean;
  onChangeProfile: (p: ReceiverProfileId) => void;
  onChangeEncoding: (e: EncodingOption) => void;
  onFileSelected: (file: File) => void;
  onReparseCurrent: (encoding: EncodingOption, profile: ReceiverProfileId) => void;
  onInspectEncodings: () => EncodingPreviewItem[];
}

export const ImportView: React.FC<ImportViewProps> = ({
  profile,
  encoding,
  currentDataset,
  importing,
  onChangeProfile,
  onChangeEncoding,
  onFileSelected,
  onReparseCurrent,
  onInspectEncodings,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [inspectTick, setInspectTick] = useState(0);

  const [previews, setPreviews] = useState<EncodingPreviewItem[]>([]);
  const [inspecting, setInspecting] = useState(false);

  const rawBytes = currentDataset?.rawBytes;
  const activeEnc = currentDataset?.encodingUsed;

  // Automatically inspect encodings asynchronously whenever a file is loaded so UI stays fluid
  useEffect(() => {
    if (!rawBytes) {
      setPreviews([]);
      setInspecting(false);
      return;
    }
    let cancelled = false;
    setInspecting(true);
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const list = onInspectEncodings();
        const sorted = activeEnc
          ? [...list].sort((a, b) => {
              if (a.encoding === activeEnc && b.encoding !== activeEnc) return -1;
              if (b.encoding === activeEnc && a.encoding !== activeEnc) return 1;
              return b.readabilityScore - a.readabilityScore;
            })
          : list;
        if (!cancelled) setPreviews(sorted);
      } finally {
        if (!cancelled) setInspecting(false);
      }
    }, 16);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rawBytes, activeEnc, inspectTick, onInspectEncodings]);

  const effectiveSelectEncoding: EncodingOption =
    encoding === 'auto' && currentDataset?.encodingUsed
      ? currentDataset.encodingUsed
      : encoding;

  return (
    <div className="space-y-4">
      <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-extrabold">استيراد ملف القنوات</h2>
          {currentDataset && (
            <span className="text-xs font-bold text-[var(--sat-primary)] bg-[var(--sat-primary-soft)] px-2.5 py-1 rounded-lg">
              الترميز الحالي: {currentDataset.encodingUsed}
            </span>
          )}
        </div>

        {/* Receiver & Encoding Pre-upload selectors */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold mb-1.5">نوع الريسيفر (قبل الرفع)</label>
            <select
              value={profile}
              onChange={(e) => onChangeProfile(e.target.value as ReceiverProfileId)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-semibold"
            >
              {RECEIVER_PROFILES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} — {p.hint}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1.5">ترميز اللغة العربية</label>
            <select
              value={effectiveSelectEncoding}
              onChange={(e) => {
                const next = e.target.value as EncodingOption;
                onChangeEncoding(next);
                if (currentDataset?.rawBytes) {
                  onReparseCurrent(next, profile);
                }
              }}
              className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-semibold"
            >
              {ENCODING_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                  {currentDataset?.encodingUsed === o.id ? ' (الحالي للملف)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Drop/Upload Area */}
        <div
          onClick={() => !importing && fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f && !importing) onFileSelected(f);
          }}
          className="border-2 border-dashed border-[var(--sat-border)] hover:border-[var(--sat-primary)] rounded-2xl p-6 text-center cursor-pointer transition bg-[var(--sat-surface-muted)]/60"
        >
          <input
            ref={fileRef}
            type="file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onFileSelected(f);
              e.target.value = '';
            }}
            className="hidden"
          />
          <div className="w-12 h-12 rounded-2xl sat-btn-primary mx-auto flex items-center justify-center mb-2.5">
            {importing ? <Loader2 className="w-6 h-6 animate-spin" /> : <FileUp className="w-6 h-6" />}
          </div>
          <p className="text-sm font-extrabold">
            {importing ? 'جارٍ قراءة الملف...' : 'اضغط لاختيار ملف القنوات أو اسحبه هنا'}
          </p>
        </div>

        {/* Current file summary */}
        {currentDataset && (
          <div className="rounded-2xl sat-surface-muted p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-[var(--sat-text-muted)]">الملف المفتوح حالياً</p>
                <p dir="ltr" className="text-sm font-extrabold truncate text-right">
                  {currentDataset.archiveSourceName || currentDataset.fileName}
                </p>
                <p className="text-xs text-[var(--sat-text-muted)] mt-0.5 flex flex-wrap items-center gap-2">
                  <span>{currentDataset.detectedFormat}</span>
                  <span>·</span>
                  <span>الترميز: {currentDataset.encodingUsed}</span>
                  <span>·</span>
                  <span className="tabular-nums">{currentDataset.satellites.length} قمر</span>
                  <span>·</span>
                  <span className="tabular-nums">{currentDataset.channels.length} قناة</span>
                </p>
              </div>
              {currentDataset.rawBytes && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setInspectTick((t) => t + 1)}
                    className="min-h-[38px] px-3 rounded-xl sat-card text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 sat-text-primary" />
                    <span>تحديث المعاينة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onReparseCurrent(effectiveSelectEncoding, profile)}
                    className="min-h-[38px] px-3 rounded-xl sat-card text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>إعادة قراءة</span>
                  </button>
                </div>
              )}
            </div>

            {currentDataset.warnings.length > 0 && (
              <div className="space-y-1.5">
                {currentDataset.warnings.map((w, i) => (
                  <p
                    key={i}
                    className="text-xs font-semibold rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-3 py-2 leading-relaxed"
                  >
                    {w}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Inline Encoding Preview (ALWAYS visible by default when a file is loaded) */}
      {currentDataset?.rawBytes && (inspecting || previews.length > 0) && (
        <div className="sat-card rounded-2xl p-4 space-y-3 border border-[var(--sat-primary)]/25">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold flex items-center gap-1.5">
                {inspecting ? (
                  <Loader2 className="w-4 h-4 sat-text-primary animate-spin" />
                ) : (
                  <Eye className="w-4 h-4 sat-text-primary" />
                )}
                <span>فحص ومعاينة الترميزات</span>
              </h3>
              <p className="text-xs text-[var(--sat-text-muted)]">
                {inspecting
                  ? 'جارٍ فحص الترميزات بسرعة...'
                  : 'تم اختيار ترميز الملف تلقائياً — ويمكنك التبديل لأي ترميز آخر بضغطة واحدة.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {previews.map((item) => {
              const isCurrent = item.encoding === currentDataset.encodingUsed;
              return (
                <div
                  key={item.encoding}
                  className={`rounded-2xl border p-3 space-y-2 transition ${
                    isCurrent
                      ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)]/50 shadow-xs'
                      : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs sm:text-sm font-extrabold truncate">{item.label}</p>
                        {isCurrent && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 px-2 py-0.5 rounded-full whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>الحالي</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--sat-text-muted)] tabular-nums">
                        قنوات: {item.totalFound} · عربية: {item.arabicCount}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() => {
                        onChangeEncoding(item.encoding);
                        onReparseCurrent(item.encoding, profile);
                      }}
                      className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
                        isCurrent
                          ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 cursor-default'
                          : 'sat-btn-primary'
                      }`}
                    >
                      {isCurrent ? 'مُفعّل' : 'اعتماد'}
                    </button>
                  </div>
                  {item.sampleNames.length > 0 ? (
                    <div className="text-xs text-[var(--sat-text)] flex flex-wrap gap-x-2.5 gap-y-1 pt-1.5 border-t border-[var(--sat-border)]">
                      {item.sampleNames.slice(0, 6).map((sn, i) => (
                        <span key={i} className="font-semibold">
                          {sn}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--sat-text-muted)] pt-1 border-t border-[var(--sat-border)]">
                      لا توجد عينات واضحة بهذا الترميز.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
