import { Eye, FileUp, Loader2, RefreshCw, X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import {
  ENCODING_OPTIONS,
  RECEIVER_PROFILES,
  type EncodingOption,
  type EncodingPreviewItem,
  type ParsedDataset,
  type ReceiverProfileId,
} from '../types';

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
  const [previews, setPreviews] = useState<EncodingPreviewItem[] | null>(null);

  const handleOpenInspect = () => {
    const items = onInspectEncodings();
    setPreviews(items);
  };

  return (
    <div className="space-y-4">
      <div className="sat-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-lg font-extrabold">استيراد ملف القنوات</h2>
          <p className="text-xs text-[var(--sat-text-muted)] mt-0.5">
            يدعم جميع الصيغ والأرشيفات (RAR / ZIP / GZ / BIN / ABS / DB / XML / SDX / lamedb / .tv / .radio / .service / CSV / TXT / M3U / JSON).
          </p>
        </div>

        {/* Receiver & Encoding Pre-upload selectors */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold mb-1.5">نوع الريسيفر (قبل الرفع)</label>
            <select
              value={profile}
              onChange={(e) => onChangeProfile(e.target.value as ReceiverProfileId)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-semibold"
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
              value={encoding}
              onChange={(e) => {
                const next = e.target.value as EncodingOption;
                onChangeEncoding(next);
                if (currentDataset?.rawBytes) {
                  onReparseCurrent(next, profile);
                }
              }}
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-semibold"
            >
              {ENCODING_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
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
          className="border-2 border-dashed border-[var(--sat-border)] hover:border-[var(--sat-primary)] rounded-2xl p-8 text-center cursor-pointer transition bg-[var(--sat-surface-muted)]/60"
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
          <div className="w-14 h-14 rounded-2xl sat-btn-primary mx-auto flex items-center justify-center mb-3">
            {importing ? <Loader2 className="w-7 h-7 animate-spin" /> : <FileUp className="w-7 h-7" />}
          </div>
          <p className="text-sm font-extrabold">
            {importing ? 'جارٍ قراءة الملف وفحص الجداول والترميز...' : 'اضغط لاختيار ملف القنوات أو اسحبه هنا'}
          </p>
          <p className="text-xs text-[var(--sat-text-muted)] mt-1">
            يقبل أي امتداد دون قيود ويحافظ على الترتيب واللغة الأصلية.
          </p>
        </div>

        {/* Current file actions & Encoding Inspector */}
        {currentDataset && (
          <div className="rounded-2xl sat-surface-muted p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-[var(--sat-text-muted)]">الملف المفتوح حالياً</p>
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
                    onClick={handleOpenInspect}
                    className="min-h-[40px] px-3.5 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Eye className="w-4 h-4" />
                    <span>فحص ومعاينة الترميزات</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onReparseCurrent(encoding, profile)}
                    className="min-h-[40px] px-3.5 rounded-xl sat-card text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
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

      {/* Encoding Preview Modal */}
      {previews && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-xl sat-card rounded-3xl p-5 sm:p-6 shadow-xl my-auto space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold">معاينة ترميزات اللغة</h3>
                <p className="text-xs text-[var(--sat-text-muted)]">
                  اختر الترميز الذي يعرض أسماء القنوات العربية بشكل واضح وسليم:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviews(null)}
                className="p-2 rounded-xl hover:bg-[var(--sat-surface-muted)]"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 max-h-[60vh] overflow-y-auto pl-1">
              {previews.map((item) => (
                <div
                  key={item.encoding}
                  className="rounded-2xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-extrabold">{item.label}</p>
                      <p className="text-xs text-[var(--sat-text-muted)] tabular-nums">
                        قنوات مكتشفة: {item.totalFound} · عربية: {item.arabicCount}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeEncoding(item.encoding);
                        onReparseCurrent(item.encoding, profile);
                        setPreviews(null);
                      }}
                      className="min-h-[38px] px-4 rounded-xl sat-btn-primary text-xs font-bold"
                    >
                      اعتماد هذا الترميز
                    </button>
                  </div>
                  {item.sampleNames.length > 0 ? (
                    <div className="text-xs text-[var(--sat-text)] flex flex-wrap gap-x-3 gap-y-1 pt-1 border-t border-[var(--sat-border)]">
                      {item.sampleNames.map((sn, i) => (
                        <span key={i} className="font-semibold">
                          {sn}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--sat-text-muted)]">لا توجد عينات واضحة بهذا الترميز.</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
