import { Calendar, Check, Copy, Download, ExternalLink, Loader2, Pin, PinOff, Search, StopCircle } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { exportSoftCamKey } from '../lib/receiverExporter';
import { sanitizeExternalUrl } from '../lib/utils';
import type { BissKeyItem, SearchSourceType } from '../types';

interface BissViewProps {
  pinnedItems: BissKeyItem[];
  isOwner: boolean;
  onPinItem: (item: BissKeyItem) => Promise<void>;
  onUnpinItem: (item: BissKeyItem) => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const QUICK_SEARCHES = [
  'الجزائرية الأرضية',
  'مباريات اليوم',
  'نايل سات',
  'هوت بيرد',
  'بدر 26',
  'أموس',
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
  return 'مصدر مباشر';
}

export const BissView: React.FC<BissViewProps> = ({
  pinnedItems,
  isOwner,
  onPinItem,
  onUnpinItem,
  onToast,
}) => {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'forum' | 'telegram' | 'facebook'>('all');
  const [results, setResults] = useState<BissKeyItem[]>([]);
  const [sources, setSources] = useState<Array<{ url: string; title: string }>>([]);
  const [directLinks, setDirectLinks] = useState<Array<{ title: string; url: string; sourceType?: SearchSourceType }>>([]);
  const [tip, setTip] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const CACHE_PREFIX = 'satnexus_biss_cache_';
  const CACHE_TTL = 15 * 60 * 1000;

  const readCache = (key: string): { items: BissKeyItem[]; sources: Array<{ url: string; title: string }> } | null => {
    try {
      const raw = localStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { ts: number; items: BissKeyItem[]; sources: Array<{ url: string; title: string }> };
      if (Date.now() - parsed.ts > CACHE_TTL) return null;
      return { items: parsed.items, sources: parsed.sources };
    } catch {
      return null;
    }
  };

  const writeCache = (key: string, items: BissKeyItem[], srcs: Array<{ url: string; title: string }>) => {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), items, sources: srcs }));
    } catch {
      // ignore storage quota errors
    }
  };

  const runSearch = async (searchText: string, chosenSource = sourceFilter) => {
    const q = searchText.trim();
    if (!q) {
      onToast('اكتب اسم القناة أو القمر أولاً.', 'info');
      return;
    }
    const cacheKey = `${chosenSource}::${q.toLowerCase()}`;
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
      const res = await fetch('/api/ai/biss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, sourceFilter: chosenSource }),
        signal: ctrl.signal,
      });
      const rawText = await res.text();
      let data: {
        error?: string;
        items?: BissKeyItem[];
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
      const nextItems: BissKeyItem[] = Array.isArray(data?.items) ? data.items : [];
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
        setError('لم يتم العثور على شفرات مطابقة. جرّب اسم القناة أو التردد أو غيّر نوع المصدر.');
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

  const handleCopy = async (key: string, id: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
      onToast('تم نسخ الشفرة.', 'success');
    } catch {
      onToast('تعذّر النسخ تلقائياً.', 'error');
    }
  };

  const allForExport = [...pinnedItems, ...results];
  const pinnedKeys = new Set(pinnedItems.map((p) => `${p.channelName.toLowerCase()}::${p.key.toLowerCase()}`));

  const renderCard = (item: BissKeyItem, isPinnedList: boolean) => {
    const alreadyPinned = pinnedKeys.has(`${item.channelName.toLowerCase()}::${item.key.toLowerCase()}`);
    return (
      <div
        key={item.id}
        className={`sat-card sat-card-interactive rounded-2xl p-4 space-y-2.5 ${
          isPinnedList ? 'border-amber-300/70 dark:border-amber-600/50' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="font-extrabold text-sm">{item.channelName}</h4>
            <p className="text-xs text-[var(--sat-text-muted)] mt-0.5 flex flex-wrap items-center gap-1.5">
              {item.satellite && <span>{item.satellite}</span>}
              {item.frequency && (
                <>
                  <span>·</span>
                  <span dir="ltr" className="font-mono-data">
                    {item.frequency} {item.polar} {item.symbolRate}
                  </span>
                </>
              )}
              {item.sid && (
                <>
                  <span>·</span>
                  <span dir="ltr" className="font-mono-data">SID: {item.sid}</span>
                </>
              )}
            </p>
          </div>
          {isPinnedList ? (
            (isOwner || item.pinnedScope === 'local') && (
              <button
                type="button"
                onClick={() => onUnpinItem(item)}
                title="إلغاء التثبيت"
                className="p-2 rounded-xl text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 shrink-0"
              >
                <PinOff className="w-4 h-4" />
              </button>
            )
          ) : (
            <button
              type="button"
              disabled={alreadyPinned}
              onClick={() => onPinItem(item)}
              className="min-h-[36px] px-2.5 rounded-xl sat-btn-soft-primary text-xs font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
            >
              <Pin className="w-3.5 h-3.5" />
              <span>{alreadyPinned ? 'مثبّت' : 'تثبيت'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl sat-surface-muted px-3 py-2.5">
          <code dir="ltr" className="font-mono-data text-sm font-bold tracking-wider text-[var(--sat-text)] break-all">
            {item.key}
          </code>
          <button
            type="button"
            onClick={() => handleCopy(item.key, item.id)}
            className="min-h-[34px] px-3 rounded-lg sat-btn-primary text-xs font-bold inline-flex items-center gap-1 shrink-0"
          >
            {copiedId === item.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === item.id ? 'تم' : 'نسخ'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--sat-text-muted)]">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {item.date && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg sat-btn-soft-accent text-[11px] font-bold">
                <Calendar className="w-3 h-3" />
                <span>تحديث: {item.date}</span>
              </span>
            )}
            <span className="truncate max-w-[220px]">
              {isPinnedList
                ? item.pinnedScope === 'global'
                  ? 'مثبّت للجميع'
                  : 'مثبّت على جهازك'
                : item.isDirectAi
                ? 'نتيجة مباشرة داخل التطبيق'
                : sourceTypeLabel(item.sourceType)}
            </span>
          </div>
          {sanitizeExternalUrl(item.sourceUrl) && (
            <a
              href={sanitizeExternalUrl(item.sourceUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold sat-text-primary inline-flex items-center gap-1 hover:underline shrink-0"
            >
              <span className="truncate max-w-[160px]">{item.sourceName || 'المصدر'}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          )}
        </div>
        {item.notes && (
          <p className="text-xs text-[var(--sat-text-muted)] leading-relaxed pt-1 border-t border-[var(--sat-border)]">
            {item.notes}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="sat-card rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold">شفرات BISS</h2>
            <p className="text-xs text-[var(--sat-text-muted)] mt-0.5">
              ابحث عن أحدث الشفرات وانسخها مباشرة أو صدّرها كملف SoftCam.Key جاهز للريسيفر.
            </p>
          </div>
          {allForExport.length > 0 && (
            <button
              type="button"
              onClick={() => {
                exportSoftCamKey(allForExport);
                onToast('تم تصدير ملف SoftCam.Key بنجاح.', 'success');
              }}
              className="min-h-[40px] px-4 rounded-xl sat-btn-soft-primary text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              <span>تصدير SoftCam.Key</span>
            </button>
          )}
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

        <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="مثال: الجزائرية الأرضية أو قناة أو تردد"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
          />
          {loading ? (
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setLoading(false);
              }}
              className="min-h-[44px] px-5 rounded-xl sat-btn-danger text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <StopCircle className="w-4 h-4" />
              <span>إلغاء</span>
            </button>
          ) : (
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl sat-btn-primary text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <Search className="w-4 h-4" />
              <span>بحث عن شفرات</span>
            </button>
          )}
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
            <span>جارٍ جلب أحدث الشفرات... يمكنك الضغط على «إلغاء» في أي وقت.</span>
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

      {results.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold">الشفرات المستخرجة مباشرة ({results.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((i) => renderCard(i, false))}
          </div>
        </div>
      )}

      {pinnedItems.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-extrabold sat-text-accent">الشفرات المثبّتة ({pinnedItems.length})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pinnedItems.map((i) => renderCard(i, true))}
          </div>
        </div>
      )}

      {/* Secondary links across forums, Telegram & Facebook */}
      {directLinks.filter((l) => Boolean(sanitizeExternalUrl(l.url))).length > 0 && (
        <div className="sat-card rounded-2xl p-4 space-y-2.5">
          <h3 className="text-xs font-extrabold text-[var(--sat-text-muted)]">
            روابط إضافية للبحث في المنتديات وتليجرام وفيسبوك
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
    </div>
  );
};
