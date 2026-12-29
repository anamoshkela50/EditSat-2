import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createExtractorFromData } from 'node-unrar-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isDev = process.env.NODE_ENV !== 'production';

// Shared server-side Gemini client (never exposed to browser)
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('مفتاح خدمة الذكاء الاصطناعي غير متاح حالياً في إعدادات الخادم.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Simple bounded in-memory caches + in-flight dedup to make repeat/concurrent searches instant
const arabizeCache = new Map<string, string>();
const searchCache = new Map<string, { ts: number; data: unknown }>();
const inFlightSearches = new Map<string, Promise<unknown>>();
const SEARCH_CACHE_TTL = 30 * 60 * 1000; // 30 minutes
const MAX_SEARCH_CACHE = 300;
const MAX_ARABIZE_CACHE = 4000;

function setSearchCache(key: string, data: unknown): void {
  if (searchCache.size >= MAX_SEARCH_CACHE) {
    const firstKey = searchCache.keys().next().value;
    if (firstKey) searchCache.delete(firstKey);
  }
  searchCache.set(key, { ts: Date.now(), data });
}

function setArabizeCache(key: string, val: string): void {
  if (arabizeCache.size >= MAX_ARABIZE_CACHE) {
    const firstKey = arabizeCache.keys().next().value;
    if (firstKey) arabizeCache.delete(firstKey);
  }
  arabizeCache.set(key, val);
}

function isRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(msg);
}

function sanitizeSafeUrl(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '#' || !/^https?:\/\//i.test(trimmed)) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    const host = u.hostname.toLowerCase();
    if (!host || !host.includes('.')) return '';
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === 'example.com' ||
      host === 'example.org' ||
      host === 'example.net' ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-') ||
      host.endsWith('.run.app')
    ) {
      return '';
    }
    return u.toString();
  } catch {
    return '';
  }
}

async function resolveDirectUrl(raw: string | undefined): Promise<string> {
  const safe = sanitizeSafeUrl(raw);
  if (!safe) return '';
  try {
    const parsed = new URL(safe);
    if (!parsed.hostname.includes('vertexaisearch.cloud.google.com')) {
      return safe;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2200);
    try {
      const resp = await fetch(safe, {
        method: 'HEAD',
        redirect: 'manual',
        signal: ctrl.signal,
      });
      const loc = resp.headers.get('location');
      if (loc) {
        const resolved = sanitizeSafeUrl(new URL(loc, safe).toString());
        if (resolved) return resolved;
      }
      if (resp.status === 404 || resp.status === 410) return '';
    } finally {
      clearTimeout(timer);
    }
    // Fallback GET with manual redirect if HEAD is blocked
    const ctrl2 = new AbortController();
    const timer2 = setTimeout(() => ctrl2.abort(), 2200);
    try {
      const resp = await fetch(safe, {
        method: 'GET',
        redirect: 'manual',
        signal: ctrl2.signal,
      });
      const loc = resp.headers.get('location');
      if (loc) {
        const resolved = sanitizeSafeUrl(new URL(loc, safe).toString());
        if (resolved) return resolved;
      }
      if (resp.status === 404 || resp.status === 410) return '';
    } finally {
      clearTimeout(timer2);
    }
    return '';
  } catch {
    return '';
  }
}

async function extractAndResolveCitations(
  steps: unknown[] | undefined
): Promise<Array<{ url: string; title: string }>> {
  const raw = extractCitations(steps);
  if (raw.length === 0) return [];
  const resolved = await Promise.all(
    raw.slice(0, 8).map(async (c) => {
      const directUrl = await resolveDirectUrl(c.url);
      if (!directUrl) return null;
      return { url: directUrl, title: c.title || new URL(directUrl).hostname };
    })
  );
  const seen = new Set<string>();
  const out: Array<{ url: string; title: string }> = [];
  for (const r of resolved) {
    if (r && !seen.has(r.url)) {
      seen.add(r.url);
      out.push(r);
    }
  }
  return out;
}

function extractCitations(steps: unknown[] | undefined): Array<{ url: string; title: string }> {
  const seen = new Set<string>();
  const sources: Array<{ url: string; title: string }> = [];
  if (!Array.isArray(steps)) return sources;
  for (const step of steps) {
    const s = step as {
      type?: string;
      content?: Array<{
        type?: string;
        annotations?: Array<{ type?: string; url?: string; title?: string }>;
      }>;
    };
    if (s.type === 'model_output' && Array.isArray(s.content)) {
      for (const block of s.content) {
        if (block.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations) {
            if (ann.type === 'url_citation' && ann.url) {
              const safe = sanitizeSafeUrl(ann.url);
              if (safe && !seen.has(safe)) {
                seen.add(safe);
                sources.push({ url: safe, title: ann.title || safe });
              }
            }
          }
        }
      }
    }
  }
  return sources;
}

function parseJsonLoose<T>(text: string, fallback: T): T {
  const trimmed = text.trim();
  if (!trimmed) return fallback;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim()) as T;
      } catch {
        // continue
      }
    }
    const arrStart = trimmed.indexOf('[');
    const arrEnd = trimmed.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart) {
      try {
        return JSON.parse(trimmed.slice(arrStart, arrEnd + 1)) as T;
      } catch {
        // continue
      }
    }
    const objStart = trimmed.indexOf('{');
    const objEnd = trimmed.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) {
      try {
        return JSON.parse(trimmed.slice(objStart, objEnd + 1)) as T;
      } catch {
        // continue
      }
    }
    return fallback;
  }
}

let searchGroundingCooldownUntil = 0;

function withTimeout<T>(promise: Promise<T>, ms: number, label = 'TIMEOUT'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function buildDirectSearchLinks(
  query: string,
  kind: 'firmware' | 'biss',
  sourceFilter: string,
  processor = ''
): Array<{ title: string; url: string; sourceType: 'forum' | 'telegram' | 'facebook' | 'web' }> {
  const cleanProc = processor && processor !== 'الكل' ? ` ${processor}` : '';
  const term = `${query}${cleanProc}`.trim();
  const suffix = kind === 'firmware' ? 'سوفت' : 'BISS';
  const gUrl = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

  const all: Array<{ title: string; url: string; sourceType: 'forum' | 'telegram' | 'facebook' | 'web' }> = [
    { title: `مصراوي سات — ${term}`, url: gUrl(`site:masrawysat.com ${term}`), sourceType: 'forum' },
    { title: `تونيزيا سات — ${term}`, url: gUrl(`site:tunisia-sat.com ${term}`), sourceType: 'forum' },
    { title: `Sat-Universe — ${term}`, url: gUrl(`site:sat-universe.com ${term} ${kind === 'firmware' ? 'firmware' : 'BISS'}`), sourceType: 'forum' },
    { title: `قنوات تليجرام — ${term}`, url: gUrl(`site:t.me ${term} ${suffix}`), sourceType: 'telegram' },
    { title: `فيسبوك — ${term}`, url: gUrl(`site:facebook.com ${term} ${suffix}`), sourceType: 'facebook' },
    { title: `بحث شامل — ${term}`, url: gUrl(`${term} ${kind === 'firmware' ? 'سوفت تحديث تحميل' : 'BISS key شفرة'}`), sourceType: 'web' },
  ];

  if (sourceFilter === 'forum') return all.filter((l) => l.sourceType === 'forum');
  if (sourceFilter === 'telegram') return all.filter((l) => l.sourceType === 'telegram' || l.sourceType === 'web');
  if (sourceFilter === 'facebook') return all.filter((l) => l.sourceType === 'facebook' || l.sourceType === 'web');
  return all;
}

type LinkStatus = 'verified_direct' | 'search_portal' | 'no_link';

function computeLinkStatus(url: string | undefined): LinkStatus {
  const safe = sanitizeSafeUrl(url);
  if (!safe) return 'no_link';
  try {
    const parsed = new URL(safe);
    if (parsed.hostname.includes('google.com') && parsed.pathname.startsWith('/search')) {
      return 'search_portal';
    }
    return 'verified_direct';
  } catch {
    return 'no_link';
  }
}

async function runWithFallback<T>(
  fn: (model: string) => Promise<T>,
  models = ['gemini-helium', 'gemini-3.5-flash-lite']
): Promise<T> {
  let lastError: unknown;
  for (let m = 0; m < models.length; m++) {
    const model = models[m];
    try {
      return await fn(model);
    } catch (err) {
      lastError = err;
      if (isRateLimitError(err)) {
        if (m < models.length - 1) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
      }
      throw err;
    }
  }
  throw lastError;
}

function formatArabicError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (isRateLimitError(err)) {
    return {
      status: 429,
      message: 'تم تجاوز حد الاستخدام المؤقت لخدمة الذكاء الاصطناعي. انتظر لحظات وحاول مجدداً.',
    };
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(msg)) {
    return {
      status: 500,
      message: 'تعذّر الاتصال بخدمة الذكاء الاصطناعي. يُرجى التحقق من مفتاح الخدمة في إعدادات الأسرار.',
    };
  }
  return {
    status: 500,
    message: msg.length < 180 ? msg : 'حدث خطأ أثناء تنفيذ الطلب. حاول مرة أخرى.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '35mb' }));

  // Security headers compatible with AI Studio iframe
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  /**
   * Real server-side RAR4/RAR5 archive extraction using node-unrar-js.
   * Filters out directory entries (e.g., "dump_all.bin/") so they never appear as channels.
   */
  app.post('/api/archive/extract', async (req: Request, res: Response) => {
    try {
      const base64 = typeof req.body?.base64 === 'string' ? req.body.base64 : '';
      if (!base64) {
        res.status(400).json({ error: 'لم يتم إرسال بيانات الأرشيف.' });
        return;
      }
      const rawBuffer = Buffer.from(base64, 'base64');
      if (rawBuffer.length > 26 * 1024 * 1024) {
        res.status(413).json({ error: 'حجم الأرشيف كبير جداً (الحد الأقصى 25 ميجابايت).' });
        return;
      }
      const arrayBuf = rawBuffer.buffer.slice(rawBuffer.byteOffset, rawBuffer.byteOffset + rawBuffer.byteLength);
      const extractor = await createExtractorFromData({ data: arrayBuf });
      const extracted = extractor.extract({});
      const files: Array<{ name: string; size: number; base64: string }> = [];

      for (const file of extracted.files) {
        if (file.fileHeader.flags.directory) continue;
        const name = file.fileHeader.name || '';
        if (!name || name.endsWith('/') || name.endsWith('\\')) continue;
        if (!file.extraction) continue;
        const bytes = Buffer.from(file.extraction);
        if (bytes.length === 0 || bytes.length > 20 * 1024 * 1024) continue;
        files.push({
          name,
          size: bytes.length,
          base64: bytes.toString('base64'),
        });
        if (files.length >= 15) break;
      }

      if (files.length === 0) {
        res.status(422).json({ error: 'أرشيف RAR لا يحتوي على ملفات قنوات قابلة للاستخراج.' });
        return;
      }

      res.json({ files });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(422).json({
        error: /encrypted|password/i.test(msg)
          ? 'هذا الأرشيف محمي بكلمة مرور.'
          : 'تعذّر فك ضغط ملف RAR. جرّب فك ضغطه على جهازك ورفع ملف القنوات الداخلي مباشرة.',
      });
    }
  });

  /**
   * Optional AI Arabization endpoint (with dedup + cache + fallback + rate-limit handling).
   */
  app.post('/api/ai/arabize', async (req: Request, res: Response) => {
    try {
      const names = Array.isArray(req.body?.names)
        ? req.body.names.filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 80)
        : [];

      if (names.length === 0) {
        res.json({ translations: {} });
        return;
      }

      const translations: Record<string, string> = {};
      const missing: string[] = [];
      const seenMissing = new Set<string>();

      for (const name of names) {
        const clean = name.trim();
        const cacheKey = `unified::${clean.toLowerCase()}`;
        const cached = arabizeCache.get(cacheKey);
        if (cached) {
          translations[clean] = cached;
        } else if (!seenMissing.has(clean.toLowerCase())) {
          seenMissing.add(clean.toLowerCase());
          missing.push(clean);
        }
      }

      if (missing.length === 0) {
        res.json({ translations, cached: true });
        return;
      }

      const ai = getGeminiClient();

      const jsonResult = await runWithFallback(async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction: `أنت خبير متخصص في أسماء قنوات الستلايت العربية والعالمية. عرّب أسماء القنوات بوضوح وبأسلوب مألوف لمشاهدي الرسيفر العربي. قاعدة إلزامية للاختصارات والحروف الإنجليزية: قم بتعريب كل حرف إنجليزي منفرداً بنطقه العربي مع مسافات بين الحروف، مثل: CN → سي ان، CNN → سي ان ان، BBC → بي بي سي، MBC → ام بي سي، DMC → دي ام سي، CBC → سي بي سي، LBC → ال بي سي، OTV → او تي في، MTV → ام تي في، NTV → ان تي في، OSN → او اس ان، SSC → اس اس سي، TRT → تي ار تي، RT → ار تي، DW → دي دبليو، CNBC → سي ان بي سي، HBO → اتش بي او، TNT → تي ان تي، PNC → بي ان سي، GTV → جي تي في، KTV → كي تي في. أرجع فقط كائن JSON يربط كل اسم أصلي بنفسه حرفياً بالاسم المعرّب الواضح بدون رموز أو شرح إضافي. احتفظ بالأرقام ووسوم الجودة مثل HD أو FHD أو UHD أو 4K إن وجدت.`,
          input: JSON.stringify({ channels: missing }),
          ...(model === 'gemini-helium' ? {} : { generation_config: { thinking_level: 'minimal' } }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      original: { type: 'string' },
                      arabic: { type: 'string' },
                    },
                    required: ['original', 'arabic'],
                  },
                },
              },
              required: ['items'],
            },
          },
          store: false,
        });
        return interaction.output_text || '{}';
      });

      const parsed = parseJsonLoose<{ items?: Array<{ original: string; arabic: string }> }>(
        jsonResult,
        { items: [] }
      );

      for (const item of parsed.items ?? []) {
        if (item?.original && item?.arabic) {
          const orig = item.original.trim();
          const ar = item.arabic.trim();
          if (ar.length > 0 && ar.length <= 60) {
            translations[orig] = ar;
            setArabizeCache(`unified::${orig.toLowerCase()}`, ar);
          }
        }
      }

      res.json({ translations });
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  const classifySourceType = (url: string, name = ''): 'forum' | 'telegram' | 'facebook' | 'web' => {
    const h = `${url} ${name}`.toLowerCase();
    if (/t\.me|telegram\.me|telegram\.dog|تليجرام|تيليجرام/.test(h)) return 'telegram';
    if (/facebook\.com|fb\.com|fb\.watch|فيسبوك|فيس بوك/.test(h)) return 'facebook';
    if (/masrawysat|مصراوى سات|مصراوي سات|star7arab|tunisia-sat|sat-universe|satsupreme|damasat|masrsat|receiver|forum|منتد/.test(h)) return 'forum';
    return 'web';
  };

  /**
   * AI Channel Frequency Finder: returns direct satellite frequency, polarization,
   * symbol rate, FEC, quality, encryption, and last update date.
   */
  app.post('/api/ai/frequency', async (req: Request, res: Response) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 120) : '';
      const satellite = typeof req.body?.satellite === 'string' ? req.body.satellite.trim().slice(0, 60) : 'الكل';
      if (!query || query.length < 2) {
        res.status(400).json({ error: 'اكتب اسم القناة (حرفين على الأقل) للبحث عن ترددها.' });
        return;
      }

      const cacheKey = `freq::${satellite}::${query.toLowerCase()}`;
      const hit = searchCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL) {
        res.json(hit.data);
        return;
      }

      let pending = inFlightSearches.get(cacheKey);
      if (!pending) {
        const satHint = satellite && satellite !== 'الكل' ? ` على قمر ${satellite}` : ' (نايل سات أولاً ثم باقي الأقمار العربية والأوروبية إن وجدت)';
        const gUrl = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
        const directLinks = [
          { title: `LyngSat — تردد ${query}`, url: gUrl(`site:lyngsat.com ${query} frequency`), sourceType: 'web' as const },
          { title: `KingOfSat — تردد ${query}`, url: gUrl(`site:kingofsat.net ${query}`), sourceType: 'web' as const },
          { title: `FlySat — تردد ${query}`, url: gUrl(`site:flysat.com ${query}`), sourceType: 'web' as const },
          { title: `بحث سريع عن التردد — ${query}`, url: gUrl(`تردد قناة ${query}${satellite !== 'الكل' ? ' ' + satellite : ' نايل سات'}`), sourceType: 'web' as const },
        ];

        pending = (async () => {
          const canUseGrounding = Boolean(process.env.GEMINI_API_KEY) && Date.now() >= searchGroundingCooldownUntil;

          if (canUseGrounding) {
            try {
              const ai = getGeminiClient();
              const searchRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'خبير ترددات قنوات الستلايت (نايل سات، بدر، سهيل سات، هوت بيرد، أموس، ياه سات، تركسات). أرجع JSON فقط ببيانات التردد الحقيقية من نتائج البحث (حد أقصى 6 نتائج). لا تخترع روابط.',
                  input: `تردد قناة "${query}"${satHint}.
JSON فقط:
{"items":[{"channelName":"","satellite":"","frequency":"","polar":"H أو V","symbolRate":"","fec":"","quality":"HD أو SD","type":"tv أو radio","encryption":"مفتوحة أو BISS أو مشفرة","updatedAt":"","sourceName":"","sourceUrl":"","notes":""}]}`,
                  tools: [{ type: 'google_search' }],
                  generation_config: { thinking_level: 'minimal' },
                  store: false,
                }),
                4500,
                'SEARCH_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  channelName?: string;
                  satellite?: string;
                  frequency?: string;
                  polar?: string;
                  symbolRate?: string;
                  fec?: string;
                  quality?: string;
                  type?: string;
                  encryption?: string;
                  updatedAt?: string;
                  sourceName?: string;
                  sourceUrl?: string;
                  notes?: string;
                }>;
              }>(searchRes.output_text || '', { items: [] });

              const citations = await extractAndResolveCitations(searchRes.steps as unknown[] | undefined);
              const rawItems = (parsed.items ?? [])
                .filter((i) => i?.channelName && i?.frequency && /\d{4,5}/.test(String(i.frequency)))
                .slice(0, 6);
              const items = await Promise.all(
                rawItems.map(async (item, idx) => {
                  const direct = await resolveDirectUrl(item.sourceUrl);
                  const verifiedUrl = direct || citations[idx]?.url || '';
                  const srcName = String(item.sourceName || citations[idx]?.title || (verifiedUrl ? 'نتيجة بحث مباشرة' : 'استخراج ذكي')).slice(0, 80);
                  const polarRaw = String(item.polar || 'H').toUpperCase();
                  const polar = polarRaw.includes('V') || polarRaw.includes('رأس') || polarRaw.includes('عمود') ? 'V' : 'H';
                  return {
                    id: `freq_${Date.now().toString(36)}_${idx}`,
                    channelName: String(item.channelName).slice(0, 100),
                    satellite: String(item.satellite || 'Nilesat 7°W').slice(0, 60),
                    frequency: String(item.frequency).replace(/[^\d]/g, '').slice(0, 5),
                    polar,
                    symbolRate: String(item.symbolRate || '27500').replace(/[^\d]/g, '').slice(0, 5) || '27500',
                    fec: String(item.fec || '5/6').slice(0, 12),
                    quality: String(item.quality || 'HD').toUpperCase().slice(0, 6),
                    type: String(item.type || 'tv').toLowerCase().includes('radio') ? 'radio' : 'tv',
                    encryption: /unencrypted|free|fta|open/i.test(String(item.encryption || 'مفتوحة'))
                      ? 'مفتوحة'
                      : String(item.encryption || 'مفتوحة').slice(0, 30),
                    updatedAt: String(item.updatedAt || '').slice(0, 40),
                    sourceName: srcName,
                    sourceUrl: verifiedUrl,
                    linkStatus: computeLinkStatus(verifiedUrl),
                    notes: String(item.notes || '').slice(0, 200),
                    isDirectAi: false,
                  };
                })
              );

              if (items.length > 0) {
                const payload = { items, directLinks };
                setSearchCache(cacheKey, payload);
                return payload;
              }
            } catch (err) {
              if (isRateLimitError(err) || (err instanceof Error && err.message === 'SEARCH_TIMEOUT')) {
                searchGroundingCooldownUntil = Date.now() + 300_000;
              }
            }
          }

          // Fast direct AI lookup (no invented URLs)
          if (process.env.GEMINI_API_KEY) {
            try {
              const ai = getGeminiClient();
              const aiRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'أنت خبير ترددات قنوات الستلايت (نايل سات 7W، بدر 26E، سهيل سات 25.5E، هوت بيرد 13E، أموس 4W، ياه سات 52.5E، تركسات 42E). أرجع JSON فقط بالترددات المعروفة والموثقة للقناة المطلوبة (حد أقصى 5 ترددات). لا تخترع ترددات لقنوات غير معروفة — إذا لم تكن متأكداً أرجع items: []. لا تكتب أي روابط.',
                  input: `اسم القناة: "${query}"${satHint}.`,
                  generation_config: { thinking_level: 'minimal' },
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: {
                      type: 'object',
                      properties: {
                        items: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              channelName: { type: 'string' },
                              satellite: { type: 'string' },
                              frequency: { type: 'string' },
                              polar: { type: 'string' },
                              symbolRate: { type: 'string' },
                              fec: { type: 'string' },
                              quality: { type: 'string' },
                              type: { type: 'string' },
                              encryption: { type: 'string' },
                              updatedAt: { type: 'string' },
                              notes: { type: 'string' },
                            },
                            required: ['channelName', 'satellite', 'frequency', 'polar', 'symbolRate'],
                          },
                        },
                      },
                      required: ['items'],
                    },
                  },
                  store: false,
                }),
                10000,
                'FREQ_AI_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  channelName?: string;
                  satellite?: string;
                  frequency?: string;
                  polar?: string;
                  symbolRate?: string;
                  fec?: string;
                  quality?: string;
                  type?: string;
                  encryption?: string;
                  updatedAt?: string;
                  notes?: string;
                }>;
              }>(aiRes.output_text || '', { items: [] });

              const items = (parsed.items ?? [])
                .filter((i) => i?.channelName && i?.frequency && /\d{4,5}/.test(String(i.frequency)))
                .slice(0, 6)
                .map((item, idx) => {
                  const polarRaw = String(item.polar || 'H').toUpperCase();
                  const polar = polarRaw.includes('V') || polarRaw.includes('رأس') || polarRaw.includes('عمود') ? 'V' : 'H';
                  return {
                    id: `freq_${Date.now().toString(36)}_${idx}`,
                    channelName: String(item.channelName).slice(0, 100),
                    satellite: String(item.satellite || 'Nilesat 7°W').slice(0, 60),
                    frequency: String(item.frequency).replace(/[^\d]/g, '').slice(0, 5),
                    polar,
                    symbolRate: String(item.symbolRate || '27500').replace(/[^\d]/g, '').slice(0, 5) || '27500',
                    fec: String(item.fec || '5/6').slice(0, 12),
                    quality: String(item.quality || 'HD').toUpperCase().slice(0, 6),
                    type: String(item.type || 'tv').toLowerCase().includes('radio') ? 'radio' : 'tv',
                    encryption: /unencrypted|free|fta|open/i.test(String(item.encryption || 'مفتوحة'))
                      ? 'مفتوحة'
                      : String(item.encryption || 'مفتوحة').slice(0, 30),
                    updatedAt: String(item.updatedAt || '').slice(0, 40),
                    sourceName: 'استخراج مباشر بالذكاء الاصطناعي',
                    sourceUrl: '',
                    linkStatus: 'no_link' as LinkStatus,
                    notes: String(item.notes || '').slice(0, 200),
                    isDirectAi: true,
                  };
                });

              if (items.length > 0) {
                const payload = {
                  items,
                  directLinks,
                  notice: 'تم جلب التردد مباشرة بالذكاء الاصطناعي — يُفضّل التأكد عند البحث على الريسيفر في حال تم تغيير التردد مؤخراً.',
                };
                setSearchCache(cacheKey, payload);
                return payload;
              }
            } catch {
              // fall through to directLinks
            }
          }

          return {
            items: [],
            directLinks,
            notice: 'لم يُعثر على تردد مؤكد تلقائياً لهذه القناة. يمكنك التحقق عبر الروابط المباشرة بالأسفل.',
          };
        })().finally(() => {
          inFlightSearches.delete(cacheKey);
        });
        inFlightSearches.set(cacheKey, pending);
      }

      const payload = await pending;
      res.json(payload);
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI Firmware Search: returns direct firmware info (version, update date, features)
   * using Google Search grounding when available, or fast direct AI summary otherwise.
   */
  app.post('/api/ai/firmware', async (req: Request, res: Response) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 140) : '';
      const processor = typeof req.body?.processor === 'string' ? req.body.processor.trim().slice(0, 60) : 'الكل';
      const sourceFilter = typeof req.body?.sourceFilter === 'string' ? req.body.sourceFilter : 'all';
      if (!query) {
        res.status(400).json({ error: 'اكتب اسم الجهاز أو المعالج للبحث عن السوفتات.' });
        return;
      }

      const cacheKey = `fw::${processor}::${sourceFilter}::${query.toLowerCase()}`;
      const hit = searchCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL) {
        res.json(hit.data);
        return;
      }

      let pending = inFlightSearches.get(cacheKey);
      if (!pending) {
        const directLinks = buildDirectSearchLinks(query, 'firmware', sourceFilter, processor);
        const targetHint =
          sourceFilter === 'telegram'
            ? 'site:t.me'
            : sourceFilter === 'facebook'
            ? 'site:facebook.com'
            : sourceFilter === 'forum'
            ? 'masrawysat OR star7arab OR tunisia-sat OR sat-universe'
            : 'masrawysat OR star7arab OR tunisia-sat OR sat-universe OR t.me OR facebook.com';

        pending = (async () => {
          const canUseGrounding = Boolean(process.env.GEMINI_API_KEY) && Date.now() >= searchGroundingCooldownUntil;

          if (canUseGrounding) {
            try {
              const ai = getGeminiClient();
              const searchRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'خبير سوفتات ريسيفر. أرجع JSON فقط بمعلومات السوفت وتاريخ التحديث والإصدار وروابط حقيقية من نتائج البحث (حد أقصى 6 نتائج). لا تخترع روابط.',
                  input: `سوفت/دامب "${query}" (${processor}) ${targetHint}.
JSON فقط:
{"items":[{"title":"","receiverType":"","processor":"","version":"","releaseDate":"","features":["",""],"sourceName":"","sourceUrl":"","notes":""}]}`,
                  tools: [{ type: 'google_search' }],
                  generation_config: { thinking_level: 'minimal' },
                  store: false,
                }),
                4500,
                'SEARCH_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  title?: string;
                  receiverType?: string;
                  processor?: string;
                  version?: string;
                  releaseDate?: string;
                  features?: string[];
                  sourceName?: string;
                  sourceUrl?: string;
                  notes?: string;
                }>;
              }>(searchRes.output_text || '', { items: [] });

              const citations = await extractAndResolveCitations(searchRes.steps as unknown[] | undefined);
              const items = await Promise.all(
                (parsed.items ?? []).slice(0, 8).map(async (item, idx) => {
                  const direct = await resolveDirectUrl(item.sourceUrl);
                  const verifiedUrl = direct || citations[idx]?.url || '';
                  const srcName = String(
                    item.sourceName || citations[idx]?.title || (verifiedUrl ? 'مصدر خارجي موثق' : 'بيانات مرجعية — لا يوجد رابط مباشر')
                  ).slice(0, 100);
                  const linkStatus = computeLinkStatus(verifiedUrl);
                return {
                  id: `fw_${Date.now().toString(36)}_${idx}`,
                  title: String(item.title || `${query} — تحديث ${idx + 1}`).slice(0, 180),
                  receiverType: String(item.receiverType || query).slice(0, 80),
                  processor: String(item.processor || processor).slice(0, 80),
                  version: String(item.version || '').slice(0, 60),
                  releaseDate: String(item.releaseDate || '').slice(0, 40),
                  features: Array.isArray(item.features)
                    ? item.features.filter(Boolean).map((f) => String(f).slice(0, 100)).slice(0, 4)
                    : [],
                  sourceName: srcName,
                  sourceUrl: verifiedUrl,
                  linkStatus,
                  sourceType: classifySourceType(verifiedUrl, srcName),
                  notes: String(item.notes || '').slice(0, 300),
                  isDirectAi: false,
                };
              })
              );

              if (items.length > 0 || citations.length > 0) {
                const payload = {
                  items,
                  sources: citations.slice(0, 8),
                  directLinks,
                };
                setSearchCache(cacheKey, payload);
                return payload;
              }
            } catch (err) {
              if (isRateLimitError(err) || (err instanceof Error && err.message === 'SEARCH_TIMEOUT')) {
                searchGroundingCooldownUntil = Date.now() + 300_000;
              }
            }
          }

          // Fast direct AI firmware card (accurate model/processor info + last known update date/version, NO fake download URLs)
          if (process.env.GEMINI_API_KEY) {
            try {
              const ai = getGeminiClient();
              const aiRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'خبير سوفتات ريسيفر. أرجع JSON فقط ببطاقة واحدة أو اثنتين مختصرتين بالعربية تشمل: العنوان، نوع الجهاز، المعالج، سلسلة الإصدار المعروفة، تاريخ آخر تحديث معروف إن كنت متأكداً (وإلا فارغ)، 3 مميزات قصيرة، وملاحظة قصيرة للتمرير الآمن بالفلاشة. لا تخترع روابط تحميل أو أرقام إصدارات وهمية.',
                  input: `جهاز أو معالج: "${query}" (المعالج: ${processor})`,
                  generation_config: { thinking_level: 'minimal' },
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: {
                      type: 'object',
                      properties: {
                        items: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              title: { type: 'string' },
                              receiverType: { type: 'string' },
                              processor: { type: 'string' },
                              version: { type: 'string' },
                              releaseDate: { type: 'string' },
                              features: { type: 'array', items: { type: 'string' } },
                              notes: { type: 'string' },
                            },
                            required: ['title', 'receiverType', 'processor', 'features', 'notes'],
                          },
                        },
                        tip: { type: 'string' },
                      },
                      required: ['items'],
                    },
                  },
                  store: false,
                }),
                10000,
                'FW_AI_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  title?: string;
                  receiverType?: string;
                  processor?: string;
                  version?: string;
                  releaseDate?: string;
                  features?: string[];
                  notes?: string;
                }>;
                tip?: string;
              }>(aiRes.output_text || '', { items: [] });

              const items = (parsed.items ?? []).slice(0, 4).map((item, idx) => ({
                id: `fw_ai_${Date.now().toString(36)}_${idx}`,
                title: String(item.title || query).slice(0, 180),
                receiverType: String(item.receiverType || query).slice(0, 80),
                processor: String(item.processor || processor).slice(0, 80),
                version: String(item.version || '').slice(0, 60),
                releaseDate: String(item.releaseDate || '').slice(0, 40),
                features: Array.isArray(item.features)
                  ? item.features.filter(Boolean).map((f) => String(f).slice(0, 120)).slice(0, 5)
                  : [],
                sourceName: 'ملخص مواصفات ذكي (بدون رابط تحميل)',
                sourceUrl: '',
                linkStatus: 'no_link' as LinkStatus,
                sourceType: 'web' as const,
                notes: String(item.notes || '').slice(0, 300),
                isDirectAi: true,
              }));

              if (items.length > 0) {
                const payload = {
                  items,
                  sources: [],
                  directLinks,
                  tip: String(parsed.tip || '').slice(0, 320),
                  notice: 'لا يتوفر رابط تحميل مباشر لهذا الملخص. راجع بيانات التوافق، ثم استخدم بوابات البحث الخارجية أدناه للعثور على الملف الأصلي.',
                };
                setSearchCache(cacheKey, payload);
                return payload;
              }
            } catch {
              // fall through to directLinks
            }
          }

          return {
            items: [],
            sources: [],
            directLinks,
            notice: 'لم يُعثر على رابط تحميل مباشر مؤكد. تم تجهيز بوابات بحث خارجية في المنتديات وتليجرام وفيسبوك.',
          };
        })().finally(() => {
          inFlightSearches.delete(cacheKey);
        });
        inFlightSearches.set(cacheKey, pending);
      }

      const payload = await pending;
      res.json(payload);
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI BISS Keys Search: returns direct well-known public BISS keys right inside the app
   * (e.g. ENTV / الجزائرية الأرضية) with satellite, frequency, SID, and update date.
   * Never invents random hex keys for unknown/rotating feeds.
   */
  app.post('/api/ai/biss', async (req: Request, res: Response) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 140) : '';
      const sourceFilter = typeof req.body?.sourceFilter === 'string' ? req.body.sourceFilter : 'all';
      if (!query) {
        res.status(400).json({ error: 'اكتب اسم القناة أو القمر للبحث عن شفرات BISS.' });
        return;
      }

      const cacheKey = `biss::${sourceFilter}::${query.toLowerCase()}`;
      const hit = searchCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL) {
        res.json(hit.data);
        return;
      }

      let pending = inFlightSearches.get(cacheKey);
      if (!pending) {
        const directLinks = buildDirectSearchLinks(query, 'biss', sourceFilter);
        const targetHint =
          sourceFilter === 'telegram'
            ? 'site:t.me'
            : sourceFilter === 'facebook'
            ? 'site:facebook.com'
            : sourceFilter === 'forum'
            ? 'masrawysat OR sat-universe OR tunisia-sat OR star7arab'
            : 'masrawysat OR sat-universe OR tunisia-sat OR star7arab OR t.me OR facebook.com';

        pending = (async () => {
          const canUseGrounding = Boolean(process.env.GEMINI_API_KEY) && Date.now() >= searchGroundingCooldownUntil;

          if (canUseGrounding) {
            try {
              const ai = getGeminiClient();
              const searchRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'خبير شفرات BISS وSoftCam. أرجع JSON فقط بشفرات وترددات وتاريخ تحديث حقيقية من نتائج البحث (حد أقصى 8 نتائج). لا تخترع شفرات أو روابط.',
                  input: `شفرة BISS "${query}" ${targetHint}.
JSON فقط:
{"items":[{"channelName":"","satellite":"","frequency":"","polar":"","symbolRate":"","sid":"","key":"16 hex","date":"","sourceName":"","sourceUrl":"","notes":""}]}`,
                  tools: [{ type: 'google_search' }],
                  generation_config: { thinking_level: 'minimal' },
                  store: false,
                }),
                4500,
                'SEARCH_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  channelName?: string;
                  satellite?: string;
                  frequency?: string;
                  polar?: string;
                  symbolRate?: string;
                  sid?: string;
                  key?: string;
                  date?: string;
                  sourceName?: string;
                  sourceUrl?: string;
                  notes?: string;
                }>;
              }>(searchRes.output_text || '', { items: [] });

              const citations = await extractAndResolveCitations(searchRes.steps as unknown[] | undefined);
              const rawItems = (parsed.items ?? [])
                .filter((i) => i?.channelName && i?.key && /[0-9a-fA-F]{8,}/.test(String(i.key).replace(/\s+/g, '')))
                .slice(0, 10);
              const items = await Promise.all(
                rawItems.map(async (item, idx) => {
                  const direct = await resolveDirectUrl(item.sourceUrl);
                  const verifiedUrl = direct || citations[idx]?.url || '';
                  const srcName = String(
                    item.sourceName || citations[idx]?.title || (verifiedUrl ? 'مصدر مباشر' : 'استخراج ذكي')
                  ).slice(0, 100);
                  return {
                    id: `biss_${Date.now().toString(36)}_${idx}`,
                    channelName: String(item.channelName).slice(0, 120),
                    satellite: String(item.satellite || '').slice(0, 80),
                    frequency: String(item.frequency || '').slice(0, 40),
                    polar: String(item.polar || '').slice(0, 10).toUpperCase(),
                    symbolRate: String(item.symbolRate || '').slice(0, 40),
                    sid: String(item.sid || '').slice(0, 20),
                    key: String(item.key).replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 64),
                    date: String(item.date || '').slice(0, 40),
                    sourceName: srcName,
                    sourceUrl: verifiedUrl,
                    linkStatus: computeLinkStatus(verifiedUrl),
                    sourceType: classifySourceType(verifiedUrl, srcName),
                    notes: String(item.notes || '').slice(0, 300),
                    isDirectAi: false,
                  };
                })
              );

              if (items.length > 0 || citations.length > 0) {
                const payload = {
                  items,
                  sources: citations.slice(0, 8),
                  directLinks,
                };
                setSearchCache(cacheKey, payload);
                return payload;
              }
            } catch (err) {
              if (isRateLimitError(err) || (err instanceof Error && err.message === 'SEARCH_TIMEOUT')) {
                searchGroundingCooldownUntil = Date.now() + 300_000;
              }
            }
          }

          // Fast direct AI lookup for widely documented permanent/static public BISS keys ONLY
          // (never fabricates keys for rotating/unknown feeds)
          if (process.env.GEMINI_API_KEY) {
            try {
              const ai = getGeminiClient();
              const aiRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'أنت خبير شفرات BISS وSoftCam المعروفة والثابتة. أرجع JSON فقط بالشفرات العامة المعروفة والثابتة فعلاً والموثقة (مثل القناة الجزائرية الأرضية Programme National / ENTV على نايل سات 7W تردد 11680 H 27500 SID 0001 شفرتها الثابتة 11 00 00 11 00 00 00 00 وغيرها من القنوات ذات شفرات BISS الثابتة المعروفة فقط). ممنوع منعاً باتاً تخمين أو اختراع أي شفرة hex لقناة غير معروفة أو متغيرة (فيد مباريات مثلاً) — في هذه الحالة أرجع items: [] واشرح في tip سبب الحاجة للتحقق اللحظي. لا تكتب أي روابط.',
                  input: `قناة أو قمر: "${query}"`,
                  generation_config: { thinking_level: 'minimal' },
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: {
                      type: 'object',
                      properties: {
                        items: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              channelName: { type: 'string' },
                              satellite: { type: 'string' },
                              frequency: { type: 'string' },
                              polar: { type: 'string' },
                              symbolRate: { type: 'string' },
                              sid: { type: 'string' },
                              key: { type: 'string' },
                              date: { type: 'string' },
                              notes: { type: 'string' },
                            },
                            required: ['channelName', 'satellite', 'frequency', 'polar', 'symbolRate', 'key'],
                          },
                        },
                        tip: { type: 'string' },
                      },
                      required: ['items'],
                    },
                  },
                  store: false,
                }),
                10000,
                'BISS_AI_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  channelName?: string;
                  satellite?: string;
                  frequency?: string;
                  polar?: string;
                  symbolRate?: string;
                  sid?: string;
                  key?: string;
                  date?: string;
                  notes?: string;
                }>;
                tip?: string;
              }>(aiRes.output_text || '', { items: [] });

              const items = (parsed.items ?? [])
                .filter((i) => {
                  const hex = String(i?.key || '').replace(/\s+/g, '');
                  return i?.channelName && /^[0-9a-fA-F]{16}$/.test(hex);
                })
                .slice(0, 6)
                .map((item, idx) => {
                  const formattedKey = String(item.key)
                    .replace(/\s+/g, '')
                    .toUpperCase()
                    .replace(/(.{2})/g, '$1 ')
                    .trim();
                  return {
                    id: `biss_ai_${Date.now().toString(36)}_${idx}`,
                    channelName: String(item.channelName).slice(0, 120),
                    satellite: String(item.satellite || '').slice(0, 80),
                    frequency: String(item.frequency || '').slice(0, 40),
                    polar: String(item.polar || '').slice(0, 10).toUpperCase(),
                    symbolRate: String(item.symbolRate || '').slice(0, 40),
                    sid: String(item.sid || '').slice(0, 20),
                    key: formattedKey,
                    date: String(item.date || '').slice(0, 40),
                    sourceName: 'استخراج ذكي مباشر',
                    sourceUrl: '',
                    linkStatus: 'no_link' as LinkStatus,
                    sourceType: 'web' as const,
                    notes: String(item.notes || '').slice(0, 300),
                    isDirectAi: true,
                  };
                });

              if (items.length > 0) {
                const payload = {
                  items,
                  sources: [],
                  directLinks,
                  tip: String(parsed.tip || '').slice(0, 320),
                  notice: 'تم جلب الشفرة مباشرة داخل التطبيق — يمكنك نسخها أو تصدير ملف SoftCam.Key فوراً.',
                };
                setSearchCache(cacheKey, payload);
                return payload;
              }
              if (parsed.tip) {
                return {
                  items: [],
                  sources: [],
                  directLinks,
                  tip: String(parsed.tip).slice(0, 320),
                  notice: 'هذه القناة قد تعتمد على شفرة متغيرة لحظياً — تحقق منها عبر الروابط المباشرة بالأسفل.',
                };
              }
            } catch {
              // fall through to directLinks
            }
          }

          return {
            items: [],
            sources: [],
            directLinks,
            notice: 'يمكنك جلب أحدث شفرة لحظية عبر الروابط المباشرة بالأسفل.',
          };
        })().finally(() => {
          inFlightSearches.delete(cacheKey);
        });
        inFlightSearches.set(cacheKey, pending);
      }

      const payload = await pending;
      res.json(payload);
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI Latest Channel Lists Search: returns structured info about latest channel lists
   * (Arabic, motorized, fixed, English) with update date, satellites, and verified download links.
   */
  app.post('/api/ai/channel-lists', async (req: Request, res: Response) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 140) : '';
      const processor = typeof req.body?.processor === 'string' ? req.body.processor.trim().slice(0, 60) : 'الكل';
      const listType = typeof req.body?.listType === 'string' ? req.body.listType.trim().slice(0, 30) : 'الكل';
      const sourceFilter = typeof req.body?.sourceFilter === 'string' ? req.body.sourceFilter : 'all';
      if (!query) {
        res.status(400).json({ error: 'اكتب نوع الجهاز أو المعالج للبحث عن أحدث ملف قنوات.' });
        return;
      }

      const cacheKey = `chlist::${processor}::${listType}::${sourceFilter}::${query.toLowerCase()}`;
      const hit = searchCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL) {
        res.json(hit.data);
        return;
      }

      let pending = inFlightSearches.get(cacheKey);
      if (!pending) {
        const cleanProc = processor && processor !== 'الكل' ? ` ${processor}` : '';
        const cleanType = listType && listType !== 'الكل' ? ` ${listType}` : '';
        const searchTerm = `ملف قنوات ${query}${cleanProc}${cleanType}`.trim();
        const gUrl = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
        const allDirectLinks: Array<{ title: string; url: string; sourceType: 'forum' | 'telegram' | 'facebook' | 'web' }> = [
          { title: `مصراوي سات — ${searchTerm}`, url: gUrl(`site:masrawysat.com ${query}${cleanProc}`), sourceType: 'forum' },
          { title: `تونيزيا سات — ${searchTerm}`, url: gUrl(`site:tunisia-sat.com ${query}${cleanProc}`), sourceType: 'forum' },
          { title: `Sat-Universe — ${query} channel list`, url: gUrl(`site:sat-universe.com ${query}${cleanProc} channel list`), sourceType: 'forum' },
          { title: `قنوات تليجرام — ${searchTerm}`, url: gUrl(`site:t.me ${query}${cleanProc} قنوات`), sourceType: 'telegram' },
          { title: `مجموعات فيسبوك — ${searchTerm}`, url: gUrl(`site:facebook.com ${query}${cleanProc} ملف قنوات`), sourceType: 'facebook' },
          { title: `بحث شامل بالملفات — ${searchTerm}`, url: gUrl(`${searchTerm} تحميل`), sourceType: 'web' },
        ];
        const directLinks =
          sourceFilter === 'forum'
            ? allDirectLinks.filter((l) => l.sourceType === 'forum')
            : sourceFilter === 'telegram'
            ? allDirectLinks.filter((l) => l.sourceType === 'telegram' || l.sourceType === 'web')
            : sourceFilter === 'facebook'
            ? allDirectLinks.filter((l) => l.sourceType === 'facebook' || l.sourceType === 'web')
            : allDirectLinks;

        const targetHint =
          sourceFilter === 'telegram'
            ? 'site:t.me'
            : sourceFilter === 'facebook'
            ? 'site:facebook.com'
            : sourceFilter === 'forum'
            ? 'masrawysat OR star7arab OR tunisia-sat OR sat-universe'
            : 'masrawysat OR star7arab OR tunisia-sat OR sat-universe OR t.me OR facebook.com';

        pending = (async () => {
          const canUseGrounding = Boolean(process.env.GEMINI_API_KEY) && Date.now() >= searchGroundingCooldownUntil;

          if (canUseGrounding) {
            try {
              const ai = getGeminiClient();
              const searchRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'خبير ملفات قنوات ريسيفر (عربي، متحرك، ثابت، إسلامي). أرجع JSON فقط بروابط حقيقية وتاريخ التحديث من نتائج البحث (حد أقصى 6 نتائج). لا تخترع روابط.',
                  input: `أحدث ملف قنوات "${query}" (${processor} / ${listType}) ${targetHint}.
JSON فقط:
{"items":[{"title":"","receiverType":"","processor":"","listType":"","satellites":[""],"channelCount":"","releaseDate":"","features":["",""],"sourceName":"","sourceUrl":"","notes":""}]}`,
                  tools: [{ type: 'google_search' }],
                  generation_config: { thinking_level: 'minimal' },
                  store: false,
                }),
                4500,
                'SEARCH_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  title?: string;
                  receiverType?: string;
                  processor?: string;
                  listType?: string;
                  satellites?: string[];
                  channelCount?: string;
                  releaseDate?: string;
                  features?: string[];
                  sourceName?: string;
                  sourceUrl?: string;
                  notes?: string;
                }>;
              }>(searchRes.output_text || '', { items: [] });

              const citations = await extractAndResolveCitations(searchRes.steps as unknown[] | undefined);
              const items = await Promise.all(
                (parsed.items ?? []).slice(0, 6).map(async (item, idx) => {
                  const direct = await resolveDirectUrl(item.sourceUrl);
                  const verifiedUrl = direct || citations[idx]?.url || '';
                  const srcName = String(
                    item.sourceName || citations[idx]?.title || (verifiedUrl ? 'مصدر خارجي موثق' : 'بيانات مرجعية — لا يوجد رابط مباشر')
                  ).slice(0, 100);
                  const linkStatus = computeLinkStatus(verifiedUrl);
                return {
                  id: `chlist_${Date.now().toString(36)}_${idx}`,
                  title: String(item.title || `ملف قنوات ${query}`).slice(0, 180),
                  receiverType: String(item.receiverType || query).slice(0, 80),
                  processor: String(item.processor || processor).slice(0, 80),
                  listType: String(item.listType || listType).slice(0, 30),
                  satellites: Array.isArray(item.satellites)
                    ? item.satellites.filter(Boolean).map((s) => String(s).slice(0, 40)).slice(0, 6)
                    : [],
                  channelCount: String(item.channelCount || '').slice(0, 40),
                  releaseDate: String(item.releaseDate || '').slice(0, 40),
                  features: Array.isArray(item.features)
                    ? item.features.filter(Boolean).map((f) => String(f).slice(0, 100)).slice(0, 4)
                    : [],
                  sourceName: srcName,
                  sourceUrl: verifiedUrl,
                  linkStatus,
                  sourceType: classifySourceType(verifiedUrl, srcName),
                  notes: String(item.notes || '').slice(0, 300),
                  isDirectAi: false,
                };
              })
              );

              if (items.length > 0) {
                const payload = { items, directLinks };
                setSearchCache(cacheKey, payload);
                return payload;
              }
            } catch (err) {
              if (isRateLimitError(err) || (err instanceof Error && err.message === 'SEARCH_TIMEOUT')) {
                searchGroundingCooldownUntil = Date.now() + 300_000;
              }
            }
          }

          if (process.env.GEMINI_API_KEY) {
            try {
              const ai = getGeminiClient();
              const aiRes = await withTimeout(
                ai.interactions.create({
                  model: 'gemini-3.5-flash-lite',
                  system_instruction:
                    'خبير ملفات قنوات ريسيفرات الستلايت (صن بلاس، GX، داكي، ALi، مونتاج، ستارسات، تايجر، إنيجما 2). أرجع JSON فقط ببطاقة واحدة أو اثنتين مختصرتين لأفضل صيغ ومواصفات ملف القنوات المناسب للجهاز المطلوب تشمل: العنوان، نوع الجهاز، المعالج، نوع الملف (عربي/متحرك/ثابت/إنجليزي)، الأقمار الشائعة داخل الملف، الصيغة المناسبة للرفع (مثل .bin / .sdx / .xml)، تاريخ آخر تحديث معروف إن كنت متأكداً وإلا فارغ، 3 مميزات قصيرة، وملاحظة لتمرير الملف بأمان. لا تخترع روابط تحميل.',
                  input: `جهاز أو معالج: "${query}" | المعالج: ${processor} | النوع: ${listType}`,
                  generation_config: { thinking_level: 'minimal' },
                  response_format: {
                    type: 'text',
                    mime_type: 'application/json',
                    schema: {
                      type: 'object',
                      properties: {
                        items: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              title: { type: 'string' },
                              receiverType: { type: 'string' },
                              processor: { type: 'string' },
                              listType: { type: 'string' },
                              satellites: { type: 'array', items: { type: 'string' } },
                              channelCount: { type: 'string' },
                              releaseDate: { type: 'string' },
                              features: { type: 'array', items: { type: 'string' } },
                              notes: { type: 'string' },
                            },
                            required: ['title', 'receiverType', 'processor', 'listType', 'satellites', 'features', 'notes'],
                          },
                        },
                        tip: { type: 'string' },
                      },
                      required: ['items'],
                    },
                  },
                  store: false,
                }),
                10000,
                'CHLIST_AI_TIMEOUT'
              );

              const parsed = parseJsonLoose<{
                items?: Array<{
                  title?: string;
                  receiverType?: string;
                  processor?: string;
                  listType?: string;
                  satellites?: string[];
                  channelCount?: string;
                  releaseDate?: string;
                  features?: string[];
                  notes?: string;
                }>;
                tip?: string;
              }>(aiRes.output_text || '', { items: [] });

              const items = (parsed.items ?? []).slice(0, 4).map((item, idx) => ({
                id: `chlist_ai_${Date.now().toString(36)}_${idx}`,
                title: String(item.title || `ملف قنوات ${query}`).slice(0, 180),
                receiverType: String(item.receiverType || query).slice(0, 80),
                processor: String(item.processor || processor).slice(0, 80),
                listType: String(item.listType || listType).slice(0, 30),
                satellites: Array.isArray(item.satellites)
                  ? item.satellites.filter(Boolean).map((s) => String(s).slice(0, 40)).slice(0, 6)
                  : [],
                channelCount: String(item.channelCount || '').slice(0, 40),
                releaseDate: String(item.releaseDate || '').slice(0, 40),
                features: Array.isArray(item.features)
                  ? item.features.filter(Boolean).map((f) => String(f).slice(0, 120)).slice(0, 4)
                  : [],
                sourceName: 'ملخص مواصفات ذكي (بدون رابط تحميل)',
                sourceUrl: '',
                linkStatus: 'no_link' as LinkStatus,
                sourceType: 'web' as const,
                notes: String(item.notes || '').slice(0, 300),
                isDirectAi: true,
              }));

              if (items.length > 0) {
                const payload = {
                  items,
                  directLinks,
                  tip: String(parsed.tip || '').slice(0, 320),
                  notice: 'لا يتوفر رابط تحميل مباشر لهذا الملخص — هذه مواصفات الصيغة والتوافق فقط. استخدم بوابات البحث الخارجية أدناه لجلب الملف الأصلي.',
                };
                setSearchCache(cacheKey, payload);
                return payload;
              }
            } catch {
              // fall through to directLinks
            }
          }

          return {
            items: [],
            directLinks,
            notice: 'لم يُعثر على رابط تحميل مباشر مؤكد. تم تجهيز بوابات بحث خارجية في المنتديات وتليجرام وفيسبوك.',
          };
        })().finally(() => {
          inFlightSearches.delete(cacheKey);
        });
        inFlightSearches.set(cacheKey, pending);
      }

      const payload = await pending;
      res.json(payload);
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI File Analysis & Diagnostics: identifies device/format, spots issues,
   * and returns actionable fixes + pre-save improvement suggestions.
   */
  app.post('/api/ai/analyze-file', async (req: Request, res: Response) => {
    try {
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.slice(0, 120) : 'ملف قنوات';
      const detectedFormat = typeof req.body?.detectedFormat === 'string' ? req.body.detectedFormat.slice(0, 120) : 'غير محدد';
      const stats = req.body?.stats && typeof req.body.stats === 'object' ? req.body.stats : {};
      const sampleChannels = Array.isArray(req.body?.sampleChannels)
        ? req.body.sampleChannels.slice(0, 50).map((c: unknown) => String(c).slice(0, 80))
        : [];
      const sampleSatellites = Array.isArray(req.body?.sampleSatellites)
        ? req.body.sampleSatellites.slice(0, 20).map((s: unknown) => String(s).slice(0, 60))
        : [];
      const localIssues = Array.isArray(req.body?.localIssues)
        ? req.body.localIssues.slice(0, 20).map((i: unknown) => String(i).slice(0, 160))
        : [];

      const ai = getGeminiClient();
      const raw = await runWithFallback(async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction:
            'أنت مهندس خبير في ملفات قنوات الستلايت (Sunplus, GX, ALi, Daki, Montage, Enigma2, Samsung/LG/Sony Smart TV). حلّل الملخص المرسل واقترح تشخيصاً عملياً دقيقاً بالعربية بدون اختراع معلومات غير موجودة في المدخلات. أرجع JSON فقط.',
          input: JSON.stringify({
            fileName,
            detectedFormat,
            stats,
            sampleSatellites,
            sampleChannels,
            localIssues,
          }),
          ...(model === 'gemini-helium' ? {} : { generation_config: { thinking_level: 'minimal' } }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                identifiedDevice: { type: 'string' },
                formatAssessment: { type: 'string' },
                healthScore: { type: 'number' },
                issues: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      severity: { type: 'string' },
                      title: { type: 'string' },
                      suggestion: { type: 'string' },
                    },
                    required: ['severity', 'title', 'suggestion'],
                  },
                },
                preSaveTips: { type: 'array', items: { type: 'string' } },
              },
              required: ['identifiedDevice', 'formatAssessment', 'healthScore', 'issues', 'preSaveTips'],
            },
          },
          store: false,
        });
        return interaction.output_text || '{}';
      });

      const parsed = parseJsonLoose(raw, {
        identifiedDevice: detectedFormat,
        formatAssessment: 'تعذر إكمال التحليل الذكي حالياً، راجع الفحص المحلي.',
        healthScore: 70,
        issues: [],
        preSaveTips: [],
      });
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI Batch Channel Classifier for the 12 unified sorting categories.
   */
  app.post('/api/ai/classify-channels', async (req: Request, res: Response) => {
    try {
      const names = Array.isArray(req.body?.names)
        ? req.body.names.filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 120)
        : [];
      if (names.length === 0) {
        res.json({ classifications: {} });
        return;
      }

      const ai = getGeminiClient();
      const raw = await runWithFallback(async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction:
            'صنّف كل قناة فضائية إلى فئة واحدة فقط من القائمة: religion, news, kids, general, drama, movies_ar, movies_en, sports, docs, cooking, music, radio, other. أرجع JSON فقط.',
          input: JSON.stringify({ channels: names }),
          ...(model === 'gemini-helium' ? {} : { generation_config: { thinking_level: 'minimal' } }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      category: { type: 'string' },
                    },
                    required: ['name', 'category'],
                  },
                },
              },
              required: ['items'],
            },
          },
          store: false,
        });
        return interaction.output_text || '{}';
      });

      const parsed = parseJsonLoose<{ items?: Array<{ name: string; category: string }> }>(raw, { items: [] });
      const allowed = new Set([
        'religion', 'news', 'kids', 'general', 'drama', 'movies_ar',
        'movies_en', 'sports', 'docs', 'cooking', 'music', 'radio', 'other',
      ]);
      const classifications: Record<string, string> = {};
      for (const item of parsed.items ?? []) {
        if (item?.name && item?.category && allowed.has(item.category)) {
          classifications[item.name] = item.category;
        }
      }
      res.json({ classifications });
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * Returns caller's real client IP (works behind reverse proxies / Cloud Run).
   */
  app.get('/api/client-ip', (req: Request, res: Response) => {
    const xff = req.headers['x-forwarded-for'];
    const raw =
      (Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : '') ||
      req.ip ||
      req.socket?.remoteAddress ||
      '';
    const ip = raw.trim().replace(/^::ffff:/, '').slice(0, 64);
    res.json({ ip });
  });

  /**
   * Ultra-Fast ChatGPT-style Streaming General + Satellite AI Assistant.
   * Streams incremental text deltas via SSE with minimal thinking latency.
   */
  app.post('/api/ai/assistant', async (req: Request, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 2000) : '';
    const wantsStream = req.body?.stream !== false;
    const history = Array.isArray(req.body?.history)
      ? req.body.history.slice(-8).map((h: { role?: string; text?: string }) => ({
          role: h?.role === 'assistant' ? 'assistant' : 'user',
          text: String(h?.text || '').slice(0, 700),
        }))
      : [];
    const contextSummary = typeof req.body?.context === 'string' ? req.body.context.slice(0, 350) : '';
    if (!question) {
      res.status(400).json({ error: 'اكتب سؤالك أولاً.' });
      return;
    }

    const ai = getGeminiClient();
    const convo = history
      .slice(0, -1)
      .map((h: { role: string; text: string }) => `${h.role === 'assistant' ? 'مساعد' : 'مستخدم'}: ${h.text}`)
      .join('\n');
    const prompt = [
      contextSummary ? `[سياق: ${contextSummary}]` : '',
      convo ? convo : '',
      `السؤال: ${question}`,
    ]
      .filter(Boolean)
      .join('\n');

    const systemInstruction =
      'اسمك "مساعد EditSat" فقط. إذا سألك المستخدم من أنت أو ما اسمك أجب بجملة واحدة قصيرة باسمك فقط: "أنا مساعد EditSat." دون أي تفاصيل تقنية أو حديث عن نماذج أو شركات أو مطورين. في باقي الأسئلة أجب باللغة العربية بسرعة ووضوح واختصار ذكي على أي سؤال في أي مجال (عامة، برمجة، كتابة، رسيفرات، ستلايت، تعديل سوفتات، ترددات، قنوات). لا تخترع روابط تحميل وهمية.';

    if (!wantsStream) {
      try {
        const reply = await runWithFallback(
          async (model) => {
            const interaction = await ai.interactions.create({
              model,
              system_instruction: systemInstruction,
              input: prompt,
              generation_config: {
                thinking_level: 'minimal',
              },
              store: false,
            });
            return interaction.output_text || '';
          },
          ['gemini-helium', 'gemini-3.5-flash-lite']
        );
        res.json({ reply });
      } catch (err) {
        const { status, message } = formatArabicError(err);
        res.status(status).json({ error: message });
      }
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    const models = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;
    let lastErr: unknown = null;
    let emittedAny = false;

    for (const model of models) {
      try {
        const stream = await ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: prompt,
          stream: true,
          generation_config: {
            thinking_level: 'minimal',
          },
          store: false,
        });
        for await (const event of stream) {
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            emittedAny = true;
            writeEvent({ delta: event.delta.text });
          }
        }
        writeEvent({ done: true });
        res.end();
        return;
      } catch (err) {
        lastErr = err;
        if (emittedAny) {
          writeEvent({ done: true });
          res.end();
          return;
        }
      }
    }

    const { message } = formatArabicError(lastErr);
    writeEvent({ error: message, done: true });
    res.end();
  });

  /**
   * Universal AI Firmware Modification Guide (works for any receiver chipset/model).
   */
  app.post('/api/ai/firmware-guide', async (req: Request, res: Response) => {
    try {
      const device = typeof req.body?.device === 'string' ? req.body.device.trim().slice(0, 140) : '';
      const task = typeof req.body?.task === 'string' ? req.body.task.trim().slice(0, 500) : '';
      const fileInfo = typeof req.body?.fileInfo === 'string' ? req.body.fileInfo.trim().slice(0, 300) : '';
      if (!device && !task) {
        res.status(400).json({ error: 'اكتب نوع الجهاز أو التعديل المطلوب على السوفت.' });
        return;
      }

      const ai = getGeminiClient();
      const prompt = [
        device ? `الجهاز / المعالج: ${device}` : 'الجهاز: أي ريسيفر (غير محدد)',
        task ? `المطلوب على السوفت: ${task}` : 'المطلوب: شرح تعديل السوفت بأمان (اللوجو / القائمة / نقل القنوات)',
        fileInfo ? `بيانات الملف المرفوع: ${fileInfo}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const guide = await runWithFallback(
        async (model) => {
          const interaction = await ai.interactions.create({
            model,
            system_instruction:
              'أنت خبير هندسة وتعديل سوفتات جميع أجهزة الريسيفر (Sunplus, GX, ALi, Daki, Montage, Starsat, Tiger, Enigma2, Android DVB وغيرها). قدّم خطة عملية واضحة ومنظمة بالعربية لتنفيذ التعديل المطلوب (تعديل لوجو الإقلاع، تغيير شكل القائمة والسكين، نقل/دمج ملف القنوات والشفرات داخل السوفت، أو فك وإعادة ضغط السوفت)، مع تحديد الأدوات المناسبة إن وجدت ونقاط الأمان والنسخ الاحتياطي وتجنّب اللمبة الحمراء. لا تخترع روابط تحميل وهمية.',
            input: prompt,
            generation_config: {
              max_output_tokens: 900,
              ...(model === 'gemini-helium' ? {} : { thinking_level: 'minimal' }),
            },
            store: false,
          });
          return interaction.output_text || 'تعذر توليد الدليل حالياً.';
        },
        ['gemini-helium', 'gemini-3.5-flash-lite']
      );

      res.json({ guide });
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI Device Info Lookup (SD/HD/4K receivers, Smart TVs, Sat Finders).
   * Strictly never fabricates download URLs.
   */
  app.post('/api/ai/device-info', async (req: Request, res: Response) => {
    try {
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 120) : '';
      if (!query || query.length < 2) {
        res.status(400).json({ error: 'اكتب اسم الجهاز أو الموديل.' });
        return;
      }

      const ai = getGeminiClient();
      const raw = await runWithFallback(async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction:
            'خبير أجهزة الستلايت (بما فيها أجهزة SD القديمة، وأجهزة HD و4K والشاشات الذكية). أرجع معلومات فنية حقيقية وموثوقة بالعربية كـ JSON فقط. إذا لم تكن متأكداً من معلومة اكتبها فارغة أو "غير مؤكد". ممنوع اختراع روابط تحميل.',
          input: `الموديل أو الجهاز المطلوب: "${query}"`,
          ...(model === 'gemini-helium' ? {} : { generation_config: { thinking_level: 'minimal' } }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                brand: { type: 'string' },
                model: { type: 'string' },
                category: { type: 'string' },
                era: { type: 'string' },
                chipset: { type: 'string' },
                system: { type: 'string' },
                supportedFormats: { type: 'array', items: { type: 'string' } },
                latestFirmware: { type: 'string' },
                releaseDate: { type: 'string' },
                secretMenuCode: { type: 'string' },
                updateInstructions: { type: 'string' },
                changelog: { type: 'string' },
                notes: { type: 'string' },
              },
              required: ['brand', 'model', 'category', 'era', 'chipset', 'supportedFormats', 'notes'],
            },
          },
          store: false,
        });
        return interaction.output_text || '{}';
      });

      const parsed = parseJsonLoose<Record<string, unknown>>(raw, {});
      res.json({ device: parsed, linkStatus: 'no_link' });
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * AI Satellite Transponders Lookup (new & legacy transponders).
   */
  app.post('/api/ai/satellite-tps', async (req: Request, res: Response) => {
    try {
      const satellite = typeof req.body?.satellite === 'string' ? req.body.satellite.trim().slice(0, 100) : '';
      if (!satellite || satellite.length < 2) {
        res.status(400).json({ error: 'اكتب اسم القمر الصناعي.' });
        return;
      }

      const cacheKey = `sattps::${satellite.toLowerCase()}`;
      const hit = searchCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < SEARCH_CACHE_TTL) {
        res.json(hit.data);
        return;
      }

      const ai = getGeminiClient();
      const raw = await runWithFallback(async (model) => {
        const interaction = await ai.interactions.create({
          model,
          system_instruction:
            'خبير ترددات الأقمار الصناعية. أرجع أبرز الترددات الجديدة والقديمة المعروفة للقمر المطلوب (حتى 20 تردد) مع الاستقطاب ومعدل الترميز وFEC وأبرز القنوات وحالة التردد (نشط/قديم) كـ JSON فقط. لا تخترع روابط.',
          input: `القمر الصناعي: "${satellite}"`,
          ...(model === 'gemini-helium' ? {} : { generation_config: { thinking_level: 'minimal' } }),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                orbitalPosition: { type: 'string' },
                coverage: { type: 'string' },
                updatedDate: { type: 'string' },
                transponders: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      frequency: { type: 'string' },
                      polar: { type: 'string' },
                      symbolRate: { type: 'string' },
                      fec: { type: 'string' },
                      category: { type: 'string' },
                      status: { type: 'string' },
                      channels: { type: 'array', items: { type: 'string' } },
                    },
                    required: ['frequency', 'polar', 'symbolRate'],
                  },
                },
              },
              required: ['name', 'orbitalPosition', 'transponders'],
            },
          },
          store: false,
        });
        return interaction.output_text || '{}';
      });

      const parsed = parseJsonLoose<Record<string, unknown>>(raw, { name: satellite, transponders: [] });
      setSearchCache(cacheKey, parsed);
      res.json(parsed);
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EditSat server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
