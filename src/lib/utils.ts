import type { Channel, Polarization, Satellite } from '../types';

export function makeId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Strips invisible Unicode bidi markers, zero-width spaces, BOM, and stray whitespace
 * copied from mobile apps (Telegram, WhatsApp, Facebook).
 */
export function stripInvisibleChars(input: string): string {
  return input
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00A0]/g, '')
    .trim();
}

export function isSafeHttpUrl(url: string): boolean {
  const cleaned = stripInvisibleChars(url);
  if (!cleaned) return false;
  try {
    const parsed = new URL(cleaned);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeSafeUrl(raw: string): string {
  const cleaned = stripInvisibleChars(raw);
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    return isSafeHttpUrl(cleaned) ? cleaned : '';
  }
  const withScheme = `https://${cleaned}`;
  return isSafeHttpUrl(withScheme) ? withScheme : '';
}

const BLOCKED_EXTERNAL_HOSTS = [
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  'example.com',
  'example.org',
  'example.net',
];

/**
 * Validates that a URL is a genuine external http(s) link and never resolves
 * to empty, relative, localhost, or the app's own preview/dev host.
 */
export function sanitizeExternalUrl(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = stripInvisibleChars(raw);
  if (!cleaned || cleaned === '#' || !/^https?:\/\//i.test(cleaned)) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes('.')) return '';
    if (BLOCKED_EXTERNAL_HOSTS.includes(host)) return '';
    if (host.startsWith('ais-dev-') || host.startsWith('ais-pre-')) return '';
    if (host.endsWith('.run.app') && typeof window !== 'undefined' && host === window.location.hostname.toLowerCase()) {
      return '';
    }
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Returns the public standalone URL of the app suitable for opening directly
 * in Chrome/Safari for PWA / WebAPK installation (maps ais-dev preview URLs
 * to their matching ais-pre shared URL).
 */
export function getStandaloneAppUrl(): string {
  if (typeof window === 'undefined') return '';
  const { protocol, hostname, port } = window.location;
  if (hostname.startsWith('ais-dev-') && hostname.endsWith('.run.app')) {
    const sharedHost = hostname.replace(/^ais-dev-/, 'ais-pre-');
    return `${protocol}//${sharedHost}/`;
  }
  const portPart = port ? `:${port}` : '';
  return `${protocol}//${hostname}${portPart}/`;
}

/**
 * Normalizes WhatsApp input from phone numbers, wa.me links, api.whatsapp.com links, or full URLs.
 */
export function normalizeWhatsAppUrl(raw: string): string {
  const cleaned = stripInvisibleChars(raw);
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    return isSafeHttpUrl(cleaned) ? cleaned : '';
  }
  if (/^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\//i.test(cleaned)) {
    return `https://${cleaned}`;
  }
  // Treat as phone number
  const digits = cleaned.replace(/[^\d+]/g, '').replace(/^\+/, '');
  if (digits.length >= 7 && digits.length <= 16) {
    // Auto-prepend Egypt country code if starts with 01 and length 11
    const finalDigits = digits.length === 11 && digits.startsWith('01') ? `2${digits}` : digits;
    return `https://wa.me/${finalDigits}`;
  }
  return '';
}

/**
 * Normalizes Telegram input from @username, username, t.me/..., telegram.me/..., or full URLs.
 */
export function normalizeTelegramUrl(raw: string): string {
  const cleaned = stripInvisibleChars(raw);
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    return isSafeHttpUrl(cleaned) ? cleaned : '';
  }
  if (/^(t\.me|telegram\.me|telegram\.dog)\//i.test(cleaned)) {
    return `https://${cleaned}`;
  }
  if (cleaned.startsWith('@')) {
    const user = cleaned.slice(1).replace(/[^a-zA-Z0-9_]/g, '');
    return user.length >= 3 ? `https://t.me/${user}` : '';
  }
  if (/^[a-zA-Z][a-zA-Z0-9_]{3,}$/.test(cleaned)) {
    return `https://t.me/${cleaned}`;
  }
  if (/^\+?\d{7,16}$/.test(cleaned.replace(/\s+/g, ''))) {
    const digits = cleaned.replace(/[^\d]/g, '');
    return `https://t.me/+${digits}`;
  }
  return '';
}

/**
 * Normalizes access codes to SAT-XXXX-XXXX uppercase form.
 */
export function normalizeAccessCode(input: string): string {
  const clean = stripInvisibleChars(input).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length === 11 && clean.startsWith('SAT')) {
    return `SAT-${clean.slice(3, 7)}-${clean.slice(7, 11)}`;
  }
  if (clean.length === 8) {
    return `SAT-${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
  }
  return stripInvisibleChars(input).toUpperCase();
}

export function generateRandomAccessCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) part1 += chars[buf[i] % chars.length];
  for (let i = 4; i < 8; i++) part2 += chars[buf[i] % chars.length];
  return `SAT-${part1}-${part2}`;
}

export function maskAccessCode(code: string): string {
  const norm = normalizeAccessCode(code);
  const parts = norm.split('-');
  if (parts.length === 3) {
    return `${parts[0]}-••••-${parts[2]}`;
  }
  if (norm.length >= 4) {
    return `••••-${norm.slice(-4)}`;
  }
  return '••••';
}

export async function sha256Hex(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', enc);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getOrCreateDeviceId(): string {
  const key = 'satnexus_device_id';
  try {
    const existing = localStorage.getItem(key);
    if (existing && existing.length >= 12) return existing;
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    const id = 'dev_' + Array.from(arr).map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(key, id);
    return id;
  } catch {
    return `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function isArabicText(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/**
 * Generates a realistic random satellite transponder for the pinned developer channel.
 */
export function buildDeveloperChannel(
  satellite: Satellite,
  developerChannelName: string,
  developerName: string,
  order: number
): Channel {
  const sampleFreqs = [10727, 10815, 10922, 11013, 11179, 11258, 11354, 11411, 11526, 11603, 11747, 11843, 11938, 12054, 12188, 12341, 12467, 12562];
  const sampleSR = [27500, 30000, 22000, 29900];
  const polars: Polarization[] = ['H', 'V'];
  // Deterministic seed per satellite so it doesn't shift across renders or reloads
  const seed = Array.from(satellite.id + satellite.name).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const frequency = sampleFreqs[seed % sampleFreqs.length];
  const symbolRate = sampleSR[seed % sampleSR.length];
  const polar = polars[(seed + frequency) % 2];

  return {
    id: `dev_${satellite.id.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    order,
    name: developerChannelName.trim() || 'Esmail Galhoum',
    satelliteId: satellite.id,
    satelliteName: satellite.name,
    frequency,
    symbolRate,
    polar,
    type: 'tv',
    quality: 'HD',
    category: 'عام',
    provider: developerName.trim() || 'Esmail Galhoum',
    favorite: true,
    locked: false,
    scrambled: false,
    isDeveloperChannel: true,
  };
}

/**
 * Guarantees that each satellite has the developer channel pinned as its VERY LAST channel,
 * while strictly preserving the EXACT original file order of every other channel
 * (never regroups interleaved multi-satellite channels).
 */
export function ensureDeveloperChannelOnSatellites(
  channels: Channel[],
  satellites: Satellite[],
  developerChannelName: string,
  developerName: string,
  enabled: boolean
): Channel[] {
  const devName = developerChannelName.trim() || 'Esmail Galhoum';
  const devNameLower = devName.toLowerCase();
  const providerName = developerName.trim() || 'Esmail Galhoum';

  if (!enabled) {
    return channels.map((ch, idx) => ({
      ...ch,
      order: idx + 1,
      provider: ch.provider === 'مستخرج من الملف' || !ch.provider ? providerName : ch.provider,
    }));
  }

  const satById = new Map<string, Satellite>();
  for (const sat of satellites) {
    satById.set(sat.id, sat);
  }

  const nonDevChannels: Channel[] = [];
  const existingDevBySat = new Map<string, Channel>();

  for (const ch of channels) {
    const isDev =
      ch.isDeveloperChannel || ch.name.trim().toLowerCase() === devNameLower;
    if (isDev) {
      if (!existingDevBySat.has(ch.satelliteId)) {
        existingDevBySat.set(ch.satelliteId, {
          ...ch,
          name: devName,
          provider: providerName,
          isDeveloperChannel: true,
        });
      }
      continue;
    }
    const satMeta = satById.get(ch.satelliteId);
    nonDevChannels.push({
      ...ch,
      satelliteName: satMeta ? satMeta.name : ch.satelliteName,
      provider: ch.provider === 'مستخرج من الملف' || !ch.provider ? providerName : ch.provider,
    });
  }

  // Record the exact last index where each satellite appears in the original order
  const lastIndexBySat = new Map<string, number>();
  for (let i = 0; i < nonDevChannels.length; i++) {
    lastIndexBySat.set(nonDevChannels[i].satelliteId, i);
  }

  const result: Channel[] = [];
  const placedDevSatIds = new Set<string>();
  let globalOrder = 1;

  for (let i = 0; i < nonDevChannels.length; i++) {
    const ch = nonDevChannels[i];
    result.push({
      ...ch,
      order: globalOrder++,
    });

    // Insert this satellite's pinned developer channel immediately after its last original channel
    if (lastIndexBySat.get(ch.satelliteId) === i && satById.has(ch.satelliteId)) {
      const sat = satById.get(ch.satelliteId)!;
      const existingDev = existingDevBySat.get(sat.id);
      if (existingDev) {
        result.push({
          ...existingDev,
          satelliteId: sat.id,
          satelliteName: sat.name,
          order: globalOrder++,
          isDeveloperChannel: true,
        });
      } else {
        result.push(
          buildDeveloperChannel(sat, devName, providerName, globalOrder++)
        );
      }
      placedDevSatIds.add(sat.id);
    }
  }

  // For any satellite with zero non-developer channels, append its developer channel at the end
  for (const sat of satellites) {
    if (placedDevSatIds.has(sat.id)) continue;
    const existingDev = existingDevBySat.get(sat.id);
    if (existingDev) {
      result.push({
        ...existingDev,
        satelliteId: sat.id,
        satelliteName: sat.name,
        order: globalOrder++,
        isDeveloperChannel: true,
      });
    } else {
      result.push(
        buildDeveloperChannel(sat, devName, providerName, globalOrder++)
      );
    }
    placedDevSatIds.add(sat.id);
  }

  return result;
}

export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
