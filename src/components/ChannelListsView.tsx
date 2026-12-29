import { Calendar, ExternalLink, FileUp, Loader2, Satellite, Search, StopCircle } from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { BUILTIN_CHANNEL_LISTS_CATALOG } from '../lib/offlineCatalog';
import { sanitizeExternalUrl } from '../lib/utils';
import type { ChannelListItem, SearchSourceType } from '../types';

interface ChannelListsViewProps {
  onGoToImport: () => void;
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

const LIST_TYPES = ['الكل', 'عربي', 'متحرك', 'ثابت', 'إنجليزي'];

const QUICK_SEARCHES = [
  'صن بلاس داكي متحرك',
  'Sunplus 1506TV عربي',
  'GX6605S نايل سات',
  'سيناتور 999',
  'ستارسات عربي',
  'تايجر متحرك',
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

function linkStatusLabel(item: ChannelListItem): { text: string; tone: string } {
  const hasSafeUrl = Boolean(sanitizeExternalUrl(item.sourceUrl));
  if (item.linkStatus === 'verified_direct' && hasSafeUrl) {
    return { text: 'رابط خارجي موثق', tone: 'text-emerald-700 dark:text-emerald-400' };
  }
  if (item.linkStatus === 'search_portal' || hasSafeUrl) {
    return { text: 'بوابة بحث خارجية', tone: 'sat-text-accent' };
  }
  return { text: 'لا يوجد رابط تحميل مباشر', tone: 'text-[var(--sat-text-muted)]' };
}

export const ChannelListsView: React.FC<ChannelListsViewProps> = ({
  onGoToImport,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [processor, setProcessor] = useState('الكل');
  const [listType, setListType] = useState('الكل');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'forum' | 'telegram' | 'facebook'>('all');
  const [results, setResults] = useState<ChannelListItem[]>([]);
  const [directLinks, setDirectLinks] = useState<Array<{ title: string; url: string; sourceType?: SearchSourceType }>>([]);
  const [tip, setTip] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const offlineCatalogMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BUILTIN_CHANNEL_LISTS_CATALOG.filter((item) => {
      if (processor !== 'الكل' && !item.processor.toLowerCase().includes(processor.split(' ')[0].toLowerCase())) {
        return false;
      }
      if (listType !== 'الكل' && item.listType !== listType) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.processor.toLowerCase().includes(q) ||
        item.satellites.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [query, processor, listType]);

  const CACHE_PREFIX = 'satnexus_chlists_cache_';
  const CACHE_TTL = 20 * 60 * 1000;

  const readCache = (key: string): {
    items: ChannelListItem[];
    directLinks: Array<{ title: string; url: string; sourceType?: SearchSourceType }>;
    tip?: string;
    notice?: string;
  } | null => {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as {
        ts: number;
        items: ChannelListItem[];
        directLinks: Array<{ title: string; url: string; sourceType?: SearchSourceType }>;
        tip?: string;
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
    items: ChannelListItem[],
    links: Array<{ title: string; url: string; sourceType?: SearchSourceType }>,
    tipText: string,
    msg: string
  ) => {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), items, directLinks: links, tip: tipText, notice: msg }));
    } catch {
      // ignore storage quota errors
    }
  };

  const runSearch = async (searchText: string, chosenSource = sourceFilter, chosenType = listType) => {
    const q = searchText.trim();
    if (!q) {
      onToast('اكتب نوع الجهاز أو المعالج للبحث عن أحدث ملف قنوات.', 'info');
      return;
    }
    const cacheKey = `${processor}::${chosenType}::${chosenSource}::${q.toLowerCase()}`;
    const cached = readCache(cacheKey);
    if (cached && cached.items.length > 0) {
      setError('');
      setResults(cached.items);
      setDirectLinks(cached.directLinks || []);
      setTip(cached.tip || '');
      setNotice(cached.notice || '');
      return;
    }

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const timeoutId = window.setTimeout(() => ctrl.abort('TIMEOUT'), 22000);
    setLoading(true);
    setError('');
    setNotice('');
    setTip('');

    try {
      const res = await fetch('/api/ai/channel-lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, processor, listType: chosenType, sourceFilter: chosenSource }),
        signal: ctrl.signal,
      });
      const rawText = await res.text();
      let data: {
        error?: string;
        items?: ChannelListItem[];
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
        setError(data?.error || 'تعذّر جلب ملفات القنوات الآن. حاول مرة أخرى.');
        return;
      }
      const nextItems = Array.isArray(data?.items) ? data.items : [];
      const nextLinks = Array.isArray(data?.directLinks) ? data.directLinks : [];
      const nextTip = typeof data?.tip === 'string' ? data.tip : '';
      const nextNotice = typeof data?.notice === 'string' ? data.notice : '';
      setResults(nextItems);
      setDirectLinks(nextLinks);
      setTip(nextTip);
      setNotice(nextNotice);
      if (nextItems.length > 0) {
        writeCache(cacheKey, nextItems, nextLinks, nextTip, nextNotice);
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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch(query, sourceFilter, listType);
  };

  return (
    <div className="space-y-5">
      <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold">أحدث ملفات القنوات</h2>
          </div>
          <button
            type="button"
            onClick={onGoToImport}
            className="min-h-[38px] px-3.5 rounded-xl sat-btn-soft-primary text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span>استيراد ملف جاهز</span>
          </button>
        </div>

        {/* Source filter tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {SOURCE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSourceFilter(tab.id);
                if (query.trim() && results.length > 0) runSearch(query, tab.id, listType);
              }}
              className={`min-h-[34px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                sourceFilter === tab.id
                  ? 'sat-btn-primary'
                  : 'sat-surface-muted text-[var(--sat-text-muted)] hover:text-[var(--sat-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="مثال: صن بلاس داكي متحرك أو GX6605S نايل سات..."
            className="md:col-span-5 min-h-[44px] px-3.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
          />
          <select
            value={processor}
            onChange={(e) => setProcessor(e.target.value)}
            aria-label="المعالج"
            className="md:col-span-3 min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
          >
            {PROCESSOR_FILTERS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={listType}
            onChange={(e) => setListType(e.target.value)}
            aria-label="نوع الملف"
            className="md:col-span-2 min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm"
          >
            {LIST_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <div className="md:col-span-2 flex">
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

        {/* Quick 1-tap shortcuts */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[11px] font-semibold text-[var(--sat-text-muted)] ml-1">بحث سريع:</span>
          {QUICK_SEARCHES.map((qs) => (
            <button
              key={qs}
              type="button"
              disabled={loading}
              onClick={() => {
                setQuery(qs);
                runSearch(qs, sourceFilter, listType);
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
            <span>جارٍ البحث عن أحدث ملفات القنوات لجهازك...</span>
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

      {/* Results FIRST */}
      {results.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold">أحدث ملفات القنوات المقترحة ({results.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((item) => (
              <div key={item.id} className="sat-card sat-card-interactive rounded-2xl p-4 space-y-3">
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
                  {item.listType && (
                    <span className="px-2.5 py-1 rounded-lg sat-btn-soft-primary text-[11px] font-extrabold shrink-0">
                      {item.listType}
                    </span>
                  )}
                </div>

                {/* Update date & channel count */}
                {(item.releaseDate || item.channelCount) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {item.releaseDate && (
                      <span className="px-2.5 py-1 rounded-lg sat-btn-soft-accent text-[11px] font-extrabold inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        <span>تاريخ التحديث: {item.releaseDate}</span>
                      </span>
                    )}
                    {item.channelCount && (
                      <span className="px-2.5 py-1 rounded-lg sat-surface-muted text-[11px] font-bold">
                        {item.channelCount}
                      </span>
                    )}
                  </div>
                )}

                {item.satellites.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.satellites.map((sat, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded-lg sat-surface-muted text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Satellite className="w-3 h-3 sat-text-primary" />
                        <span>{sat}</span>
                      </span>
                    ))}
                  </div>
                )}

                {item.features.length > 0 && (
                  <ul className="text-xs text-[var(--sat-text)] space-y-1 list-disc pr-4">
                    {item.features.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                )}

                {item.notes && (
                  <p className="text-xs text-[var(--sat-text-muted)] leading-relaxed">{item.notes}</p>
                )}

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
                      <span className="truncate max-w-[180px]">
                        {item.linkStatus === 'verified_direct'
                          ? item.sourceName || 'فتح المصدر الموثق'
                          : item.sourceName || 'فتح بوابة البحث'}
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={onGoToImport}
                      className="font-bold sat-text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      <span>استيراد ملف لتعديله</span>
                    </button>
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

      {/* Comprehensive Built-in Offline Channel Lists Database */}
      <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[var(--sat-text)]">
            قاعدة بيانات ملفات القنوات ({offlineCatalogMatches.length})
          </h3>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">يعمل بدون نت</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {offlineCatalogMatches.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/70 p-3 space-y-1.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-extrabold text-[var(--sat-text)]">{item.title}</div>
                <span className="text-[10px] font-bold text-[var(--sat-primary)] shrink-0 tabular-nums">{item.updatedDate}</span>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold text-[var(--sat-text-muted)]">
                <span>{item.brand}</span>
                <span>·</span>
                <span>{item.listType}</span>
                <span>·</span>
                <span dir="ltr" className="font-mono-data">{item.format}</span>
              </div>
              <div className="text-[11px] text-[var(--sat-text-muted)]">{item.satellites}</div>
              <div className="text-[11px] text-[var(--sat-text)]/80">{item.notes}</div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onGoToImport}
                  className="text-[11px] font-bold sat-text-primary hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <FileUp className="w-3 h-3" />
                  استيراد وترتيب
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuery(item.brand);
                    runSearch(item.title, sourceFilter, item.listType);
                  }}
                  className="text-[11px] font-bold text-[var(--sat-accent)] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <Search className="w-3 h-3" />
                  أحدث رابط
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
