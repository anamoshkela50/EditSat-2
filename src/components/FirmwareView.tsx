import { Calendar, ExternalLink, Loader2, Pin, PinOff, Search, StopCircle } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { BUILTIN_FIRMWARE_CATALOG } from '../lib/offlineCatalog';
import { sanitizeExternalUrl } from '../lib/utils';
import type { FirmwareItem, SearchSourceType } from '../types';

interface FirmwareViewProps {
  pinnedItems: FirmwareItem[];
  isOwner: boolean;
  onPinItem: (item: FirmwareItem) => Promise<void>;
  onUnpinItem: (item: FirmwareItem) => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const PROCESSOR_FILTERS = [
  'الكل',
  'Sunplus 1506 / 2507',
  'GX 6605S',
  'Daki / داكي',
  'ALi',
  'Montage',
  'Starsat / Tiger / Nova',
  'Enigma2',
];

const QUICK_SEARCHES = [
  'Sunplus 1506TV',
  'GX6605S',
  'سيناتور 999',
  'داكي 2507',
  'ستارسات',
  'تايجر',
];

const SOURCE_TABS: Array<{ id: 'all' | 'forum' | 'telegram' | 'facebook'; label: string }> = [
  { id: 'all', label: 'كل المصادر' },
  { id: 'forum', label: 'المنتديات' },
  { id: 'telegram', label: 'تليجرام' },
  { id: 'facebook', label: 'فيسبوك' },
];

function sourceTypeLabel(t?: SearchSourceType): string {
  if (t === 'telegram') return 'تليجرام';
  if (t === 'facebook') return 'فيسبوك';
  if (t === 'forum') return 'منتدى سات';
  return 'بوابة بحث خارجية';
}

function linkStatusLabel(item: FirmwareItem): { text: string; tone: string } {
  const hasSafeUrl = Boolean(sanitizeExternalUrl(item.sourceUrl));
  if (item.linkStatus === 'verified_direct' && hasSafeUrl) {
    return { text: 'رابط خارجي موثق', tone: 'text-emerald-700 dark:text-emerald-400' };
  }
  if (item.linkStatus === 'search_portal' || hasSafeUrl) {
    return { text: 'بوابة بحث خارجية', tone: 'sat-text-accent' };
  }
  return { text: 'لا يوجد رابط تحميل مباشر', tone: 'text-[var(--sat-text-muted)]' };
}

export const FirmwareView: React.FC<FirmwareViewProps> = ({
  pinnedItems,
  isOwner,
  onPinItem,
  onUnpinItem,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [processor, setProcessor] = useState('الكل');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'forum' | 'telegram' | 'facebook'>('all');
  const [results, setResults] = useState<FirmwareItem[]>([]);
  const [sources, setSources] = useState<Array<{ url: string; title: string }>>([]);
  const [directLinks, setDirectLinks] = useState<Array<{ title: string; url: string; sourceType?: SearchSourceType }>>([]);
  const [tip, setTip] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const offlineFirmwareMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BUILTIN_FIRMWARE_CATALOG.filter((item) => {
      if (processor !== 'الكل' && !item.processor.toLowerCase().includes(processor.split(' ')[0].toLowerCase())) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.processor.toLowerCase().includes(q) ||
        item.version.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [query, processor]);

  const CACHE_PREFIX = 'satnexus_fw_cache_';
  const CACHE_TTL = 15 * 60 * 1000;

  const readCache = (key: string): { items: FirmwareItem[]; sources: Array<{ url: string; title: string }> } | null => {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { ts: number; items: FirmwareItem[]; sources: Array<{ url: string; title: string }> };
      if (Date.now() - parsed.ts > CACHE_TTL) return null;
      return { items: parsed.items, sources: parsed.sources };
    } catch {
      return null;
    }
  };

  const writeCache = (key: string, items: FirmwareItem[], srcs: Array<{ url: string; title: string }>) => {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), items, sources: srcs }));
    } catch {
      // ignore storage quota errors
    }
  };

  const runSearch = async (searchText: string, chosenSource = sourceFilter) => {
    const q = searchText.trim();
    if (!q) {
      onToast('اكتب اسم الجهاز أو المعالج أولاً.', 'info');
      return;
    }
    const cacheKey = `${processor}::${chosenSource}::${q.toLowerCase()}`;
    const cached = readCache(cacheKey);
    if (cached && cached.items.length > 0) {
      setError('');
      setResults(cached.items);
      setSources(cached.sources);
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const timeoutId = window.setTimeout(() => ctrl.abort('TIMEOUT'), 20000);
    setLoading(true);
    setError('');
    setNotice('');
    setTip('');
    setDirectLinks([]);

    try {
      const res = await fetch('/api/ai/firmware', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, processor, sourceFilter: chosenSource }),
        signal: ctrl.signal,
      });
      const rawText = await res.text();
      let data: {
        error?: string;
        items?: FirmwareItem[];
        sources?: Array<{ url: string; title: string }>;
        directLinks?: Array<{ title: string; url: string; sourceType?: SearchSourceType }>;
        tip?: string;
        notice?: string;
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = {};
      }
      if (!res.ok) {
        setError(data?.error || 'تعذّر إتمام البحث الآن. حاول مرة أخرى.');
        return;
      }
      const nextItems: FirmwareItem[] = Array.isArray(data?.items) ? data.items : [];
      const nextSources: Array<{ url: string; title: string }> = Array.isArray(data?.sources) ? data.sources : [];
      const nextDirect = Array.isArray(data?.directLinks) ? data.directLinks : [];
      setResults(nextItems);
      setSources(nextSources);
      setDirectLinks(nextDirect);
      setTip(typeof data?.tip === 'string' ? data.tip : '');
      setNotice(typeof data?.notice === 'string' ? data.notice : '');
      if (nextItems.length > 0) {
        writeCache(cacheKey, nextItems, nextSources);
      } else if (nextDirect.length === 0) {
        setError('لم يتم العثور على ملفات مطابقة. جرّب صياغة أخرى أو غيّر نوع المصدر.');
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        if (ctrl.signal.reason === 'TIMEOUT') {
          setError('استغرق البحث وقتاً أطول من المعتاد. اضغط بحث مرة أخرى.');
        } else {
          onToast('تم إلغاء البحث.', 'info');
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

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    runSearch(query, sourceFilter);
  };

  const pinnedTitles = new Set(pinnedItems.map((p) => p.title.toLowerCase()));

  return (
    <div className="space-y-5">
      <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold">سوفتات الأجهزة</h2>
          </div>
        </div>

        {/* Source filter tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {SOURCE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSourceFilter(tab.id);
                if (query.trim() && results.length > 0) runSearch(query, tab.id);
              }}
              className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                sourceFilter === tab.id
                  ? 'sat-btn-primary'
                  : 'sat-surface-muted text-[var(--sat-text-muted)] hover:text-[var(--sat-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSearch} className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="مثال: سيناتور 999 أو GX6605S أو Sunplus 1506TV"
            className="md:col-span-2 min-h-[44px] px-3.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
          />
          <select
            value={processor}
            onChange={(e) => setProcessor(e.target.value)}
            aria-label="المعالج"
            className="min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
          >
            {PROCESSOR_FILTERS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            {loading ? (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setLoading(false);
                }}
                className="flex-1 min-h-[44px] px-4 rounded-xl sat-btn-danger text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <StopCircle className="w-4 h-4" />
                <span>إلغاء</span>
              </button>
            ) : (
              <button
                type="submit"
                className="flex-1 min-h-[44px] px-4 rounded-xl sat-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <Search className="w-4 h-4" />
                <span>بحث</span>
              </button>
            )}
          </div>
        </form>

        {/* Quick 1-tap search shortcuts */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold text-[var(--sat-text-muted)] ml-1">بحث سريع:</span>
          {QUICK_SEARCHES.map((qs) => (
            <button
              key={qs}
              type="button"
              disabled={loading}
              onClick={() => {
                setQuery(qs);
                runSearch(qs, sourceFilter);
              }}
              className="min-h-[30px] px-2.5 rounded-lg sat-btn-soft-primary text-[11px] font-bold disabled:opacity-50"
            >
              {qs}
            </button>
          ))}
        </div>

        {loading && (
          <div className="flex items-center gap-2.5 text-xs font-bold sat-text-primary">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>جارٍ جلب أحدث السوفتات والملفات... يمكنك الضغط على «إلغاء» في أي وقت.</span>
          </div>
        )}

        {notice && (
          <div className="rounded-xl bg-[var(--sat-primary-soft)] border border-[var(--sat-primary)]/20 px-3.5 py-2.5 text-xs font-semibold sat-text-primary leading-relaxed break-words">
            {notice}
          </div>
        )}

        {tip && (
          <div className="rounded-xl bg-[var(--sat-accent-soft)] border border-[var(--sat-accent)]/25 px-3.5 py-2.5 text-xs font-medium text-[var(--sat-text)] leading-relaxed break-words">
            <span className="font-extrabold sat-text-accent ml-1">ملاحظة فنية:</span>
            {tip}
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-[var(--sat-danger-soft)] border border-[var(--sat-danger)]/25 px-3.5 py-2.5 text-xs font-semibold sat-text-danger leading-relaxed break-words">
            {error}
          </div>
        )}
      </div>

      {/* Search Results FIRST */}
      {results.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold">تفاصيل السوفت والتحديث ({results.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((item) => {
              const isPinned = pinnedTitles.has(item.title.toLowerCase());
              return (
                <div key={item.id} className="sat-card sat-card-interactive rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-extrabold text-sm leading-snug">{item.title}</h4>
                      <p className="text-xs text-[var(--sat-text-muted)] mt-0.5 flex flex-wrap items-center gap-1.5">
                        <span>{item.receiverType}</span>
                        {item.processor && (
                          <>
                            <span>·</span>
                            <span>{item.processor}</span>
                          </>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isPinned}
                      onClick={() => onPinItem(item)}
                      title={isOwner ? 'تثبيت للجميع' : 'تثبيت على جهازك'}
                      className="min-h-[36px] px-2.5 rounded-xl sat-btn-soft-primary text-xs font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                    >
                      <Pin className="w-3.5 h-3.5" />
                      <span>{isPinned ? 'مثبّت' : 'تثبيت'}</span>
                    </button>
                  </div>

                  {/* Prominent version & update date badges */}
                  {(item.version || item.releaseDate) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {item.version && (
                        <span className="px-2.5 py-1 rounded-lg sat-btn-soft-primary text-[11px] font-extrabold font-mono-data">
                          الإصدار: {item.version}
                        </span>
                      )}
                      {item.releaseDate && (
                        <span className="px-2.5 py-1 rounded-lg sat-btn-soft-accent text-[11px] font-extrabold inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          <span>تاريخ التحديث: {item.releaseDate}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {item.features.length > 0 && (
                    <ul className="text-xs text-[var(--sat-text)] space-y-1 list-disc pr-4">
                      {item.features.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  )}

                  {item.notes && <p className="text-xs text-[var(--sat-text-muted)] leading-relaxed">{item.notes}</p>}

                  <div className="pt-2 border-t border-[var(--sat-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className={`font-semibold ${linkStatusLabel(item).tone}`}>
                      {linkStatusLabel(item).text}
                    </span>
                    {sanitizeExternalUrl(item.sourceUrl) ? (
                      <a
                        href={sanitizeExternalUrl(item.sourceUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold sat-text-primary inline-flex items-center gap-1 hover:underline"
                      >
                        <span className="truncate max-w-[200px]">
                          {item.linkStatus === 'verified_direct'
                            ? item.sourceName || 'فتح المصدر الموثق'
                            : item.sourceName || 'فتح بوابة البحث'}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-[11px] text-[var(--sat-text-muted)]">ملخص فني بدون رابط مرفق</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pinned Firmwares */}
      {pinnedItems.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold sat-text-accent">السوفتات المثبّتة ({pinnedItems.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pinnedItems.map((item) => (
              <div
                key={item.id}
                className="sat-card sat-card-interactive rounded-2xl p-4 space-y-2.5 border-amber-300/70 dark:border-amber-600/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-extrabold text-sm leading-snug">{item.title}</h4>
                    <p className="text-xs text-[var(--sat-text-muted)] mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{item.receiverType}</span>
                      {item.processor && (
                        <>
                          <span>·</span>
                          <span>{item.processor}</span>
                        </>
                      )}
                    </p>
                  </div>
                  {(isOwner || item.pinnedScope === 'local') && (
                    <button
                      type="button"
                      onClick={() => onUnpinItem(item)}
                      title="إلغاء التثبيت"
                      className="p-2 rounded-xl text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 shrink-0"
                    >
                      <PinOff className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {(item.version || item.releaseDate) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {item.version && (
                      <span className="px-2.5 py-1 rounded-lg sat-btn-soft-primary text-[11px] font-extrabold font-mono-data">
                        الإصدار: {item.version}
                      </span>
                    )}
                    {item.releaseDate && (
                      <span className="px-2.5 py-1 rounded-lg sat-btn-soft-accent text-[11px] font-extrabold inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        <span>تاريخ التحديث: {item.releaseDate}</span>
                      </span>
                    )}
                  </div>
                )}

                {item.features.length > 0 && (
                  <ul className="text-xs text-[var(--sat-text)] space-y-1 list-disc pr-4">
                    {item.features.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                )}

                {item.notes && <p className="text-xs text-[var(--sat-text-muted)]">{item.notes}</p>}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--sat-border)] text-xs">
                  <span className="text-[var(--sat-text-muted)]">
                    {item.pinnedScope === 'global' ? 'مثبّت للجميع' : 'مثبّت على جهازك'}
                  </span>
                  {sanitizeExternalUrl(item.sourceUrl) && (
                    <a
                      href={sanitizeExternalUrl(item.sourceUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold sat-text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      <span>{item.sourceName || 'فتح الملف'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Secondary search portals across forums, Telegram & Facebook */}
      {directLinks.filter((l) => Boolean(sanitizeExternalUrl(l.url))).length > 0 && (
        <div className="sat-card rounded-2xl p-4 space-y-2.5">
          <h3 className="text-xs font-extrabold text-[var(--sat-text-muted)]">
            بوابات البحث الخارجية (منتديات / تليجرام / فيسبوك)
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
                <div className="min-w-0">
                  <div className="truncate text-[var(--sat-text)]">{lnk.title}</div>
                  <div className="text-[10px] font-semibold text-[var(--sat-text-muted)]">
                    {sourceTypeLabel(lnk.sourceType)}
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 sat-text-primary shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Additional verified source links */}
      {sources.filter((s) => Boolean(sanitizeExternalUrl(s.url))).length > 0 && (
        <div className="sat-card rounded-2xl p-4 space-y-2">
          <h3 className="text-xs font-extrabold text-[var(--sat-text-muted)]">روابط المصادر المرتبطة</h3>
          <div className="flex flex-wrap gap-2">
            {sources
              .map((s) => ({ ...s, safeUrl: sanitizeExternalUrl(s.url) }))
              .filter((s) => Boolean(s.safeUrl))
              .slice(0, 8)
              .map((s, idx) => (
              <a
                key={`${s.safeUrl}-${idx}`}
                href={s.safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold sat-surface-muted px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 hover:sat-text-primary max-w-full"
              >
                <span className="truncate max-w-[220px]">{s.title}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Comprehensive Built-in Offline Firmware Database */}
      <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[var(--sat-text)]">
            قاعدة بيانات أحدث السوفتات ({offlineFirmwareMatches.length})
          </h3>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">يعمل بدون نت</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {offlineFirmwareMatches.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/70 p-3 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-extrabold text-[var(--sat-text)]">{item.title}</div>
                <span className="text-[10px] font-bold text-[var(--sat-primary)] shrink-0 tabular-nums">{item.releaseDate}</span>
              </div>
              <div className="text-[11px] font-semibold text-[var(--sat-text-muted)]">{item.processor}</div>
              <div className="space-y-0.5 text-[11px] text-[var(--sat-text)]/85">
                {item.features.map((f, idx) => (
                  <div key={idx}>• {f}</div>
                ))}
              </div>
              {item.notes && <div className="text-[11px] text-[var(--sat-text-muted)]">{item.notes}</div>}
              <button
                type="button"
                onClick={() => {
                  setQuery(`${item.brand} ${item.version}`);
                  runSearch(item.title, sourceFilter);
                }}
                className="text-[11px] font-bold sat-text-primary hover:underline cursor-pointer inline-flex items-center gap-1 pt-0.5"
              >
                <Search className="w-3 h-3" />
                بحث عن رابط التحميل الأحدث
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
