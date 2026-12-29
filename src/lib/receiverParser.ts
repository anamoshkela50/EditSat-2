import { gunzipSync } from 'fflate';
import JSZip from 'jszip';
import type {
  Channel,
  ChannelQuality,
  ChannelType,
  EncodingOption,
  EncodingPreviewItem,
  ParsedDataset,
  Polarization,
  ReceiverProfileId,
  Satellite,
} from '../types';
import { guessCategory } from './arabizeDictionary';
import { ensureDeveloperChannelOnSatellites, makeId } from './utils';

const KNOWN_SATELLITE_PATTERNS: Array<[RegExp, string, string]> = [
  [/nile\s*sat|7\.?0?\s*w|eutelsat\s*7\s*w/i, 'Nilesat 7°W', '7.0°W'],
  [/badr|arabsat|26\.?0?\s*e/i, 'Badr 26°E', '26.0°E'],
  [/es'?hail|25\.?5\s*e/i, 'Es\'hailSat 25.5°E', '25.5°E'],
  [/hot\s*bird|13\.?0?\s*e/i, 'Hotbird 13°E', '13.0°E'],
  [/astra\s*19|19\.?2\s*e/i, 'Astra 19.2°E', '19.2°E'],
  [/astra\s*28|28\.?2\s*e/i, 'Astra 28.2°E', '28.2°E'],
  [/astra\s*23|23\.?5\s*e/i, 'Astra 23.5°E', '23.5°E'],
  [/yah\s*sat|al\s*yah|52\.?5\s*e/i, 'Yahsat 52.5°E', '52.5°E'],
  [/turk\s*sat|42\.?0?\s*e/i, 'Turksat 42°E', '42.0°E'],
  [/amos|4\.?0?\s*w/i, 'Amos 4°W', '4.0°W'],
  [/eutelsat\s*16|16\.?0?\s*e/i, 'Eutelsat 16°E', '16.0°E'],
  [/eutelsat\s*9|9\.?0?\s*e/i, 'Eutelsat 9°E', '9.0°E'],
  [/eutelsat\s*3|3\.?0?\s*e/i, 'Eutelsat 3°E', '3.0°E'],
  [/hispa\s*sat|30\.?0?\s*w/i, 'Hispasat 30°W', '30.0°W'],
  [/hellas\s*sat|39\.?0?\s*e/i, 'HellasSat 39°E', '39.0°E'],
  [/thor|0\.?8\s*w/i, 'Thor 0.8°W', '0.8°W'],
  [/bulgaria\s*sat|1\.?9\s*e/i, 'BulgariaSat 1.9°E', '1.9°E'],
  [/express|53\.?0?\s*e/i, 'Express 53°E', '53.0°E'],
  [/azer\s*space|46\.?0?\s*e/i, 'Azerspace 46°E', '46.0°E'],
];

const KNOWN_TV_TOKENS = new Set([
  'HD', 'SD', 'FHD', 'UHD', '4K', 'TV', 'PLUS', 'ONE', 'TWO', 'MAX', 'PRO',
  'VIP', 'TOP', 'NEW', 'OLD', 'FOX', 'SKY', 'BBC', 'CNN', 'MBC', 'OSN', 'ART',
  'CBC', 'DMC', 'ONT', 'ON', 'TEN', 'NRT', 'ROT', 'SSC', 'BEIN', 'KWT', 'UAE',
  'KSA', 'EGY', 'LBC', 'MTV', 'NBN', 'OTV', 'PNC', 'B4U', 'ZEE', 'MIX', 'WIN',
  'NOW', 'BOX', 'HIT', 'POP', 'KID', 'KIDS', 'DOC', 'FM', 'AM', 'AL', 'EL',
  'SPORT', 'SPORTS', 'DRAMA', 'MOVIE', 'MOVIES', 'CINEMA', 'CIMA', 'NEWS',
  'QURAN', 'MUSIC', 'FOOD', 'LIFE', 'LIVE', 'GOLD', 'STAR', 'NILE', 'BADR',
  'MISR', 'MASR', 'ARAB', 'ARABIA', 'EXTRA', 'ACTION', 'COMEDY', 'CLASSIC',
  'FAMILY', 'TOYOR', 'KARAMEESH', 'SPACETOON', 'DUBAI', 'SAUDI', 'OMAN',
  'QATAR', 'IRAQ', 'SYRIA', 'LIBYA', 'SUDAN', 'TUNIS', 'SHARJAH', 'ABU', 'DHABI',
  'JAZEERA', 'HADATH', 'ARABIYA', 'MEHWAR', 'NAHAR', 'HAYAT', 'BALAD', 'MAJD',
  'IQRAA', 'RESALAH', 'FATAFEAT', 'SAMIRA', 'MAZZIKA', 'WANASAH', 'EUROSPORT',
]);

export function detectSatelliteMeta(raw: string): { name: string; position: string } | null {
  const s = raw.trim();
  if (!s) return null;
  for (const [re, name, position] of KNOWN_SATELLITE_PATTERNS) {
    if (re.test(s)) return { name, position };
  }
  return null;
}

export function isLikelySatelliteOnlyName(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 40) return false;
  if (/^\s*(nilesat|badr|arabsat|hotbird|astra|yahsat|turksat|amos|eutelsat|hispasat|hellassat|thor|express|azerspace|bulgariasat|es'?hail)\b[\s\d.°ewEW-]*$/i.test(cleaned)) {
    return true;
  }
  return false;
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx === -1) return '';
  return name.slice(idx + 1).toLowerCase();
}

function detectQuality(name: string): ChannelQuality {
  if (/\b4k\b/i.test(name)) return '4K';
  if (/\buhd\b/i.test(name)) return 'UHD';
  if (/\b(fhd|hd)\b/i.test(name)) return 'HD';
  return 'SD';
}

function detectType(name: string, fallback: ChannelType = 'tv'): ChannelType {
  if (/\b(radio|fm|إذاعة|راديو|اذاعة)\b/i.test(name)) return 'radio';
  return fallback;
}

function normalizePolar(raw: string): Polarization {
  const s = raw.trim().toUpperCase();
  if (s === '1' || s === 'V' || s === 'VER' || s === 'VERTICAL') return 'V';
  if (s === '2' || s === 'L' || s === 'LHCP') return 'L';
  if (s === '3' || s === 'R' || s === 'RHCP') return 'R';
  return 'H';
}

export function decodeBytes(bytes: Uint8Array, encoding: Exclude<EncodingOption, 'auto'>): string {
  try {
    const decoder = new TextDecoder(encoding, { fatal: false });
    return decoder.decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

function cleanDecodedText(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\uFFFD/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strictly scores whether a decoded string is a genuine TV/Radio channel name.
 * Rejects RAR/binary garbage like "dump_all.bin/", "'KpuTC3$w`@wZm", "حBظظjYfه", "+ם~ב", "كجQ".
 */
export function scoreChannelName(raw: string): number {
  const s = cleanDecodedText(raw);
  if (s.length < 2 || s.length > 36) return -100;

  // Reject archive/file/system names immediately
  if (/dump_all|\.(bin|rar|zip|abs|db|sdx|udf|xml|tar|gz|7z|exe|dll|so|cfg|ini|img|rom)\b/i.test(s)) return -100;
  if (/[/\\<>|;=`~$^{}§¤±×÷¿¡•·¨°«»]/.test(s)) return -100;
  if (/^[\d\s\-_+.:#*'"]+$/.test(s)) return -100;

  // Reject non-Arabic / non-Latin junk scripts (Hebrew, Cyrillic, Greek, CJK, Thai, etc.)
  if (/[\u0370-\u05FF\u0900-\u0EFF\u1000-\u1FFF\u2100-\u2FFF\u3000-\u9FFF\uAC00-\uD7AF]/.test(s)) {
    return -100;
  }

  // Reject excessive weird punctuation
  const weirdPunct = (s.match(/[!@#$%^*()[\]?"',`_\\:;]/g) || []).length;
  if (weirdPunct >= 2) return -100;
  if (weirdPunct === 1 && !/[!&'+-]/.test(s)) return -100;

  // Reject leading/trailing garbage punctuation
  if (/^['"`.,:;!@#$%^*()\-_+]/.test(s) || /['"`.,:;_]$/.test(s)) return -100;

  const arabicLetters = (s.match(/[\u0621-\u064A\u0671]/g) || []).length;
  const arabicDiacritics = (s.match(/[\u064B-\u0652]/g) || []).length;
  const latinLetters = (s.match(/[A-Za-z]/g) || []).length;
  const digits = (s.match(/[0-9]/g) || []).length;
  const spaces = (s.match(/ /g) || []).length;
  const validTotal = arabicLetters + latinLetters + digits + spaces;

  if (validTotal < s.length - 1) return -100;
  if (arabicDiacritics >= 2 && arabicLetters <= 4) return -100;
  if (arabicLetters + latinLetters < 2) return -100;

  // Reject suspicious random Arabic + Latin gluing inside the SAME word (e.g. "حBظظjYfه", "كجQ", "eذز")
  const tokens = s.split(' ').filter(Boolean);
  for (const tok of tokens) {
    const tAr = (tok.match(/[\u0621-\u064A]/g) || []).length;
    const tLat = (tok.match(/[A-Za-z]/g) || []).length;
    if (tAr > 0 && tLat > 0) {
      // Allow ONLY known TV suffixes like "قرآنHD" or "دراماTV"
      const stripped = tok.replace(/(FHD|UHD|4K|HD|SD|TV)$/i, '');
      if (/[\u0621-\u064A]/.test(stripped) && /[A-Za-z]/.test(stripped)) {
        return -100;
      }
    }
    // Reject mixed-case gibberish Latin tokens like "KpuTC3wZm" or "bYfQ"
    if (tLat >= 4) {
      const transitions = (tok.match(/[a-z][A-Z]|[A-Z][a-z][A-Z]/g) || []).length;
      const upper = tok.toUpperCase();
      if (transitions >= 2 && !KNOWN_TV_TOKENS.has(upper)) return -100;
    }
    // Reject 3+ consonant-heavy random Latin strings with digits scattered inside
    if (/[a-zA-Z]\d[a-zA-Z]/.test(tok) && !/^(B4U|F24|M6|3D)$/i.test(tok)) return -100;
  }

  let score = 0;

  if (arabicLetters >= 3) {
    score += 18 + Math.min(arabicLetters, 12) * 2;
    // Penalize rare Arabic letters appearing together (strong garbage indicator from random bytes!)
    const rareChars = (s.match(/[ظضذغثخ]/g) || []).length;
    if (rareChars >= 2 && rareChars >= arabicLetters * 0.5) return -100;
    if (/(.)\1\1/.test(s)) return -100;
    // Real Arabic channel words bonus
    if (/(قناة|قرآن|قران|مصر|العربية|الجزيرة|دراما|أفلام|افلام|سينما|سيما|أطفال|اطفال|رياضة|الرياضية|أخبار|اخبار|النهار|الحياة|المجد|السنة|السعودية|دبي|أبوظبي|كوميدي|مباشر|زمان|النيل|القاهرة|صدى|البلد|المحور|الرحمة|اقرأ|الرسالة|الناس|سبيستون|طيور|كراميش|روتانا|ميلودي|الأهلي|الزمالك|الكاس|فتافيت|سميرة|مزيكا|وناسة|شعبيات|مولد|الحدث|الغد|الشرق)/.test(s)) {
      score += 35;
    }
    // Common Arabic prefix "ال"
    if (/\bال[\u0621-\u064A]{2,}/.test(s)) score += 12;
    // Short pure Arabic with 2 letters only is too risky unless known
    if (arabicLetters === 2 && latinLetters === 0 && s.length <= 2) return -100;
  } else if (latinLetters >= 3) {
    score += 10 + Math.min(latinLetters, 12);
    const upperTokens = tokens.map((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, ''));
    let knownHits = 0;
    for (const ut of upperTokens) {
      if (KNOWN_TV_TOKENS.has(ut)) knownHits++;
    }
    if (knownHits > 0) score += 28 * Math.min(knownHits, 2);
    // Vowels check for unknown Latin tokens
    const vowels = (s.match(/[aeiouAEIOU]/g) || []).length;
    if (knownHits === 0 && latinLetters >= 4 && vowels === 0) return -100;
    if (knownHits === 0 && latinLetters >= 5 && vowels / latinLetters < 0.16) return -100;
    if (knownHits === 0 && /(.)\1\1/.test(s)) return -100;
    // Penalize single-word random mixed-case ASCII
    if (knownHits === 0 && tokens.length === 1 && /[A-Z]/.test(s) && /[a-z]/.test(s) && !/^[A-Z][a-z]+$/.test(s)) {
      return -100;
    }
  } else {
    return -100;
  }

  // Natural word spacing bonus
  if (spaces >= 1 && spaces <= 4) score += 8;
  // Valid Arabic/Latin quality suffix
  if (/\s(HD|SD|FHD|UHD|4K|TV)$/i.test(s)) score += 8;

  return score;
}

function isProbablyBinary(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 4096);
  let nulls = 0;
  let ctrl = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) nulls++;
    else if (b < 9 || (b > 13 && b < 32)) ctrl++;
  }
  return nulls > sampleLen * 0.04 || ctrl > sampleLen * 0.06;
}

function shannonEntropy(bytes: Uint8Array): number {
  const sample = bytes.length > 16384 ? bytes.subarray(0, 16384) : bytes;
  const freq = new Uint32Array(256);
  for (let i = 0; i < sample.length; i++) freq[sample[i]]++;
  let h = 0;
  for (let i = 0; i < 256; i++) {
    if (freq[i] === 0) continue;
    const p = freq[i] / sample.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function looksLikeArchiveBytes(bytes: Uint8Array): 'rar' | 'zip' | 'gz' | null {
  if (bytes.length < 7) return null;
  // RAR4 or RAR5 magic: Rar!\x1a\x07
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21 && bytes[4] === 0x1a && bytes[5] === 0x07) {
    return 'rar';
  }
  // ZIP magic: PK\x03\x04 or PK\x05\x06
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    return 'zip';
  }
  // GZIP magic: \x1f\x8b
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    return 'gz';
  }
  return null;
}

function scoreCandidateFilename(name: string): number {
  const lower = name.toLowerCase();
  if (lower.endsWith('/') || lower.endsWith('\\')) return -100;
  if (/readme|license|\.txt$/i.test(lower) && !/channel|sat|list|قنو/i.test(lower)) return 1;
  if (/lamedb/i.test(lower)) return 100;
  if (/\.(sdx|xml|tv|radio|udf)$/i.test(lower)) return 95;
  if (/\.(service|svc|chl|chlist)$/i.test(lower)) return 92;
  if (/\.(db|abs|bin)$/i.test(lower)) {
    if (/dump_all|flash|full/i.test(lower)) return 70;
    return 88;
  }
  if (/\.(csv|tsv|m3u|m3u8|json)$/i.test(lower)) return 80;
  return 20;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function unpackArchiveIfNeeded(
  fileName: string,
  bytes: Uint8Array
): Promise<{ fileName: string; bytes: Uint8Array; archiveSourceName?: string; warnings: string[] }> {
  const kind = looksLikeArchiveBytes(bytes);
  if (!kind) return { fileName, bytes, warnings: [] };

  const warnings: string[] = [];

  if (kind === 'zip') {
    const zip = await JSZip.loadAsync(bytes);
    const entries: Array<{ name: string; score: number; entry: JSZip.JSZipObject }> = [];
    zip.forEach((relPath, entry) => {
      if (entry.dir) return;
      entries.push({ name: relPath, score: scoreCandidateFilename(relPath), entry });
    });
    entries.sort((a, b) => b.score - a.score);
    if (entries.length === 0) {
      throw new Error('ملف ZIP فارغ ولا يحتوي على ملفات قنوات.');
    }
    const chosen = entries[0];
    const data = await chosen.entry.async('uint8array');
    warnings.push(`تم استخراج الملف (${chosen.name}) تلقائياً من الأرشيف.`);
    return { fileName: chosen.name.split('/').pop() || chosen.name, bytes: data, archiveSourceName: fileName, warnings };
  }

  if (kind === 'gz') {
    const decompressed = gunzipSync(bytes);
    const innerName = fileName.replace(/\.gz$/i, '') || 'channels.bin';
    warnings.push(`تم فك ضغط الملف (${innerName}) تلقائياً.`);
    return { fileName: innerName, bytes: decompressed, archiveSourceName: fileName, warnings };
  }

  if (kind === 'rar') {
    const res = await fetch('/api/archive/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName, base64: uint8ToBase64(bytes) }),
    });
    const data = await res.json();
    if (!res.ok || !data?.files?.length) {
      throw new Error(data?.error || 'تعذّر فك ضغط ملف RAR. جرّب استخراج الملف الداخلي يدوياً ثم رفعه.');
    }
    const sorted = [...data.files].sort(
      (a: { name: string }, b: { name: string }) => scoreCandidateFilename(b.name) - scoreCandidateFilename(a.name)
    );
    const chosen = sorted[0];
    const extractedBytes = base64ToUint8(chosen.base64);
    warnings.push(`تم استخراج الملف (${chosen.name}) تلقائياً من أرشيف RAR.`);
    return {
      fileName: chosen.name.split('/').pop() || chosen.name,
      bytes: extractedBytes,
      archiveSourceName: fileName,
      warnings,
    };
  }

  return { fileName, bytes, warnings };
}

function autoPickEncoding(bytes: Uint8Array, textHint?: string): Exclude<EncodingOption, 'auto'> {
  // Check UTF-16 BOM
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  }
  // Check UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';

  const candidates: Exclude<EncodingOption, 'auto'>[] = [
    'windows-1256',
    'utf-8',
    'iso-8859-6',
    'utf-16le',
  ];

  // For text files, verify UTF-8 validity first
  if (!isProbablyBinary(bytes) || textHint) {
    try {
      const strict = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (/[\u0600-\u06FF]/.test(strict) || strict.length > 0) return 'utf-8';
    } catch {
      // Not valid UTF-8 -> fall through to Arabic codepages
    }
  }

  let best: Exclude<EncodingOption, 'auto'> = 'windows-1256';
  let bestScore = -1;

  for (const enc of candidates) {
    const sample = bytes.length > 65536 ? bytes.subarray(0, 65536) : bytes;
    const text = decodeBytes(sample, enc);
    const ar = (text.match(/[\u0621-\u064A]{2,}/g) || []).length;
    const repl = (text.match(/\uFFFD/g) || []).length;
    const junk = (text.match(/[\u0370-\u05FF]/g) || []).length;
    const sc = ar * 4 - repl * 3 - junk * 5;
    if (sc > bestScore) {
      bestScore = sc;
      best = enc;
    }
  }

  return best;
}

function getOrCreateSatellite(
  sats: Satellite[],
  byName: Map<string, Satellite>,
  rawName: string,
  fallbackPos = ''
): Satellite {
  const meta = detectSatelliteMeta(rawName);
  const name = meta?.name || rawName.trim() || 'Nilesat 7°W';
  const key = name.toLowerCase();
  const existing = byName.get(key);
  if (existing) return existing;
  const sat: Satellite = {
    id: makeId('sat'),
    name,
    position: meta?.position || fallbackPos,
  };
  sats.push(sat);
  byName.set(key, sat);
  return sat;
}

/* ============================================================================
   Structured Format Parsers (Exact Order & Satellite Separation)
============================================================================ */

function parseEnigmaLamedb(text: string, providerName: string): { satellites: Satellite[]; channels: Channel[] } | null {
  if (!/eDVB services/i.test(text)) return null;
  const satellites: Satellite[] = [];
  const satByKey = new Map<string, Satellite>();
  const channels: Channel[] = [];

  const tpMap = new Map<string, { freq: number; sr: number; polar: Polarization; pos: string }>();

  const tpSection = text.split(/^transponders\s*$/im)[1]?.split(/^end\s*$/im)[0];
  if (tpSection) {
    const lines = tpSection.split(/\r?\n/);
    for (let i = 0; i < lines.length - 1; i++) {
      const idLine = lines[i].trim();
      const paramLine = lines[i + 1].trim();
      if (/^[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/i.test(idLine) && paramLine.startsWith('s ')) {
        const parts = paramLine.slice(2).split(':');
        const freq = Math.round(Number(parts[0]) / 1000) || 11000;
        const sr = Math.round(Number(parts[1]) / 1000) || 27500;
        const polar = normalizePolar(parts[2] || '0');
        const rawPos = Number(parts[4] || '0');
        const pos = rawPos === 0 ? '' : rawPos > 1800 ? `${((3600 - rawPos) / 10).toFixed(1)}°W` : `${(rawPos / 10).toFixed(1)}°E`;
        tpMap.set(idLine.toLowerCase(), { freq, sr, polar, pos });
        i += 2;
      }
    }
  }

  const srvSection = text.split(/^services\s*$/im)[1]?.split(/^end\s*$/im)[0];
  if (srvSection) {
    const lines = srvSection.split(/\r?\n/);
    let order = 1;
    for (let i = 0; i < lines.length - 2; i++) {
      const meta = lines[i].trim();
      const name = cleanDecodedText(lines[i + 1] || '');
      const prov = cleanDecodedText(lines[i + 2] || '');
      if (/^[0-9a-f]+:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+:\d+:/i.test(meta) && name) {
        const m = meta.split(':');
        const sidHex = m[0];
        const tpKey = `${m[1]}:${m[2]}:${m[3]}`.toLowerCase();
        const svcType = Number(m[4]);
        const tp = tpMap.get(tpKey);
        const satName = tp?.pos ? `Satellite ${tp.pos}` : 'Nilesat 7°W';
        const sat = getOrCreateSatellite(satellites, satByKey, satName, tp?.pos || '7.0°W');
        const isRadio = svcType === 2 || svcType === 10;
        if (!isLikelySatelliteOnlyName(name)) {
          channels.push({
            id: makeId('ch'),
            order: order++,
            name,
            satelliteId: sat.id,
            satelliteName: sat.name,
            frequency: tp?.freq || 11000,
            symbolRate: tp?.sr || 27500,
            polar: tp?.polar || 'H',
            type: isRadio ? 'radio' : detectType(name, 'tv'),
            quality: detectQuality(name),
            category: isRadio ? 'راديو' : guessCategory(name),
            provider: prov.replace(/^p:/i, '').trim() ? providerName : providerName,
            favorite: false,
            locked: false,
            scrambled: false,
            sid: sidHex,
          });
        }
        i += 2;
      }
    }
  }

  return channels.length > 0 ? { satellites, channels } : null;
}

function parseEnigmaBouquet(text: string, ext: string, providerName: string): { satellites: Satellite[]; channels: Channel[] } | null {
  if (!/#SERVICE\s+/i.test(text)) return null;
  const satellites: Satellite[] = [];
  const satByKey = new Map<string, Satellite>();
  const channels: Channel[] = [];
  const lines = text.split(/\r?\n/);
  const defaultType: ChannelType = ext === 'radio' ? 'radio' : 'tv';
  let currentSat = getOrCreateSatellite(satellites, satByKey, 'Nilesat 7°W', '7.0°W');
  let order = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#SERVICE')) continue;
    const ref = line.replace(/^#SERVICE\s+/i, '').trim();
    const parts = ref.split(':');
    const descLine = lines[i + 1]?.trim() || '';
    let name = descLine.startsWith('#DESCRIPTION') ? descLine.replace(/^#DESCRIPTION\s+/i, '').trim() : '';
    if (!name && parts[10]) {
      try {
        name = decodeURIComponent(parts[10]);
      } catch {
        name = parts[10];
      }
    }
    name = cleanDecodedText(name);
    if (!name) continue;
    // Marker line = satellite/group header (flags 64)
    if (parts[1] === '64') {
      const meta = detectSatelliteMeta(name);
      if (meta) currentSat = getOrCreateSatellite(satellites, satByKey, meta.name, meta.position);
      continue;
    }
    if (isLikelySatelliteOnlyName(name)) {
      currentSat = getOrCreateSatellite(satellites, satByKey, name);
      continue;
    }
    channels.push({
      id: makeId('ch'),
      order: order++,
      name,
      satelliteId: currentSat.id,
      satelliteName: currentSat.name,
      frequency: 11000,
      symbolRate: 27500,
      polar: 'H',
      type: detectType(name, defaultType),
      quality: detectQuality(name),
      category: defaultType === 'radio' ? 'راديو' : guessCategory(name),
      provider: providerName,
      favorite: false,
      locked: false,
      scrambled: false,
      sid: parts[3] || undefined,
    });
  }

  return channels.length > 0 ? { satellites, channels } : null;
}

function parseXmlFile(text: string, providerName: string): { satellites: Satellite[]; channels: Channel[] } | null {
  if (!text.trim().startsWith('<') || !/<(channel|prog|service|program|tp|sat|gx|tv)/i.test(text)) return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'text/xml');
    if (doc.querySelector('parsererror')) return null;

    const satellites: Satellite[] = [];
    const satById = new Map<string, Satellite>();
    const satByName = new Map<string, Satellite>();

    // Collect satellites if declared
    doc.querySelectorAll('sat, satellite, Sat, Satellite').forEach((el) => {
      const rawId = el.getAttribute('id') || el.getAttribute('idx') || el.getAttribute('index') || '';
      const rawName = el.getAttribute('name') || el.querySelector('name, Name')?.textContent || '';
      const rawPos = el.getAttribute('pos') || el.getAttribute('angle') || el.getAttribute('position') || '';
      const name = cleanDecodedText(rawName);
      if (!name) return;
      const sat = getOrCreateSatellite(satellites, satByName, name, rawPos);
      if (rawId) satById.set(rawId, sat);
    });

    // Collect transponders if declared
    const tpById = new Map<string, { freq: number; sr: number; polar: Polarization; satId?: string }>();
    doc.querySelectorAll('tp, transponder, TP, Transponder').forEach((el) => {
      const rawId = el.getAttribute('id') || el.getAttribute('idx') || '';
      const freq = Number(el.getAttribute('freq') || el.getAttribute('frequency') || el.querySelector('freq, frequency')?.textContent || 0);
      const sr = Number(el.getAttribute('sr') || el.getAttribute('symbolRate') || el.querySelector('sr, symrate')?.textContent || 27500);
      const pol = normalizePolar(el.getAttribute('pol') || el.getAttribute('polar') || el.querySelector('pol, polar')?.textContent || 'H');
      const satId = el.getAttribute('sat_id') || el.getAttribute('satId') || undefined;
      if (rawId && freq > 0) {
        tpById.set(rawId, { freq: freq > 100000 ? Math.round(freq / 1000) : Math.round(freq), sr: sr > 100000 ? Math.round(sr / 1000) : Math.round(sr), polar: pol, satId });
      }
    });

    const nodes = doc.querySelectorAll('channel, prog, service, program, Channel, Prog, Service, Program, item');
    const channels: Channel[] = [];
    let order = 1;

    nodes.forEach((el) => {
      const name = cleanDecodedText(
        el.getAttribute('name') ||
          el.getAttribute('service_name') ||
          el.getAttribute('prog_name') ||
          el.querySelector('name, Name, service_name, title')?.textContent ||
          ''
      );
      if (!name || isLikelySatelliteOnlyName(name)) return;

      const tpId = el.getAttribute('tp_id') || el.getAttribute('tpId') || '';
      const tp = tpById.get(tpId);
      const satRef =
        el.getAttribute('sat_id') ||
        el.getAttribute('satId') ||
        el.getAttribute('satellite') ||
        el.querySelector('sat, satellite')?.textContent ||
        tp?.satId ||
        '';
      const sat = (satRef && satById.get(satRef)) || getOrCreateSatellite(satellites, satByName, satRef || 'Nilesat 7°W');

      const rawFreq = Number(el.getAttribute('freq') || el.getAttribute('frequency') || el.querySelector('freq, frequency')?.textContent || tp?.freq || 11000);
      const freq = rawFreq > 100000 ? Math.round(rawFreq / 1000) : Math.round(rawFreq) || 11000;
      const rawSr = Number(el.getAttribute('sr') || el.getAttribute('symbolRate') || el.querySelector('sr, symbolRate')?.textContent || tp?.sr || 27500);
      const sr = rawSr > 100000 ? Math.round(rawSr / 1000) : Math.round(rawSr) || 27500;
      const polar = normalizePolar(el.getAttribute('pol') || el.getAttribute('polar') || el.querySelector('pol, polar')?.textContent || tp?.polar || 'H');
      const isRadio = /radio|audio/i.test(el.getAttribute('type') || '') || detectType(name) === 'radio';

      channels.push({
        id: makeId('ch'),
        order: order++,
        name,
        satelliteId: sat.id,
        satelliteName: sat.name,
        frequency: freq,
        symbolRate: sr,
        polar,
        type: isRadio ? 'radio' : 'tv',
        quality: detectQuality(name),
        category: isRadio ? 'راديو' : guessCategory(name),
        provider: providerName,
        favorite: el.getAttribute('fav') === '1',
        locked: el.getAttribute('lock') === '1',
        scrambled: el.getAttribute('scramble') === '1' || el.getAttribute('cas') === '1',
        sid: el.getAttribute('sid') || el.getAttribute('service_id') || undefined,
        vpid: el.getAttribute('vpid') || undefined,
        apid: el.getAttribute('apid') || undefined,
      });
    });

    return channels.length > 0 ? { satellites, channels } : null;
  } catch {
    return null;
  }
}

function parseSatcoDx(text: string, providerName: string): { satellites: Satellite[]; channels: Channel[] } | null {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.some((l) => l.startsWith('SATCODX'))) return null;

  const satellites: Satellite[] = [];
  const satByName = new Map<string, Satellite>();
  const channels: Channel[] = [];
  let order = 1;

  for (const line of lines) {
    if (!line.startsWith('SATCODX') || line.length < 70) continue;
    // Standard SatcoDX column layout (SATCODX103 / SATCODX105)
    const satRaw = cleanDecodedText(line.slice(10, 28));
    const typeFlag = line.slice(28, 29).toUpperCase();
    const freqRaw = Number(line.slice(33, 42).trim());
    const polFlag = line.slice(42, 43);
    const nameRaw = cleanDecodedText(line.slice(43, 51).length >= 3 && /^[A-Za-z0-9\u0600-\u06FF]/.test(line.slice(43, 51).trim()) ? line.slice(43, 51) + line.slice(115, 130) : line.slice(43, 68));
    const srMatch = line.match(/(\d{4,5})\s*[HVLR]?/g);
    const freq = freqRaw > 100000 ? Math.round(freqRaw / 1000) : Math.round(freqRaw) || 11000;
    const srCandidate = srMatch ? Number(srMatch[srMatch.length - 1].replace(/\D/g, '')) : 27500;
    const sr = srCandidate >= 1000 && srCandidate <= 65000 ? srCandidate : 27500;
    const name = cleanDecodedText(nameRaw.replace(/\s{2,}/g, ' '));
    if (!name || isLikelySatelliteOnlyName(name)) continue;

    const sat = getOrCreateSatellite(satellites, satByName, satRaw || 'Nilesat 7°W');
    channels.push({
      id: makeId('ch'),
      order: order++,
      name,
      satelliteId: sat.id,
      satelliteName: sat.name,
      frequency: freq,
      symbolRate: sr,
      polar: normalizePolar(polFlag),
      type: typeFlag === 'R' ? 'radio' : detectType(name, 'tv'),
      quality: detectQuality(name),
      category: typeFlag === 'R' ? 'راديو' : guessCategory(name),
      provider: providerName,
      favorite: false,
      locked: false,
      scrambled: false,
    });
  }

  return channels.length > 0 ? { satellites, channels } : null;
}

function parseJsonOrCsvOrM3u(text: string, ext: string, providerName: string): { satellites: Satellite[]; channels: Channel[] } | null {
  const trimmed = text.trim();
  const satellites: Satellite[] = [];
  const satByName = new Map<string, Satellite>();
  const channels: Channel[] = [];

  // JSON
  if (ext === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const list = Array.isArray(parsed) ? parsed : parsed?.channels || parsed?.items || [];
      if (Array.isArray(list) && list.length > 0) {
        if (Array.isArray(parsed?.satellites)) {
          for (const s of parsed.satellites) {
            if (s?.name) getOrCreateSatellite(satellites, satByName, String(s.name), String(s.position || ''));
          }
        }
        let order = 1;
        for (const item of list) {
          const name = cleanDecodedText(String(item?.name || item?.title || ''));
          if (!name || isLikelySatelliteOnlyName(name)) continue;
          const sat = getOrCreateSatellite(satellites, satByName, String(item?.satelliteName || item?.satellite || 'Nilesat 7°W'));
          channels.push({
            id: makeId('ch'),
            order: order++,
            name,
            satelliteId: sat.id,
            satelliteName: sat.name,
            frequency: Number(item?.frequency || item?.freq || 11000) || 11000,
            symbolRate: Number(item?.symbolRate || item?.sr || 27500) || 27500,
            polar: normalizePolar(String(item?.polar || item?.pol || 'H')),
            type: item?.type === 'radio' ? 'radio' : detectType(name, 'tv'),
            quality: item?.quality || detectQuality(name),
            category: item?.category || guessCategory(name),
            provider: providerName,
            favorite: Boolean(item?.favorite),
            locked: Boolean(item?.locked),
            scrambled: Boolean(item?.scrambled),
            sid: item?.sid ? String(item.sid) : undefined,
          });
        }
        if (channels.length > 0) return { satellites, channels };
      }
    } catch {
      // Not valid JSON
    }
  }

  // M3U
  if (ext === 'm3u' || ext === 'm3u8' || /^#EXTM3U/i.test(trimmed)) {
    const lines = trimmed.split(/\r?\n/);
    let order = 1;
    for (const line of lines) {
      if (!line.startsWith('#EXTINF')) continue;
      const groupMatch = line.match(/group-title="([^"]+)"/i);
      const commaIdx = line.lastIndexOf(',');
      const name = cleanDecodedText(commaIdx >= 0 ? line.slice(commaIdx + 1) : '');
      if (!name || isLikelySatelliteOnlyName(name)) continue;
      const sat = getOrCreateSatellite(satellites, satByName, groupMatch?.[1] || 'Nilesat 7°W');
      channels.push({
        id: makeId('ch'),
        order: order++,
        name,
        satelliteId: sat.id,
        satelliteName: sat.name,
        frequency: 11000,
        symbolRate: 27500,
        polar: 'H',
        type: detectType(name, 'tv'),
        quality: detectQuality(name),
        category: guessCategory(name),
        provider: providerName,
        favorite: false,
        locked: false,
        scrambled: false,
      });
    }
    if (channels.length > 0) return { satellites, channels };
  }

  // CSV / TSV / TXT lines
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) {
    const delimiter = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : lines[0].includes(',') ? ',' : null;
    if (delimiter) {
      const header = lines[0].toLowerCase().split(delimiter).map((h) => h.replace(/"/g, '').trim());
      const nameIdx = header.findIndex((h) => /name|channel|قناة|الاسم/.test(h));
      const freqIdx = header.findIndex((h) => /freq|تردد/.test(h));
      const srIdx = header.findIndex((h) => /sr|symbol|ترميز/.test(h));
      const polIdx = header.findIndex((h) => /pol|استقطاب/.test(h));
      const satIdx = header.findIndex((h) => /sat|قمر/.test(h));
      const startRow = nameIdx >= 0 ? 1 : 0;
      let order = 1;
      for (let i = startRow; i < lines.length; i++) {
        const cols = lines[i].split(delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
        const name = cleanDecodedText(cols[nameIdx >= 0 ? nameIdx : 0] || '');
        if (!name || scoreChannelName(name) < 5 || isLikelySatelliteOnlyName(name)) continue;
        const satName = satIdx >= 0 && cols[satIdx] ? cols[satIdx] : 'Nilesat 7°W';
        const sat = getOrCreateSatellite(satellites, satByName, satName);
        channels.push({
          id: makeId('ch'),
          order: order++,
          name,
          satelliteId: sat.id,
          satelliteName: sat.name,
          frequency: freqIdx >= 0 ? Number(cols[freqIdx]) || 11000 : 11000,
          symbolRate: srIdx >= 0 ? Number(cols[srIdx]) || 27500 : 27500,
          polar: polIdx >= 0 ? normalizePolar(cols[polIdx] || 'H') : 'H',
          type: detectType(name, 'tv'),
          quality: detectQuality(name),
          category: guessCategory(name),
          provider: providerName,
          favorite: false,
          locked: false,
          scrambled: false,
        });
      }
      if (channels.length >= 2) return { satellites, channels };
    } else if (ext === 'txt') {
      let currentSat = getOrCreateSatellite(satellites, satByName, 'Nilesat 7°W', '7.0°W');
      let order = 1;
      for (const line of lines) {
        const meta = detectSatelliteMeta(line);
        if (meta && isLikelySatelliteOnlyName(line)) {
          currentSat = getOrCreateSatellite(satellites, satByName, meta.name, meta.position);
          continue;
        }
        const cleaned = cleanDecodedText(line.replace(/^\d+[\s.\-)]+/, ''));
        if (scoreChannelName(cleaned) >= 10) {
          const tpMatch = line.match(/(\d{4,5})\s*[/\s-]*([HVLR])\s*[/\s-]*(\d{4,5})/i);
          channels.push({
            id: makeId('ch'),
            order: order++,
            name: cleaned.replace(/\d{4,5}\s*[/\s-]*[HVLR]\s*[/\s-]*\d{4,5}/gi, '').trim() || cleaned,
            satelliteId: currentSat.id,
            satelliteName: currentSat.name,
            frequency: tpMatch ? Number(tpMatch[1]) : 11000,
            symbolRate: tpMatch ? Number(tpMatch[3]) : 27500,
            polar: tpMatch ? normalizePolar(tpMatch[2]) : 'H',
            type: detectType(cleaned, 'tv'),
            quality: detectQuality(cleaned),
            category: guessCategory(cleaned),
            provider: providerName,
            favorite: false,
            locked: false,
            scrambled: false,
          });
        }
      }
      if (channels.length >= 2) return { satellites, channels };
    }
  }

  return null;
}

/* ============================================================================
   Deep Aligned Binary Table Engine (Sunplus / GX / Daki / ALi / .service)
   Extracts ONLY validated aligned tables — never dumps random binary garbage!
============================================================================ */

interface BinaryCandidate {
  offset: number;
  name: string;
  score: number;
  length: number;
  isArabic: boolean;
}

function readNullTerminatedSlot(
  bytes: Uint8Array,
  offset: number,
  maxLen: number,
  encoding: Exclude<EncodingOption, 'auto'>
): string {
  const end = Math.min(bytes.length, offset + maxLen);
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    let realEnd = offset;
    for (let i = offset; i + 1 < end; i += 2) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) break;
      realEnd = i + 2;
    }
    return cleanDecodedText(decodeBytes(bytes.subarray(offset, realEnd), encoding));
  }
  let realEnd = offset;
  for (let i = offset; i < end; i++) {
    if (bytes[i] === 0 || bytes[i] === 0xff) break;
    realEnd = i + 1;
  }
  return cleanDecodedText(decodeBytes(bytes.subarray(offset, realEnd), encoding));
}

function tryExtractNearbyTransponder(bytes: Uint8Array, offset: number, stride: number): {
  frequency: number;
  symbolRate: number;
  polar: Polarization;
} {
  const windowStart = Math.max(0, offset - Math.min(stride, 24));
  const windowEnd = Math.min(bytes.length - 4, offset + stride + 20);
  let frequency = 0;
  let symbolRate = 0;
  let polar: Polarization = 'H';

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let p = windowStart; p < windowEnd - 2; p += 2) {
    const u16le = dv.getUint16(p, true);
    if (!frequency && u16le >= 10700 && u16le <= 12750) {
      frequency = u16le;
    } else if (!symbolRate && (u16le === 27500 || u16le === 30000 || u16le === 22000 || u16le === 29900 || (u16le >= 10000 && u16le <= 45000 && u16le !== frequency))) {
      symbolRate = u16le;
    }
  }
  if (!frequency) {
    for (let p = windowStart; p < windowEnd - 4; p += 2) {
      const u16be = dv.getUint16(p, false);
      if (u16be >= 10700 && u16be <= 12750) {
        frequency = u16be;
        break;
      }
    }
  }
  if (frequency && !symbolRate) symbolRate = 27500;
  return {
    frequency: frequency || 11000,
    symbolRate: symbolRate || 27500,
    polar,
  };
}

function scanAlignedBinaryTables(
  bytes: Uint8Array,
  encoding: Exclude<EncodingOption, 'auto'>,
  providerName: string
): {
  satellites: Satellite[];
  channels: Channel[];
  stride: number;
  maxNameLen: number;
  arabicRatio: number;
  avgScore: number;
} | null {
  const step = encoding === 'utf-16le' || encoding === 'utf-16be' ? 2 : 1;
  const maxNameLen = encoding === 'utf-16le' || encoding === 'utf-16be' ? 48 : 28;
  const minRun = 5;

  // Step 1: Collect high-confidence string runs across the file (cap scan at 6MB for speed)
  const scanLimit = Math.min(bytes.length, 6 * 1024 * 1024);
  const candidates: BinaryCandidate[] = [];

  for (let i = 0; i < scanLimit - 4; i += step) {
    const b0 = bytes[i];
    if (b0 === 0 || b0 === 0xff || b0 < 0x20) continue;
    // Skip if right inside another ASCII/Arabic run
    if (i > step - 1 && bytes[i - step] !== 0 && bytes[i - step] !== 0xff && bytes[i - step] >= 0x20) continue;

    // Also inspect length-prefixed prefix byte right before string
    const name = readNullTerminatedSlot(bytes, i, maxNameLen, encoding);
    if (name.length < 2) continue;

    const sc = scoreChannelName(name);
    if (sc >= 16) {
      const isArabic = /[\u0621-\u064A]{2,}/.test(name);
      candidates.push({ offset: i, name, score: sc, length: name.length, isArabic });
    }
  }

  if (candidates.length < minRun) return null;

  // Step 2: Detect dominant repeating record stride (exact fixed-record tables!)
  const strideCounts = new Map<number, number>();
  for (let i = 0; i < candidates.length; i++) {
    const o1 = candidates[i].offset;
    for (let j = i + 1; j < Math.min(candidates.length, i + 6); j++) {
      const d = candidates[j].offset - o1;
      if (d >= 16 && d <= 256) {
        strideCounts.set(d, (strideCounts.get(d) || 0) + 1);
      }
    }
  }

  let bestStride = 0;
  let bestCount = 0;
  for (const [d, cnt] of strideCounts.entries()) {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestStride = d;
    }
  }

  // Group candidates by alignment phase mod bestStride if a strong table stride exists
  let selected: BinaryCandidate[] = [];
  if (bestStride >= 16 && bestCount >= minRun) {
    const phaseGroups = new Map<number, BinaryCandidate[]>();
    for (const c of candidates) {
      const phase = c.offset % bestStride;
      const g = phaseGroups.get(phase) ?? [];
      g.push(c);
      phaseGroups.set(phase, g);
    }
    let bestPhaseGroup: BinaryCandidate[] = [];
    let bestPhaseScore = -1;
    for (const g of phaseGroups.values()) {
      if (g.length < minRun) continue;
      const arCount = g.filter((x) => x.isArabic).length;
      const sumScore = g.reduce((a, b) => a + b.score, 0) + arCount * 20;
      if (sumScore > bestPhaseScore) {
        bestPhaseScore = sumScore;
        bestPhaseGroup = g;
      }
    }
    if (bestPhaseGroup.length >= minRun) {
      selected = bestPhaseGroup;
    }
  }

  // Fallback: pick only ultra-high-confidence candidates in order (never random debris)
  if (selected.length < minRun) {
    selected = candidates.filter((c) => c.score >= 34);
    bestStride = 0;
  }

  if (selected.length < 3) return null;

  // Guarantee exact physical file order (strict ascending byte offset)
  selected.sort((a, b) => a.offset - b.offset);

  // Separate satellite headers from channels
  const satellites: Satellite[] = [];
  const satByName = new Map<string, Satellite>();
  let currentSat = getOrCreateSatellite(satellites, satByName, 'Nilesat 7°W', '7.0°W');
  const channels: Channel[] = [];
  const seenOffsets = new Set<number>();
  let order = 1;

  for (const c of selected) {
    if (seenOffsets.has(c.offset)) continue;
    seenOffsets.add(c.offset);

    if (isLikelySatelliteOnlyName(c.name)) {
      currentSat = getOrCreateSatellite(satellites, satByName, c.name);
      currentSat.byteOffset = c.offset;
      continue;
    }

    const tp = bestStride > 0 ? tryExtractNearbyTransponder(bytes, c.offset, bestStride) : { frequency: 11000, symbolRate: 27500, polar: 'H' as Polarization };

    channels.push({
      id: makeId('ch'),
      order: order++,
      name: c.name,
      satelliteId: currentSat.id,
      satelliteName: currentSat.name,
      frequency: tp.frequency,
      symbolRate: tp.symbolRate,
      polar: tp.polar,
      type: detectType(c.name, 'tv'),
      quality: detectQuality(c.name),
      category: guessCategory(c.name),
      provider: providerName,
      favorite: false,
      locked: false,
      scrambled: false,
      byteOffset: c.offset,
      recordLength: bestStride || maxNameLen,
      rawNameMaxBytes: bestStride ? Math.min(maxNameLen, Math.max(12, bestStride - 8)) : maxNameLen,
      sourceEncoding: encoding,
    });
  }

  if (channels.length < 3) return null;

  const arCount = channels.filter((c) => /[\u0621-\u064A]{2,}/.test(c.name)).length;
  const avgScore = selected.reduce((a, b) => a + b.score, 0) / selected.length;

  return {
    satellites,
    channels,
    stride: bestStride,
    maxNameLen,
    arabicRatio: arCount / channels.length,
    avgScore,
  };
}

/**
 * Inspects how a raw byte buffer decodes under every supported encoding,
 * returning sample channel names and readability score so the user can choose visually.
 */
export function inspectEncodings(bytes: Uint8Array, providerName = 'Esmail Galhoum'): EncodingPreviewItem[] {
  const encodings: Array<{ id: Exclude<EncodingOption, 'auto'>; label: string }> = [
    { id: 'windows-1256', label: 'Windows-1256 (عربي قياسي)' },
    { id: 'utf-8', label: 'UTF-8 (عالمي)' },
    { id: 'iso-8859-6', label: 'ISO-8859-6 (عربي قديم)' },
    { id: 'utf-16le', label: 'UTF-16 LE' },
    { id: 'utf-16be', label: 'UTF-16 BE' },
  ];

  const items: EncodingPreviewItem[] = [];

  for (const enc of encodings) {
    const res = scanAlignedBinaryTables(bytes, enc.id, providerName);
    if (res && res.channels.length > 0) {
      const arabicCount = res.channels.filter((c) => /[\u0621-\u064A]{2,}/.test(c.name)).length;
      const sampleNames = res.channels.slice(0, 6).map((c) => c.name);
      items.push({
        encoding: enc.id,
        label: enc.label,
        sampleNames,
        arabicCount,
        totalFound: res.channels.length,
        readabilityScore: Math.round(res.avgScore + res.arabicRatio * 40),
      });
    } else {
      // Try plain text decode sample
      const text = decodeBytes(bytes.subarray(0, 8192), enc.id);
      const lines = text
        .split(/[\r\n\0]+/)
        .map(cleanDecodedText)
        .filter((l) => scoreChannelName(l) >= 12);
      const arabicCount = lines.filter((l) => /[\u0621-\u064A]{2,}/.test(l)).length;
      items.push({
        encoding: enc.id,
        label: enc.label,
        sampleNames: lines.slice(0, 6),
        arabicCount,
        totalFound: lines.length,
        readabilityScore: lines.length > 0 ? Math.min(90, lines.length * 4 + arabicCount * 6) : 0,
      });
    }
  }

  return items.sort((a, b) => b.readabilityScore - a.readabilityScore);
}

/* ============================================================================
   Main Universal Parse Entry Point
============================================================================ */

export interface ParseOptions {
  profile: ReceiverProfileId;
  encoding: EncodingOption;
  developerName: string;
  developerChannelName: string;
  autoAddDevChannel: boolean;
}

export async function parseReceiverFile(
  file: File,
  options: ParseOptions
): Promise<ParsedDataset> {
  const initialBuf = new Uint8Array(await file.arrayBuffer());
  const unpacked = await unpackArchiveIfNeeded(file.name, initialBuf);
  return parseReceiverBytes(unpacked.fileName, unpacked.bytes, options, unpacked.archiveSourceName, unpacked.warnings);
}

export function parseReceiverBytes(
  fileName: string,
  bytes: Uint8Array,
  options: ParseOptions,
  archiveSourceName?: string,
  initialWarnings: string[] = []
): ParsedDataset {
  const ext = getFileExtension(fileName);
  const warnings = [...initialWarnings];
  const providerName = options.developerName.trim() || 'Esmail Galhoum';
  const binary = isProbablyBinary(bytes);

  const chosenEncoding: Exclude<EncodingOption, 'auto'> =
    options.encoding === 'auto' ? autoPickEncoding(bytes) : options.encoding;

  let detectedFormat = 'ملف غير معروف';
  let result: { satellites: Satellite[]; channels: Channel[] } | null = null;
  let originalText: string | undefined;
  let binaryRecordStride: number | undefined;
  let binaryNameMaxLen: number | undefined;
  let usedEncoding: EncodingOption = chosenEncoding;

  // 1. Try structured text formats first (XML, Enigma2 lamedb/.tv/.radio, SatcoDX, JSON, M3U, CSV/TXT)
  if (!binary || ext === 'xml' || ext === 'sdx' || ext === 'tv' || ext === 'radio' || /lamedb/i.test(fileName)) {
    const text = decodeBytes(bytes, chosenEncoding);
    originalText = text;

    if (options.profile === 'enigma2' || /lamedb/i.test(fileName)) {
      result = parseEnigmaLamedb(text, providerName);
      if (result) detectedFormat = 'Enigma2 lamedb';
    }
    if (!result && (ext === 'tv' || ext === 'radio' || /#SERVICE\s+/i.test(text))) {
      result = parseEnigmaBouquet(text, ext, providerName);
      if (result) detectedFormat = 'Enigma2 Bouquet';
    }
    if (!result) {
      result = parseXmlFile(text, providerName);
      if (result) detectedFormat = options.profile === 'gx' ? 'GX XML' : 'XML Database';
    }
    if (!result) {
      result = parseSatcoDx(text, providerName);
      if (result) detectedFormat = 'SatcoDX';
    }
    if (!result) {
      result = parseJsonOrCsvOrM3u(text, ext, providerName);
      if (result) detectedFormat = ext.toUpperCase() || 'قائمة نصية';
    }
  }

  // 2. Deep binary scan (prefers Arabic table when encoding=auto!)
  if (!result) {
    if (options.encoding === 'auto') {
      const trials: Exclude<EncodingOption, 'auto'>[] = ['windows-1256', 'utf-8', 'utf-16le', 'iso-8859-6'];
      let bestTrial: ReturnType<typeof scanAlignedBinaryTables> = null;
      let bestEnc: Exclude<EncodingOption, 'auto'> = 'windows-1256';
      let bestRank = -1;

      for (const enc of trials) {
        const trial = scanAlignedBinaryTables(bytes, enc, providerName);
        if (!trial) continue;
        // Strongly prefer Arabic tables when real Arabic names are present!
        const rank =
          trial.avgScore +
          Math.min(trial.channels.length, 400) * 0.12 +
          trial.arabicRatio * 80;
        if (rank > bestRank) {
          bestRank = rank;
          bestTrial = trial;
          bestEnc = enc;
        }
      }

      if (bestTrial) {
        result = { satellites: bestTrial.satellites, channels: bestTrial.channels };
        usedEncoding = bestEnc;
        binaryRecordStride = bestTrial.stride || undefined;
        binaryNameMaxLen = bestTrial.maxNameLen;
        detectedFormat = `جدول ثنائي (${ext ? '.' + ext : options.profile})`;
      }
    } else {
      const trial = scanAlignedBinaryTables(bytes, chosenEncoding, providerName);
      if (trial) {
        result = { satellites: trial.satellites, channels: trial.channels };
        usedEncoding = chosenEncoding;
        binaryRecordStride = trial.stride || undefined;
        binaryNameMaxLen = trial.maxNameLen;
        detectedFormat = `جدول ثنائي (${ext ? '.' + ext : options.profile})`;
      }
    }
  }

  // 3. Check if file is encrypted / compressed proprietary firmware
  if (!result || result.channels.length === 0) {
    const entropy = shannonEntropy(bytes);
    const encryptedOrUnreadable = entropy > 7.4;
    if (encryptedOrUnreadable) {
      warnings.push(
        'يبدو أن هذا الملف مشفّر أو مضغوط بصيغة خاصة بالريسيفر. يرجى تصدير ملف القنوات فقط (بصيغة .bin / .sdx / .xml / .service) أو تجربة ترميز آخر من زر «فحص ومعاينة الترميزات».'
      );
    } else {
      warnings.push(
        'لم يتم العثور على جدول قنوات واضح بهذا الترميز. جرّب الضغط على «فحص ومعاينة الترميزات» أو تغيير نوع الريسيفر.'
      );
    }
    return {
      fileName,
      fileExtension: ext,
      archiveSourceName,
      profileUsed: options.profile,
      detectedFormat: encryptedOrUnreadable ? 'ملف مشفّر/مضغوط' : 'تعذّر القراءة',
      encodingUsed: usedEncoding,
      satellites: [],
      channels: [],
      warnings,
      rawBytes: bytes,
      originalText,
      encryptedOrUnreadable,
    };
  }

  const finalChannels = ensureDeveloperChannelOnSatellites(
    result.channels,
    result.satellites,
    options.developerChannelName,
    options.developerName,
    options.autoAddDevChannel
  );

  return {
    fileName,
    fileExtension: ext,
    archiveSourceName,
    profileUsed: options.profile,
    detectedFormat,
    encodingUsed: usedEncoding,
    satellites: result.satellites,
    channels: finalChannels,
    warnings,
    rawBytes: bytes,
    originalText,
    binaryRecordStride,
    binaryNameMaxLen,
  };
}
