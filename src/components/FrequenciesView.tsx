import { Calendar, Check, Copy, ExternalLink, Loader2, Plus, Radio, Search, StopCircle, Tv } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { sanitizeExternalUrl } from '../lib/utils';
import type { FrequencyItem } from '../types';

interface FrequenciesViewProps {
  onAddChannel: (item: FrequencyItem) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const SATELLITE_FILTERS = [
  'الكل',
  'نايل سات 7°W',
  'بدر 26°E',
  'سهيل سات 25.5°E',
  'هوت بيرد 13°E',
  'أموس 4°W',
  'ياه سات 52.5°E',
  'تركسات 42°E',
];

const QUICK_CHANNELS = [
  'الجزائرية الأرضية',
  'MBC مصر',
  'ON Sport',
  'الجزيرة',
  'DMC',
  'سبيستون',
  'روتانا سينما',
  'الأهلي',
];

export const FrequenciesView: React.FC<FrequenciesViewProps> = ({
  onAddChannel,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [satellite, setSatellite] = useState('الكل');
  const [results, setResults] = useState<FrequencyItem[]>([]);
  const [directLinks, setDirectLinks] = useState<Array<{ title: string; url: string }>>([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<number | null>(null);
  const lastAutoQueryRef = useRef<string>('');

  const CACHE_PREFIX = 'satnexus_freq_cache_';
  const CACHE_TTL = 30 * 60 * 1000;

  const readCache = (key: string): { items: FrequencyItem[]; directLinks: Array<{ title: string; url: string }>; notice?: string } | null => {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        ts: number;
        items: FrequencyItem[];
        directLinks: Array<{ title: string; url: string }>;
        notice?: string;
      };
      if (Date.now() - parsed.ts > CACHE_TTL) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const writeCache = (
    key: string,
    items: FrequencyItem[],
    links: Array<{ title: string; url: string }>,
    msg: string
  ) => {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), items, directLinks: links, notice: msg }));
    } catch {
      // ignore storage quota errors
    }
  };

  const runSearch = async (searchText: string, chosenSat = satellite, silentValidation = false) => {
    const q = searchText.trim();
    if (q.length < 2) {
      if (!silentValidation) onToast('اكتب اسم القناة (حرفين على الأقل).', 'info');
      return;
    }
    const cacheKey = `${chosenSat}::${q.toLowerCase()}`;
    lastAutoQueryRef.current = cacheKey;
    const cached = readCache(cacheKey);
    if (cached && cached.items.length > 0) {
      setError('');
      setResults(cached.items);
      setDirectLinks(cached.directLinks || []);
      setNotice(cached.notice || '');
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const timeoutId = window.setTimeout(() => ctrl.abort('TIMEOUT'), 20000);
    setLoading(true);
    setError('');
    setNotice('');

    try {
      const res = await fetch('/api/ai/frequency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, satellite: chosenSat }),
        signal: ctrl.signal,
      });
      const rawText = await res.text();
      let data: {
        error?: string;
        items?: FrequencyItem[];
        directLinks?: Array<{ title: string; url: string }>;
        notice?: string;
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }
      if (!res.ok) {
        setError(data?.error || 'تعذّر جلب التردد الآن. حاول مرة أخرى.');
        return;
      }
      const nextItems = Array.isArray(data?.items) ? data.items : [];
      const nextLinks = Array.isArray(data?.directLinks) ? data.directLinks : [];
      const nextNotice = typeof data?.notice === 'string' ? data.notice : '';
      setResults(nextItems);
      setDirectLinks(nextLinks);
      setNotice(nextNotice);
      if (nextItems.length > 0) {
        writeCache(cacheKey, nextItems, nextLinks, nextNotice);
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        if (ctrl.signal.reason === 'TIMEOUT') {
          setError('استغرق البحث وقتاً أطول من المعتاد. اضغط بحث مرة أخرى.');
        }
      } else {
        setError('تعذّر الاتصال بالخادم حالياً. تأكد من الإنترنت وحاول مرة أخرى.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
      abortRef.current = null;
    }
  };

  // Automatic debounced search as the user types a channel name
  useEffect(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const q = query.trim();
    if (q.length < 2) {
      return;
    }
    const cacheKey = `${satellite}::${q.toLowerCase()}`;
    if (lastAutoQueryRef.current === cacheKey) return;

    debounceRef.current = window.setTimeout(() => {
      runSearch(q, satellite, true);
    }, 700);

    return () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, satellite]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    runSearch(query, satellite, false);
  };

  const handleCopyFrequency = async (item: FrequencyItem) => {
    const text = `${item.channelName} | ${item.satellite} | ${item.frequency} ${item.polar} ${item.symbolRate}${item.fec ? ` FEC ${item.fec}` : ''}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 1600);
      onToast('تم نسخ التردد.', 'success');
    } catch {
      onToast('تعذّر النسخ تلقائياً.', 'error');
    }
  };

  const handleAdd = (item: FrequencyItem) => {
    onAddChannel(item);
    setAddedIds((prev) => new Set(prev).add(item.id));
  };

  return (
    <div className="space-y-5">
      <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="text-lg font-extrabold">تردد القنوات</h2>
          <p className="text-xs text-[var(--sat-text-muted)] mt-0.5">
            اكتب اسم القناة فقط ليتم البحث تلقائياً وجلب التردد والاستقطاب ومعدل الترميز مباشرة، مع إمكانية إضافتها لقائمتك بضغطة واحدة.
          </p>
        </div>

        {/* Satellite filter chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {SATELLITE_FILTERS.map((sat) => (
            <button
              key={sat}
              type="button"
              onClick={() => setSatellite(sat)}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                satellite === sat
                  ? 'sat-btn-primary'
                  : 'sat-surface-muted text-[var(--sat-text-muted)] hover:text-[var(--sat-text)]'
              }`}
            >
              {sat}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--sat-text-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="اكتب اسم القناة (مثال: MBC مصر، الجزيرة، الجزائرية الأرضية)..."
              className="w-full min-h-[46px] pr-10 pl-3.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
            />
          </div>
          {loading ? (
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setLoading(false);
              }}
              className="min-h-[46px] px-5 rounded-xl sat-btn-danger text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0"
            >
              <StopCircle className="w-4 h-4" />
              <span>إلغاء</span>
            </button>
          ) : (
            <button
              type="submit"
              className="min-h-[46px] px-5 rounded-xl sat-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0"
            >
              <Search className="w-4 h-4" />
              <span>جلب التردد</span>
            </button>
          )}
        </form>

        {/* Quick 1-tap channel shortcuts */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[11px] font-semibold text-[var(--sat-text-muted)] ml-1">قنوات شائعة:</span>
          {QUICK_CHANNELS.map((ch) => (
            <button
              key={ch}
              type="button"
              disabled={loading}
              onClick={() => {
                if (debounceRef.current) {
                  window.clearTimeout(debounceRef.current);
                  debounceRef.current = null;
                }
                setQuery(ch);
                runSearch(ch, satellite, false);
              }}
              className="min-h-[30px] px-2.5 rounded-lg sat-btn-soft-primary text-[11px] font-bold disabled:opacity-50"
            >
              {ch}
            </button>
          ))}
        </div>

        {loading && (
          <div className="flex items-center gap-2.5 text-xs font-bold sat-text-primary">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>جارٍ جلب تردد القناة تلقائياً...</span>
          </div>
        )}

        {notice && (
          <div className="rounded-xl bg-[var(--sat-primary-soft)] border border-[var(--sat-primary)]/20 px-3.5 py-2.5 text-xs font-semibold sat-text-primary leading-relaxed break-words">
            {notice}
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-[var(--sat-danger-soft)] border border-[var(--sat-danger)]/25 px-3.5 py-2.5 text-xs font-semibold sat-text-danger leading-relaxed break-words">
            {error}
          </div>
        )}
      </div>

      {/* Direct Frequency Cards */}
      {results.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold">الترددات المستخرجة ({results.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((item) => {
              const isAdded = addedIds.has(item.id);
              return (
                <div key={item.id} className="sat-card sat-card-interactive rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {item.type === 'radio' ? (
                          <Radio className="w-4 h-4 sat-text-accent shrink-0" />
                        ) : (
                          <Tv className="w-4 h-4 sat-text-primary shrink-0" />
                        )}
                        <h4 className="font-extrabold text-sm truncate">{item.channelName}</h4>
                      </div>
                      <p className="text-xs font-semibold text-[var(--sat-text-muted)] mt-1 flex flex-wrap items-center gap-1.5">
                        <span>{item.satellite}</span>
                        {item.updatedAt && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {item.updatedAt}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.quality && (
                        <span className="px-2 py-0.5 rounded-lg sat-btn-soft-primary text-[10px] font-extrabold font-mono-data">
                          {item.quality}
                        </span>
                      )}
                      {item.encryption && (
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold ${
                            /مفتوح|fta/i.test(item.encryption)
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'sat-btn-soft-accent'
                          }`}
                        >
                          {item.encryption}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Transponder parameters grid */}
                  <div className="grid grid-cols-4 gap-2 rounded-xl sat-surface-muted p-3 text-center">
                    <div>
                      <div className="text-[10px] font-semibold text-[var(--sat-text-muted)]">التردد</div>
                      <div dir="ltr" className="text-sm font-extrabold font-mono-data sat-text-primary mt-0.5">
                        {item.frequency}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-[var(--sat-text-muted)]">الاستقطاب</div>
                      <div dir="ltr" className="text-sm font-extrabold font-mono-data mt-0.5">
                        {item.polar}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-[var(--sat-text-muted)]">الترميز</div>
                      <div dir="ltr" className="text-sm font-extrabold font-mono-data mt-0.5">
                        {item.symbolRate}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-[var(--sat-text-muted)]">FEC</div>
                      <div dir="ltr" className="text-sm font-extrabold font-mono-data mt-0.5">
                        {item.fec || '5/6'}
                      </div>
                    </div>
                  </div>

                  {item.notes && (
                    <p className="text-xs text-[var(--sat-text-muted)] leading-relaxed">{item.notes}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleCopyFrequency(item)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface)] hover:bg-[var(--sat-surface-muted)] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === item.id ? 'تم النسخ' : 'نسخ التردد'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isAdded}
                      onClick={() => handleAdd(item)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl sat-btn-primary text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{isAdded ? 'تمت الإضافة' : 'إضافة للقائمة'}</span>
                    </button>
                  </div>

                  {sanitizeExternalUrl(item.sourceUrl) && (
                    <div className="flex justify-end pt-1 border-t border-[var(--sat-border)]">
                      <a
                        href={sanitizeExternalUrl(item.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold sat-text-primary inline-flex items-center gap-1 hover:underline"
                      >
                        <span className="truncate max-w-[180px]">{item.sourceName || 'المصدر'}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Secondary verification links */}
      {directLinks.filter((l) => Boolean(sanitizeExternalUrl(l.url))).length > 0 && (
        <div className="sat-card rounded-2xl p-4 space-y-2.5">
          <h3 className="text-xs font-extrabold text-[var(--sat-text-muted)]">
            مراجع إضافية للتحقق من آخر تحديث للتردد
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {directLinks
              .map((lnk) => ({ ...lnk, safeUrl: sanitizeExternalUrl(lnk.url) }))
              .filter((lnk) => Boolean(lnk.safeUrl))
              .map((lnk, idx) => (
              <a
                key={`${lnk.safeUrl}-${idx}`}
                href={lnk.safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 py-2 rounded-xl sat-surface-muted hover:bg-[var(--sat-primary-soft)] border border-[var(--sat-border)] flex items-center justify-between gap-2 text-xs font-bold transition"
              >
                <span className="truncate">{lnk.title}</span>
                <ExternalLink className="w-3.5 h-3.5 sat-text-primary shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
