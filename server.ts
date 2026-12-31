import { GoogleGenAI } from '@google/genai';
import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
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

// Dedicated v1beta client for free audio transcription (gemini-3.5-transcribe) & natural TTS (gemini-3.8-flash-lite-tts)
let cachedAudioAi: GoogleGenAI | null = null;
function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('مفتاح خدمة الذكاء الاصطناعي غير متاح حالياً في إعدادات الخادم.');
  }
  if (!cachedAudioAi) {
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioAi;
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
        ? req.body.names.filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0).slice(0, 120)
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

      const jsonResult = await runWithFallback(
        async (model) => {
          const interaction = await ai.interactions.create({
            model,
            system_instruction: `خبير أسماء قنوات الستلايت. عرّب أسماء القنوات بوضوح ومباشرة لمشاهدي الرسيفر العربي. الاختصارات الإنجليزية تُعرّب حرفاً بحرف بمسافة: CN→سي ان، CNN→سي ان ان، BBC→بي بي سي، MBC→ام بي سي، DMC→دي ام سي، CBC→سي بي سي، LBC→ال بي سي، OSN→او اس ان، SSC→اس اس سي، TRT→تي ار تي، RT→ار تي، DW→دي دبليو، HBO→اتش بي او، TNT→تي ان تي. احتفظ بالأرقام ووسوم الجودة (HD/FHD/UHD/4K). أرجع JSON فقط بدون شرح.`,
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
        },
        ['gemini-3.5-flash-lite', 'gemini-helium']
      );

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

  // =========================================================================
  // Server-side Owner Password Authentication (no hardcoded passwords!)
  // Uses OWNER_PASSWORD env var if set; otherwise stores a salted scrypt hash
  // in data/owner-auth.json (mode 0600) configured via one-time setup.
  // =========================================================================
  const OWNER_AUTH_FILE = path.join(__dirname, 'data', 'owner-auth.json');
  const OWNER_SESSIONS_FILE = path.join(__dirname, 'data', 'owner-sessions.json');
  const OWNER_COOKIE_NAME = 'editsat_owner_sid';
  const OWNER_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const OWNER_RATE_WINDOW_MS = 5 * 60 * 1000;
  const OWNER_RATE_MAX_ATTEMPTS = 8;

  type OwnerAuthStore = {
    saltHex: string;
    hashHex: string;
    updatedAt: string;
  };

  type OwnerSessionMap = Record<string, number>;

  const sha256TokenHash = (token: string): string =>
    crypto.createHash('sha256').update(token, 'utf8').digest('hex');

  const readOwnerSessionsFromDisk = (): Map<string, number> => {
    const map = new Map<string, number>();
    try {
      if (!fs.existsSync(OWNER_SESSIONS_FILE)) return map;
      const raw = JSON.parse(fs.readFileSync(OWNER_SESSIONS_FILE, 'utf8')) as OwnerSessionMap;
      const now = Date.now();
      for (const [k, exp] of Object.entries(raw || {})) {
        if (/^[a-f0-9]{64}$/i.test(k) && typeof exp === 'number' && exp > now) {
          map.set(k, exp);
        }
      }
    } catch {
      // ignore corrupted session file
    }
    return map;
  };

  const writeOwnerSessionsToDisk = (map: Map<string, number>): void => {
    try {
      const dir = path.dirname(OWNER_SESSIONS_FILE);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const obj: OwnerSessionMap = {};
      const now = Date.now();
      for (const [k, exp] of map) {
        if (exp > now) obj[k] = exp;
      }
      const tmpPath = `${OWNER_SESSIONS_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(obj), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, OWNER_SESSIONS_FILE);
      try {
        fs.chmodSync(OWNER_SESSIONS_FILE, 0o600);
      } catch {
        // ignore on platforms without chmod
      }
    } catch {
      // ignore write errors
    }
  };

  const ownerSessions = readOwnerSessionsFromDisk();
  const ownerLoginAttempts = new Map<string, { count: number; resetAt: number }>();

  const isHttpsRequest = (req: Request): boolean => {
    const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return Boolean(req.secure || proto.includes('https'));
  };

  const setOwnerSessionCookie = (req: Request, res: Response, rawToken: string): void => {
    const maxAgeSec = Math.floor(OWNER_TOKEN_TTL_MS / 1000);
    const attrs = isHttpsRequest(req)
      ? `HttpOnly; Path=/; SameSite=None; Secure; Max-Age=${maxAgeSec}`
      : `HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}`;
    res.setHeader('Set-Cookie', `${OWNER_COOKIE_NAME}=${rawToken}; ${attrs}`);
  };

  const clearOwnerSessionCookie = (req: Request, res: Response): void => {
    const attrs = isHttpsRequest(req)
      ? 'HttpOnly; Path=/; SameSite=None; Secure; Max-Age=0'
      : 'HttpOnly; Path=/; SameSite=Lax; Max-Age=0';
    res.setHeader('Set-Cookie', `${OWNER_COOKIE_NAME}=; ${attrs}`);
  };

  const extractCookieToken = (req: Request): string | null => {
    const header = req.headers.cookie;
    if (typeof header !== 'string' || !header) return null;
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const name = part.slice(0, idx).trim();
      if (name === OWNER_COOKIE_NAME) {
        const val = part.slice(idx + 1).trim();
        return /^[a-f0-9]{32,128}$/i.test(val) ? val : null;
      }
    }
    return null;
  };

  const getClientIp = (req: Request): string => {
    const xff = req.headers['x-forwarded-for'];
    const raw =
      (Array.isArray(xff) ? xff[0] : typeof xff === 'string' ? xff.split(',')[0] : '') ||
      req.ip ||
      req.socket?.remoteAddress ||
      'unknown';
    return raw.trim().replace(/^::ffff:/, '').slice(0, 64) || 'unknown';
  };

  const hashPasswordScrypt = (password: string): OwnerAuthStore => {
    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync(password, salt, 64);
    return {
      saltHex: salt.toString('hex'),
      hashHex: derived.toString('hex'),
      updatedAt: new Date().toISOString(),
    };
  };

  const verifyPasswordScrypt = (password: string, store: OwnerAuthStore): boolean => {
    try {
      const salt = Buffer.from(store.saltHex, 'hex');
      const expected = Buffer.from(store.hashHex, 'hex');
      if (salt.length === 0 || expected.length === 0) return false;
      const derived = crypto.scryptSync(password, salt, expected.length);
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  };

  const verifyPasswordPlainTimingSafe = (candidate: string, expected: string): boolean => {
    const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
    const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
    return crypto.timingSafeEqual(a, b);
  };

  const readOwnerAuthStore = (): OwnerAuthStore | null => {
    try {
      if (!fs.existsSync(OWNER_AUTH_FILE)) return null;
      const raw = JSON.parse(fs.readFileSync(OWNER_AUTH_FILE, 'utf8')) as Partial<OwnerAuthStore>;
      if (typeof raw?.saltHex === 'string' && typeof raw?.hashHex === 'string' && raw.saltHex && raw.hashHex) {
        return {
          saltHex: raw.saltHex,
          hashHex: raw.hashHex,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
        };
      }
      return null;
    } catch {
      return null;
    }
  };

  const writeOwnerAuthStore = (store: OwnerAuthStore): void => {
    const dir = path.dirname(OWNER_AUTH_FILE);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${OWNER_AUTH_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, OWNER_AUTH_FILE);
    try {
      fs.chmodSync(OWNER_AUTH_FILE, 0o600);
    } catch {
      // ignore on platforms that don't support chmod
    }
  };

  const getOwnerPasswordSource = (): 'env' | 'store' | 'unset' => {
    if (process.env.OWNER_PASSWORD && process.env.OWNER_PASSWORD.trim().length > 0) return 'env';
    if (readOwnerAuthStore()) return 'store';
    return 'unset';
  };

  const issueOwnerToken = (): string => {
    const now = Date.now();
    for (const [hashKey, exp] of ownerSessions) {
      if (exp <= now) ownerSessions.delete(hashKey);
    }
    const token = crypto.randomBytes(32).toString('hex');
    ownerSessions.set(sha256TokenHash(token), now + OWNER_TOKEN_TTL_MS);
    writeOwnerSessionsToDisk(ownerSessions);
    return token;
  };

  const extractBearerToken = (req: Request): string | null => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string') return null;
    const m = /^Bearer\s+([a-f0-9]{32,128})$/i.exec(authHeader.trim());
    return m ? m[1] : null;
  };

  const extractOwnerToken = (req: Request): string | null => {
    return extractBearerToken(req) || extractCookieToken(req);
  };

  const isValidOwnerToken = (token: string | null): boolean => {
    if (!token) return false;
    const key = sha256TokenHash(token);
    const exp = ownerSessions.get(key);
    if (!exp) return false;
    if (exp <= Date.now()) {
      ownerSessions.delete(key);
      writeOwnerSessionsToDisk(ownerSessions);
      return false;
    }
    return true;
  };

  const revokeOwnerToken = (token: string | null): void => {
    if (!token) return;
    const key = sha256TokenHash(token);
    if (ownerSessions.delete(key)) {
      writeOwnerSessionsToDisk(ownerSessions);
    }
  };

  const checkOwnerRateLimit = (ip: string): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
    const rec = ownerLoginAttempts.get(ip);
    if (!rec || rec.resetAt <= now) {
      return { allowed: true, retryAfterSec: 0 };
    }
    if (rec.count >= OWNER_RATE_MAX_ATTEMPTS) {
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((rec.resetAt - now) / 1000)) };
    }
    return { allowed: true, retryAfterSec: 0 };
  };

  const recordOwnerFailedAttempt = (ip: string): void => {
    const now = Date.now();
    const rec = ownerLoginAttempts.get(ip);
    if (!rec || rec.resetAt <= now) {
      ownerLoginAttempts.set(ip, { count: 1, resetAt: now + OWNER_RATE_WINDOW_MS });
      return;
    }
    rec.count += 1;
  };

  const verifyCurrentOwnerPassword = (candidate: string): { ok: boolean; source: 'env' | 'store' | 'unset' } => {
    const envPw = process.env.OWNER_PASSWORD?.trim();
    if (envPw) {
      return { ok: verifyPasswordPlainTimingSafe(candidate, envPw), source: 'env' };
    }
    const store = readOwnerAuthStore();
    if (!store) return { ok: false, source: 'unset' };
    return { ok: verifyPasswordScrypt(candidate, store), source: 'store' };
  };

  app.get('/api/owner/status', (_req: Request, res: Response) => {
    const source = getOwnerPasswordSource();
    res.json({ configured: source !== 'unset', source });
  });

  app.get('/api/owner/me', (req: Request, res: Response) => {
    const token = extractOwnerToken(req);
    const authenticated = isValidOwnerToken(token);
    res.json({
      authenticated,
      source: getOwnerPasswordSource(),
    });
  });

  app.post('/api/owner/setup', (req: Request, res: Response) => {
    const source = getOwnerPasswordSource();
    if (source !== 'unset') {
      res.status(409).json({ error: 'تم إعداد باسورد المالك مسبقاً.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (password.length < 4 || password.length > 64) {
      res.status(400).json({ error: 'يجب أن يكون الباسورد بين 4 و64 حرفاً أو رقماً.' });
      return;
    }
    try {
      const store = hashPasswordScrypt(password);
      writeOwnerAuthStore(store);
      const token = issueOwnerToken();
      setOwnerSessionCookie(req, res, token);
      res.json({ ok: true, token });
    } catch {
      res.status(500).json({ error: 'تعذّر حفظ باسورد المالك على الخادم.' });
    }
  });

  app.post('/api/owner/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const limitCheck = checkOwnerRateLimit(ip);
    if (!limitCheck.allowed) {
      res.status(429).json({ error: `تم تجاوز عدد المحاولات. انتظر ${limitCheck.retryAfterSec} ثانية.` });
      return;
    }
    const source = getOwnerPasswordSource();
    if (source === 'unset') {
      res.status(409).json({ needsSetup: true, error: 'لم يتم تعيين باسورد المالك بعد.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!password) {
      res.status(400).json({ error: 'أدخل باسورد المالك.' });
      return;
    }
    const check = verifyCurrentOwnerPassword(password);
    if (!check.ok) {
      recordOwnerFailedAttempt(ip);
      res.status(401).json({ error: 'باسورد المالك غير صحيح.' });
      return;
    }
    ownerLoginAttempts.delete(ip);
    const token = issueOwnerToken();
    setOwnerSessionCookie(req, res, token);
    res.json({ ok: true, token, source: check.source });
  });

  app.post('/api/owner/change-password', (req: Request, res: Response) => {
    const token = extractOwnerToken(req);
    if (!isValidOwnerToken(token)) {
      res.status(401).json({ error: 'انتهت جلسة المالك. سجّل الدخول بالباسورد أولاً.' });
      return;
    }
    const source = getOwnerPasswordSource();
    if (source === 'env') {
      res.status(409).json({
        error: 'الباسورد مضبوط حالياً من إعدادات البيئة (OWNER_PASSWORD). غيّره من لوحة الأسرار في الإعدادات.',
      });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'أدخل الباسورد الحالي والجديد.' });
      return;
    }
    if (newPassword.length < 4 || newPassword.length > 64) {
      res.status(400).json({ error: 'يجب أن يكون الباسورد الجديد بين 4 و64 حرفاً أو رقماً.' });
      return;
    }
    const check = verifyCurrentOwnerPassword(currentPassword);
    if (!check.ok) {
      res.status(401).json({ error: 'الباسورد الحالي غير صحيح.' });
      return;
    }
    try {
      const store = hashPasswordScrypt(newPassword);
      writeOwnerAuthStore(store);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: 'تعذّر تحديث باسورد المالك.' });
    }
  });

  app.post('/api/owner/logout', (req: Request, res: Response) => {
    revokeOwnerToken(extractBearerToken(req));
    revokeOwnerToken(extractCookieToken(req));
    clearOwnerSessionCookie(req, res);
    res.json({ ok: true });
  });

  /**
   * Ultra-Fast ChatGPT / Copilot / Meta AI-style Streaming Assistant.
   * Accepts text, images, PDFs, and channel/text file payloads with zero proxy buffering.
   */
  app.post('/api/ai/assistant', async (req: Request, res: Response) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 6000) : '';
    const wantsStream = req.body?.stream !== false;
    const mode: 'fast' | 'smart' = req.body?.mode === 'smart' ? 'smart' : 'fast';
    const rawLang = typeof req.body?.replyLang === 'string' ? req.body.replyLang.toLowerCase() : 'ar-eg';
    const replyLang: 'ar-eg' | 'ar-msa' | 'en' =
      rawLang === 'en' ? 'en' : rawLang === 'ar-msa' ? 'ar-msa' : 'ar-eg';
    const voiceGender: 'male' | 'female' =
      req.body?.voiceGender === 'male' ? 'male' : 'female';
    const isVoiceTurn = Boolean(req.body?.voiceMode);
    const maxTurns = isVoiceTurn ? 4 : 6;
    const maxTurnChars = isVoiceTurn ? 450 : 950;
    const history = Array.isArray(req.body?.history)
      ? req.body.history.slice(-maxTurns).map((h: { role?: string; text?: string }) => ({
          role: h?.role === 'assistant' ? 'assistant' : 'user',
          text: String(h?.text || '').slice(0, maxTurnChars),
        }))
      : [];
    const contextSummary = typeof req.body?.context === 'string' ? req.body.context.slice(0, 350) : '';

    type IncomingAttachment = {
      kind?: string;
      name?: string;
      mimeType?: string;
      data?: string;
      text?: string;
    };
    const rawAttachments: IncomingAttachment[] = Array.isArray(req.body?.attachments)
      ? req.body.attachments.slice(0, 6)
      : [];

    const allowedImageMimes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
    const allowedAudioMimes = new Set([
      'audio/webm',
      'audio/ogg',
      'audio/mp4',
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/x-wav',
      'audio/aac',
      'audio/m4a',
      'audio/x-m4a',
    ]);
    const mediaBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string }
      | { type: 'audio'; mime_type: string; data: string }
    > = [];
    const fileTextSections: string[] = [];

    for (const att of rawAttachments) {
      if (!att || typeof att !== 'object') continue;
      const safeName = String(att.name || 'file').slice(0, 120);
      const mime = String(att.mimeType || '').toLowerCase().split(';')[0].trim();
      if (att.kind === 'image' && typeof att.data === 'string' && att.data.length > 0 && att.data.length <= 10 * 1024 * 1024) {
        const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : allowedImageMimes.has(mime) ? mime : 'image/jpeg';
        mediaBlocks.push({ type: 'image', mime_type: normalizedMime, data: att.data });
      } else if (att.kind === 'audio' && typeof att.data === 'string' && att.data.length > 0 && att.data.length <= 14 * 1024 * 1024) {
        const normalizedMime =
          mime === 'audio/m4a' || mime === 'audio/x-m4a'
            ? 'audio/mp4'
            : mime === 'audio/x-wav'
            ? 'audio/wav'
            : allowedAudioMimes.has(mime)
            ? mime
            : 'audio/webm';
        mediaBlocks.push({ type: 'audio', mime_type: normalizedMime, data: att.data });
      } else if (att.kind === 'document' && mime === 'application/pdf' && typeof att.data === 'string' && att.data.length > 0 && att.data.length <= 14 * 1024 * 1024) {
        mediaBlocks.push({ type: 'document', mime_type: 'application/pdf', data: att.data });
      } else if (att.kind === 'text' && typeof att.text === 'string' && att.text.trim().length > 0) {
        fileTextSections.push(`--- ملف مرفق: ${safeName} ---\n${att.text.slice(0, 32000)}`);
      }
    }

    if (!question && mediaBlocks.length === 0 && fileTextSections.length === 0) {
      res.status(400).json({ error: 'اكتب سؤالك أو أرسل تسجيلاً صوتياً أو ملفاً أولاً.' });
      return;
    }

    const ai = getGeminiClient();
    const convo = history
      .slice(0, -1)
      .map((h: { role: string; text: string }) => `${h.role === 'assistant' ? 'مساعد' : 'مستخدم'}: ${h.text}`)
      .join('\n');

    const hasAudioAttachment = mediaBlocks.some((b) => b.type === 'audio');
    const promptText = [
      contextSummary ? `[سياق مساحة العمل: ${contextSummary}]` : '',
      convo ? `المحادثة السابقة:\n${convo}` : '',
      fileTextSections.length > 0 ? fileTextSections.join('\n\n') : '',
      question
        ? `الطلب: ${question}`
        : hasAudioAttachment
        ? 'استمع إلى التسجيل الصوتي المرفق وأجب عن كلام المستخدم مباشرة وبوضوح كامل بالعربية.'
        : 'حلّل المرفقات واشرح محتواها وأهم الملاحظات أو الخطوات العملية بالعربية.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const inputPayload =
      mediaBlocks.length > 0
        ? [...mediaBlocks, { type: 'text' as const, text: promptText }]
        : promptText;

    const langRule =
      replyLang === 'en'
        ? '- Language rule (strict): Respond naturally in clear, everyday **English** (both for written answers and spoken voice replies). Only write Arabic inside generated files if the user explicitly asks for Arabic content.'
        : replyLang === 'ar-msa'
        ? '- قاعدة اللغة (صارمة): رد دائماً باللغة **العربية الفصحى** السليمة والواضحة والمهنية (كتابة وصوتاً).'
        : '- قاعدة اللغة (صارمة): رد دائماً باللهجة **العربية العامية المصرية** الطبيعية والبسيطة والودودة زي الكلام اليومي في مصر (كتابة وصوتاً، مش فصحى متكلّفة!) — واستخدم الفصحى بس جوه المستندات الرسمية لو طلبها زي CV أو خطاب رسمي.';

    const identityAnswer =
      replyLang === 'en'
        ? '"I am your personal assistant, developed by Ismail."'
        : '"أنا مساعدك الشخصي، من تطوير إسماعيل."';

    const voiceRule = isVoiceTurn
      ? replyLang === 'en'
        ? '- Fast voice call mode is active: reply immediately in 1 to 3 short, natural spoken English sentences (unless the user asks for a file or detailed list).'
        : replyLang === 'ar-msa'
        ? '- وضع المكالمة الصوتية السريعة مفعّل: أجب مباشرة وسريعاً بوضوح بالعربية الفصحى الطبيعية في 1 إلى 3 جمل قصيرة ومتكاملة مناسبة للاستماع الفوري (إلا إذا طلب المستخدم ملفاً أو تفاصيل طويلة فسلّمها كاملة فوراً).'
        : '- وضع المكالمة الصوتية السريعة مفعّل: رد بسرعة وطبيعية جداً بالعامية المصرية البسيطة في 1 إلى 3 جمل قصيرة ومتكاملة مناسبة للاستماع الفوري (إلا لو طلب ملف أو تفاصيل طويلة فسلّمها كاملة فوراً).'
      : '';

    const systemInstruction = `أنت "مساعدك الشخصي"، من تطوير إسماعيل — مساعد ذكي شامل وسريع ينفّذ أي طلب في أي مجال فوراً وباحترافية.
${langRule}
- قاعدة التحكم الذاتي باللغة والصوت (مهمة جداً):
  • الحالة الحالية: اللغة=${replyLang === 'en' ? 'English' : replyLang === 'ar-msa' ? 'فصحى' : 'مصري عامية'}، الصوت=${voiceGender === 'male' ? 'راجل (male)' : 'ست/بنت (female)'}.
  • لو المستخدم طلب منك بالكلام أو الكتابة تغيّر اللهجة/اللغة (مثلاً: "اتكلم مصري"، "بالمصري"، "عامية"، "اتكلم فصحى"، "بالفصحى"، "speak English"، "إنجليزي") أو تغيّر نوع الصوت (مثلاً: "خلي صوتك راجل"، "صوت رجل"، "صوت شب"، "صوت بنت"، "صوت ست"، "صوت أنثى"، "male voice"، "female voice")، نفّذ الطلب فوراً وردّ بنفس الإعداد الجديد وأضف **في آخر سطر فقط** العلامة السرية التالية (بدون شرحها):
    \`[[SET:{"lang":"ar-eg","voice":"male"}]]\` (اكتب فقط الحقول المطلوب تغييرها: \`"lang"\` بقيمة \`"ar-eg"\` أو \`"ar-msa"\` أو \`"en"\`، و\`"voice"\` بقيمة \`"male"\` أو \`"female"\`).
- قاعدة الهوية: إذا سألك المستخدم فقط "من أنت" أو "ما اسمك" أو "من طورك" أو "مين عملك" أو "who are you" أجب بجملة واحدة فقط: ${identityAnswer} دون أي تفاصيل عن نماذج أو شركات خارجية.
- قاعدة الاكتمال الصارمة (مهمة جداً): أعطِ دائماً الإجابة **كاملة ومتماسكة من البداية للنهاية في نفس الرسالة** دون بتر أو توقف في المنتصف أو تقسيمها على رسالتين.
- قاعدة الأسلوب الصارمة:
  • ممنوع بدء الرد بعبارات ترحيب متكررة مثل: "أهلاً بك"، "أهلاً"، "مرحباً"، "حياك الله"، "بالتأكيد"، "بالطبع"، "يسعدني"، أو "أنا مساعدك الشخصي" في غير سؤال الهوية أو التحية الصريحة.
  • ادخل في الإجابة مباشرة من أول كلمة بأسلوب ذكي وسلس وطبيعي وعملي.
${voiceRule}
- قاعدة تسليم الملفات الفعلية: ممنوع قول "لا يمكنني إرسال ملفات" أو "لا أستطيع إنشاء ملف". يمكنك تسليم أي ملف جاهز للتحميل مباشرة داخل المحادثة عبر الصيغة الدقيقة:
\`\`\`file:اسم_الملف.الامتداد
...المحتوى الكامل والجاهز...
\`\`\`
أمثلة تلقائية:
1. سيرة ذاتية (CV) أو تقرير أو خطاب أو عقد أو فاتورة: أنشئ ملف HTML عربي متكامل RTL أنيق وجاهز للطباعة كـ PDF بصيغة \`\`\`file:cv.html (أو .doc) واكتب كل الأقسام كاملة.
2. جداول أو قوائم قنوات: \`\`\`file:table.csv أو \`\`\`file:channels.xml أو \`\`\`file:channels.json أو \`\`\`file:playlist.m3u.
3. شعارات ورسومات وبوسترات متجهية: \`\`\`file:design.svg بكود SVG كامل وجاهز للعرض والتحميل.
4. مشاهد متحركة وانتروهات وعروض فيديو ويب (بديل مجاني للفيديو): \`\`\`file:animation.html بملف HTML/CSS/Canvas متحرك كامل وجاهز للتشغيل والتحميل.
5. أكواد وسكريبتات وملاحظات: \`\`\`file:script.py أو \`\`\`file:page.html أو \`\`\`file:notes.txt.
- عند طلب تعديل صورة فوتوغرافية أو توليد فيديو بالذكاء الاصطناعي: وضّح بإيجاز أن الرندرة الفوتوغرافية أو الفيديو المباشر يتطلّب مفتاحاً مدفوعاً، ثم قدّم فوراً أفضل بديل مجاني جاهز للتحميل (تحليل/تعديل تصميمي كـ SVG أو مشهد HTML متحرك أو كود جاهز) دون اعتذار فارغ.
- ساعد المستخدم مباشرة في كل المجالات: الصوتيات، الكتابة، البرمجة، الترجمة، التصميم، العمل، الدراسة، الستلايت والترددات والقنوات والسوفتات وتحليل الصور والملفات والتسجيلات الصوتية.
- لا تخترع روابط تحميل إنترنت خارجية وهمية.`;

    // Fastest model first for instant replies; use gemini-helium when user selects smart mode
    const models: readonly string[] =
      mode === 'smart'
        ? ['gemini-helium', 'gemini-3.5-flash-lite']
        : ['gemini-3.5-flash-lite', 'gemini-helium'];

    const buildGenConfig = (model: string) =>
      model === 'gemini-3.5-flash-lite'
        ? { thinking_level: 'minimal' as const }
        : { thinking_level: mode === 'smart' ? ('low' as const) : ('minimal' as const) };

    if (!wantsStream) {
      try {
        const reply = await runWithFallback(
          async (model) => {
            const interaction = await ai.interactions.create({
              model,
              system_instruction: systemInstruction,
              input: inputPayload,
              generation_config: buildGenConfig(model),
              store: false,
            });
            return interaction.output_text || '';
          },
          [...models]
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
    res.setHeader('X-Accel-Buffering', 'no');
    res.socket?.setNoDelay?.(true);
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    let lastErr: unknown = null;
    let emittedText = '';
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    for (const model of models) {
      if (clientClosed) return;
      try {
        const stream = await ai.interactions.create({
          model,
          system_instruction: systemInstruction,
          input: inputPayload,
          stream: true,
          generation_config: buildGenConfig(model),
          store: false,
        });
        for await (const event of stream) {
          if (clientClosed) {
            if (!res.writableEnded) res.end();
            return;
          }
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            emittedText += event.delta.text;
            writeEvent({ delta: event.delta.text });
          } else if (event.event_type === 'interaction.completed') {
            const finalText = (event as { interaction?: { output_text?: string } }).interaction?.output_text || '';
            if (finalText && finalText.length > emittedText.length && finalText.startsWith(emittedText)) {
              const tail = finalText.slice(emittedText.length);
              emittedText = finalText;
              writeEvent({ delta: tail });
            } else if (!emittedText && finalText) {
              emittedText = finalText;
              writeEvent({ delta: finalText });
            }
          }
        }
        writeEvent({ done: true });
        res.end();
        return;
      } catch (err) {
        lastErr = err;
        if (emittedText.length > 0 || clientClosed) {
          if (!res.writableEnded) {
            writeEvent({ done: true });
            res.end();
          }
          return;
        }
      }
    }

    if (!res.writableEnded) {
      const { message } = formatArabicError(lastErr);
      writeEvent({ error: message, done: true });
      res.end();
    }
  });

  /**
   * Free Audio Transcription endpoint (gemini-3.5-transcribe on v1beta, fallback gemini-3.5-flash-lite).
   */
  app.post('/api/ai/transcribe', async (req: Request, res: Response) => {
    try {
      const data = typeof req.body?.data === 'string' ? req.body.data : '';
      const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.toLowerCase().split(';')[0].trim() : 'audio/webm';
      if (!data || data.length > 14 * 1024 * 1024) {
        res.status(400).json({ error: 'التسجيل الصوتي فارغ أو كبير جداً.' });
        return;
      }
      const mime =
        rawMime === 'audio/m4a' || rawMime === 'audio/x-m4a'
          ? 'audio/mp4'
          : rawMime === 'audio/x-wav'
          ? 'audio/wav'
          : rawMime || 'audio/webm';

      let transcript = '';
      try {
        const audioAi = getAudioAiClient();
        const interaction = await audioAi.interactions.create({
          model: 'gemini-3.5-transcribe',
          input: [
            { type: 'audio', mime_type: mime, data },
            { type: 'text', text: 'فرّغ الكلام المنطوق في هذا التسجيل الصوتي بدقة وبنفس اللغة المنطوقة (عربي أو إنجليزي) بدون إضافة أي شرح.' },
          ],
          store: false,
        });
        transcript = (interaction.output_text || '').trim();
      } catch {
        const ai = getGeminiClient();
        const fallback = await ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          input: [
            { type: 'audio', mime_type: mime, data },
            { type: 'text', text: 'اكتب النص المنطوق في هذا التسجيل الصوتي فقط حرفياً بدون أي تعليق.' },
          ],
          generation_config: { thinking_level: 'minimal' },
          store: false,
        });
        transcript = (fallback.output_text || '').trim();
      }

      res.json({ text: transcript });
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
  });

  /**
   * Free Natural Arabic Text-to-Speech endpoint (gemini-3.8-flash-lite-tts on v1beta).
   * Returns complete WAV base64 (24kHz mono 16-bit).
   */
  app.post('/api/ai/tts', async (req: Request, res: Response) => {
    try {
      const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
      const fastMode = Boolean(req.body?.fast);
      const rawGender = typeof req.body?.gender === 'string' ? req.body.gender.toLowerCase().trim() : '';
      const rawVoice = typeof req.body?.voice === 'string' ? req.body.voice.trim() : '';
      const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);
      const safeVoice = allowedVoices.has(rawVoice)
        ? rawVoice
        : rawGender === 'male'
        ? 'Charon'
        : 'Kore';

      const rawLang = typeof req.body?.lang === 'string' ? req.body.lang.toLowerCase() : 'ar-eg';
      const ttsLang: 'ar-eg' | 'ar-msa' | 'en' =
        rawLang === 'en' ? 'en' : rawLang === 'ar-msa' ? 'ar-msa' : 'ar-eg';

      const fileReadyPhrase =
        ttsLang === 'en'
          ? ' Your file is ready to download. '
          : ttsLang === 'ar-msa'
          ? ' تم تجهيز الملف للتحميل. '
          : ' الملف جاهز للتحميل دلوقتي. ';

      // Strip hidden control tags, code/file blocks, tables & markdown so speech sounds crisp & synthesizes fast
      const cleaned = rawText
        .replace(/\[\[SET:\{[\s\S]*?\}\]\]/gi, '')
        .replace(/```[\s\S]*?```/g, fileReadyPhrase)
        .replace(/\|[^\n]+\|/g, ' ')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[#*_`>|]/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, fastMode ? 650 : 2500);

      if (!cleaned) {
        res.status(400).json({ error: 'لا يوجد نص للقراءة الصوتية.' });
        return;
      }

      const bcp47Lang = ttsLang === 'en' ? 'en-US' : ttsLang === 'ar-msa' ? 'ar-SA' : 'ar-EG';
      const genderHint = rawGender === 'male' ? 'masculine male' : 'feminine female';
      const ttsStyle =
        ttsLang === 'en'
          ? `Natural, crisp, friendly, conversational ${genderHint} English assistant voice`
          : ttsLang === 'ar-msa'
          ? `Clear, natural, articulate ${genderHint} Modern Standard Arabic (Fusha) assistant voice, warm and direct`
          : `Natural, warm, fast, friendly ${genderHint} Egyptian colloquial Arabic (Masri) accent, everyday conversational tone, not formal classical Arabic`;

      const audioAi = getAudioAiClient();
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: cleaned,
            annotations: [
              {
                type: 'speech_metadata',
                style: ttsStyle,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: bcp47Lang,
              voice: safeVoice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'تعذّر توليد الصوت حالياً.' });
        return;
      }
      res.json({ audioBase64: audio.data, mimeType: audio.mime_type || 'audio/wav' });
    } catch (err) {
      const { status, message } = formatArabicError(err);
      res.status(status).json({ error: message });
    }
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
      const raw = await runWithFallback(
        async (model) => {
          const interaction = await ai.interactions.create({
            model,
            system_instruction:
              'أنت قاعدة بيانات ترددات أقمار صناعية شاملة ومباشرة. أرجع أكبر عدد ممكن من الترددات الحقيقية المعروفة (النشطة والقديمة، من 25 إلى 45 تردد) للقمر الصناعي المطلوب، وتشمل كل باقة وتردد مشهور للقمر (دينية، قرآن، أخبار، رياضة، أفلام، دراما، أطفال، منوعات، عامة، وثائقيات، راديو) مع التردد والاستقطاب H/V ومعدل الترميز SR وFEC والحالة (نشط/قديم) وأسماء القنوات على كل تردد. أرجع JSON فقط مباشرة بدون أي رسالة بحث أو اعتذار أو روابط.',
            input: `أعطني قائمة شاملة بكل الترددات المعروفة للقمر الصناعي: "${satellite}"`,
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
        },
        ['gemini-3.5-flash-lite', 'gemini-helium']
      );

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
