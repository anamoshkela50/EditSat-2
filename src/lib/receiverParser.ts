import { gunzipSync, unzlibSync } from 'fflate';
import JSZip from 'jszip';
import type {
  Channel,
  ChannelQuality,
  ChannelType,
  EncodingOption,
  EncodingPreviewItem,
  FileDiagnostics,
  ParsedDataset,
  Polarization,
  RawJsonChannelArrayMeta,
  RawStructuredJsonMeta,
  ReceiverProfileId,
  Satellite,
} from '../types';
import { guessCategory } from './arabizeDictionary';
import { ensureDeveloperChannelOnSatellites, makeId } from './utils';

const KNOWN_SATELLITE_PATTERNS: Array<[RegExp, string, string]> = [
  [/nile\s*sat|نايل\s*سات|eutelsat\s*7\s*w|(?<![\d.])7(?:\.0)?\s*°?\s*w\b/i, 'Nilesat 7°W', '7.0°W'],
  [/eutelsat\s*8\s*w|(?<![\d.])8(?:\.0)?\s*°?\s*w\b/i, 'Eutelsat 8°W', '8.0°W'],
  [/eutelsat\s*5\s*w|(?<![\d.])5(?:\.0)?\s*°?\s*w\b/i, 'Eutelsat 5°W', '5.0°W'],
  [/badr|بدر|arabsat\s*26|عرب\s*سات|(?<![\d.])26(?:\.0)?\s*°?\s*e\b/i, 'Badr 26°E', '26.0°E'],
  [/arabsat\s*5a|(?<![\d.])30\.5\s*°?\s*e\b/i, 'Arabsat 5A 30.5°E', '30.5°E'],
  [/arabsat\s*5c|(?<![\d.])20(?:\.0)?\s*°?\s*e\b/i, 'Arabsat 5C 20°E', '20.0°E'],
  [/es'?hail|سهيل\s*سات|(?<![\d.])25\.5\s*°?\s*e\b/i, "Es'hailSat 25.5°E", '25.5°E'],
  [/hot\s*bird|هوت\s*بيرد|الاورب|الأورب|(?<![\d.])13(?:\.0)?\s*°?\s*e\b/i, 'Hotbird 13°E', '13.0°E'],
  [/astra\s*4|(?<![\d.])4\.8\s*°?\s*e\b|sirius/i, 'Astra 4.8°E', '4.8°E'],
  [/astra\s*19|استرا\s*19|أسترا\s*19|(?<![\d.])19\.2\s*°?\s*e\b/i, 'Astra 19.2°E', '19.2°E'],
  [/astra\s*23|(?<![\d.])23\.5\s*°?\s*e\b/i, 'Astra 23.5°E', '23.5°E'],
  [/astra\s*28|(?<![\d.])28\.2\s*°?\s*e\b/i, 'Astra 28.2°E', '28.2°E'],
  [/astra\s*31|(?<![\d.])31\.5\s*°?\s*e\b/i, 'Astra 31.5°E', '31.5°E'],
  [/yah\s*sat|al\s*yah|ياه\s*سات|(?<![\d.])52\.5\s*°?\s*e\b/i, 'Yahsat 52.5°E', '52.5°E'],
  [/turkmen|monaco\s*sat|تركمين|موناكو\s*سات|(?<![\d.])52(?:\.0)?\s*°?\s*e\b/i, 'TurkmenAlem 52°E', '52.0°E'],
  [/turk\s*sat|ترك\s*سات|تركسات|(?<![\d.])42(?:\.0)?\s*°?\s*e\b/i, 'Turksat 42°E', '42.0°E'],
  [/amos|اموس|أموس|(?<![\d.])4(?:\.0)?\s*°?\s*w\b/i, 'Amos 4°W', '4.0°W'],
  [/eutelsat\s*3\.?1\b|(?<![\d.])3\.1\s*°?\s*e\b/i, 'Eutelsat 3.1°E', '3.1°E'],
  [/eutelsat\s*3\b|(?<![\d.])3(?:\.0)?\s*°?\s*e\b/i, 'Eutelsat 3°E', '3.0°E'],
  [/eutelsat\s*7\b|(?<![\d.])7(?:\.0)?\s*°?\s*e\b/i, 'Eutelsat 7°E', '7.0°E'],
  [/eutelsat\s*9\b|(?<![\d.])9(?:\.0)?\s*°?\s*e\b/i, 'Eutelsat 9°E', '9.0°E'],
  [/eutelsat\s*10\b|(?<![\d.])10(?:\.0)?\s*°?\s*e\b/i, 'Eutelsat 10°E', '10.0°E'],
  [/eutelsat\s*12\.?5\b|(?<![\d.])12\.5\s*°?\s*w\b/i, 'Eutelsat 12.5°W', '12.5°W'],
  [/eutelsat\s*16|يوتل\s*سات\s*16|(?<![\d.])16(?:\.0)?\s*°?\s*e\b/i, 'Eutelsat 16°E', '16.0°E'],
  [/eutelsat\s*21|(?<![\d.])21\.[56]\s*°?\s*e\b/i, 'Eutelsat 21.5°E', '21.5°E'],
  [/eutelsat\s*33|(?<![\d.])33(?:\.0)?\s*°?\s*e\b/i, 'Eutelsat 33°E', '33.0°E'],
  [/eutelsat\s*36|(?<![\d.])36(?:\.0)?\s*°?\s*e\b/i, 'Eutelsat 36°E', '36.0°E'],
  [/eutelsat\s*70|(?<![\d.])70\.5\s*°?\s*e\b/i, 'Eutelsat 70.5°E', '70.5°E'],
  [/hispa\s*sat|هيسبا\s*سات|هيسباسات|(?<![\d.])30(?:\.0)?\s*°?\s*w\b/i, 'Hispasat 30°W', '30.0°W'],
  [/hellas\s*sat|هيلاس\s*سات|هيلاس|(?<![\d.])39(?:\.0)?\s*°?\s*e\b/i, 'HellasSat 39°E', '39.0°E'],
  [/thor|ثور|intelsat\s*10|(?<![\d.])0\.8\s*°?\s*w\b|(?<![\d.])1(?:\.0)?\s*°?\s*w\b/i, 'Thor 0.8°W', '0.8°W'],
  [/bulgaria\s*sat|بلغاريا\s*سات|(?<![\d.])1\.9\s*°?\s*e\b/i, 'BulgariaSat 1.9°E', '1.9°E'],
  [/express.*14|(?<![\d.])14(?:\.0)?\s*°?\s*w\b/i, 'Express AM8 14°W', '14.0°W'],
  [/express|اكسبرس|أكسبرس|اكسبريس|(?<![\d.])53(?:\.0)?\s*°?\s*e\b/i, 'Express 53°E', '53.0°E'],
  [/azer\s*space|اذربيجان|أذربيجان|(?<![\d.])46(?:\.0)?\s*°?\s*e\b/i, 'Azerspace 46°E', '46.0°E'],
  [/yamal.*90|(?<![\d.])90(?:\.0)?\s*°?\s*e\b/i, 'Yamal 90°E', '90.0°E'],
  [/yamal|يامال|(?<![\d.])55(?:\.0)?\s*°?\s*e\b/i, 'Yamal 55°E', '55.0°E'],
  [/pak\s*sat|باك\s*سات|(?<![\d.])38(?:\.0)?\s*°?\s*e\b/i, 'PakSat 38°E', '38.0°E'],
  [/belinter\s*sat|بيلنتر\s*سات|(?<![\d.])51\.5\s*°?\s*e\b/i, 'Belintersat 51.5°E', '51.5°E'],
  [/rascom|راس\s*كوم|(?<![\d.])2\.8\s*°?\s*e\b/i, 'Rascom 2.8°E', '2.8°E'],
  [/alcom\s*sat|الكوم\s*سات|ألكوم\s*سات|(?<![\d.])24\.8\s*°?\s*w\b/i, 'Alcomsat 24.8°W', '24.8°W'],
  [/nss\s*12|(?<![\d.])57(?:\.0)?\s*°?\s*e\b/i, 'NSS 12 57°E', '57.0°E'],
  [/nss\s*7|(?<![\d.])20(?:\.0)?\s*°?\s*w\b/i, 'NSS 7 20°W', '20.0°W'],
  [/intelsat\s*34|(?<![\d.])34\.5\s*°?\s*w\b/i, 'Intelsat 34.5°W', '34.5°W'],
  [/intelsat\s*38|(?<![\d.])45(?:\.0)?\s*°?\s*e\b/i, 'Intelsat 38 45°E', '45.0°E'],
  [/intelsat\s*20|(?<![\d.])68\.5\s*°?\s*e\b/i, 'Intelsat 20 68.5°E', '68.5°E'],
  [/intelsat\s*39|(?<![\d.])62(?:\.0)?\s*°?\s*e\b/i, 'Intelsat 39 62°E', '62.0°E'],
  [/intelsat.*85|horizons\s*2|(?<![\d.])85(?:\.0)?\s*°?\s*e\b/i, 'Intelsat 15 85°E', '85.0°E'],
  [/telstar\s*12|(?<![\d.])15(?:\.0)?\s*°?\s*w\b/i, 'Telstar 12 15°W', '15.0°W'],
  [/ses\s*4|(?<![\d.])22(?:\.0)?\s*°?\s*w\b/i, 'SES 4 22°W', '22.0°W'],
  [/ses\s*5|(?<![\d.])5(?:\.0)?\s*°?\s*e\b/i, 'SES 5 5°E', '5.0°E'],
  [/abs\s*2|(?<![\d.])75(?:\.0)?\s*°?\s*e\b/i, 'ABS 2 75°E', '75.0°E'],
  [/asia\s*sat|(?<![\d.])100\.5\s*°?\s*e\b|(?<![\d.])105\.5\s*°?\s*e\b/i, 'AsiaSat 105.5°E', '105.5°E'],
  [/apstar|(?<![\d.])76\.5\s*°?\s*e\b/i, 'Apstar 76.5°E', '76.5°E'],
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

const ORBITAL_POS_RE = /\b(\d{1,3}(?:\.\d)?)\s*°?\s*([EWew])\b/;

export function detectOrbitalPosition(raw: string): string {
  const m = raw.match(ORBITAL_POS_RE);
  if (!m) return '';
  const deg = Number(m[1]);
  if (!Number.isFinite(deg) || deg < 0 || deg > 180) return '';
  return `${deg.toFixed(1)}°${m[2].toUpperCase()}`;
}

export function detectSatelliteMeta(raw: string): { name: string; position: string } | null {
  const s = raw.trim();
  if (!s) return null;
  const hasArabic = /[\u0621-\u064A]{2,}/.test(s);
  for (const [re, name, position] of KNOWN_SATELLITE_PATTERNS) {
    if (re.test(s)) {
      // Preserve the file's original Arabic satellite name!
      return { name: hasArabic ? s : name, position: detectOrbitalPosition(s) || position };
    }
  }
  const pos = detectOrbitalPosition(s);
  if (pos && s.length <= 28 && !/\b(tv|hd|sd|sport|news|drama|cinema|movie|quran|music|kanal|channel|قناة)\b/i.test(s)) {
    return { name: s, position: pos };
  }
  return null;
}

const SAT_PREFIX_EN_RE =
  /^\s*(?:nile\s*sat|badr|arab\s*sat|hot\s*bird|astra|yah\s*sat|al\s*yah|turk\s*sat|amos|eutelsat|hispa\s*sat|hellas\s*sat|thor|express|azer\s*space|bulgaria\s*sat|es'?hail|intelsat|turkmen\s*alem|monaco\s*sat|yamal|pak\s*sat|belinter\s*sat|rascom|alcom\s*sat|ses|telstar|nss|abs|asia\s*sat|apstar|measat|sirius|korsat|koreasat|chinasat|optus|galaxy|amazonas|star\s*one|ku[_\s-]*band|c[_\s-]*band)\b/i;

const SAT_PREFIX_AR_RE =
  /^\s*(?:قمر\s+)?(?:نايل\s*سات|نايلسات|بدر|عرب\s*سات|عربسات|سهيل\s*سات|هوت\s*بيرد|هوتبيرد|الأوروبي|الاوروبي|اوربي|أموس|اموس|ياه\s*سات|ياهسات|تركسات|ترك\s*سات|أسترا|استرا|يوتلسات|يوتل\s*سات|انتلسات|إنتلسات|هيسباسات|هيسبا\s*سات|هيلاس\s*سات|هيلاس|ثور|أذربيجان|اذربيجان|أكسبرس|اكسبرس|اكسبريس|باك\s*سات|يامال|ألكوم\s*سات|الكوم\s*سات|بلغاريا\s*سات|راس\s*كوم|تركمين|موناكو\s*سات)/;

export function isLikelySatelliteOnlyName(raw: string): boolean {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 36) return false;
  // Never classify an obvious TV/radio channel as a satellite header
  if (/\b(tv|hd|sd|fhd|uhd|4k|sport|sports|news|drama|cinema|movie|quran|music|kids|radio|fm|channel)\b/i.test(cleaned)) {
    return false;
  }
  if (/(قناة|قرآن|قران|سنه|سنة|دراما|أفلام|افلام|سينما|سيما|أطفال|اطفال|رياضة|الرياضية|أخبار|اخبار|راديو|اذاعة|إذاعة)/.test(cleaned)) {
    return false;
  }
  if (SAT_PREFIX_EN_RE.test(cleaned) && /^[\w\s.'\-/()°]+$/.test(cleaned)) {
    return true;
  }
  if (SAT_PREFIX_AR_RE.test(cleaned) && cleaned.length <= 30) {
    return true;
  }
  // Pure orbital coordinate like "7.0W", "13.0°E", "52.5E"
  if (/^\d{1,3}(?:\.\d)?\s*°?\s*[EWew]$/.test(cleaned)) {
    return true;
  }
  // Name ending explicitly with satellite position like "KU_Eutelsat 36B 36.0E" or "C_Intelsat 68.5E"
  if (cleaned.length <= 26 && /^(?:[A-Za-z][\w\s.\-]{1,18})\s+\d{1,3}(?:\.\d)?\s*°?\s*[EWew]$/.test(cleaned)) {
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

/**
 * Repairs UTF-8 Arabic byte sequences that were mistakenly decoded as Latin-1/Windows-1252
 * (e.g. "Ø§Ù„Ø¬Ø²ÙŠØ±Ø©" -> "الجزيرة") ONLY when strict UTF-8 decoding succeeds AND increases Arabic letters.
 */
function repairUtf8Mojibake(raw: string): string {
  if (!/[\u00C2-\u00DF][\u0080-\u00BF]|[\u00E0-\u00EF][\u0080-\u00BF]{2}/.test(raw)) {
    return raw;
  }
  // All characters must fit inside a single byte (0x00..0xFF)
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code > 0xff) return raw;
    bytes[i] = code;
  }
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const beforeAr = (raw.match(/[\u0600-\u06FF]/g) || []).length;
    const afterAr = (decoded.match(/[\u0600-\u06FF]/g) || []).length;
    if (afterAr > beforeAr) return decoded;
  } catch {
    // Not valid UTF-8 mojibake sequence
  }
  return raw;
}

function cleanDecodedText(raw: string): string {
  const unrepaired = repairUtf8Mojibake(raw);
  const normalized = /[\uFB50-\uFDFF\uFE70-\uFEFC]/.test(unrepaired) ? unrepaired.normalize('NFKC') : unrepaired;
  return normalized
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\uFFFD/g, '')
    // Remove decorative/filler tatweel (including presentation/kashida variants) between or around Arabic letters WITHOUT splitting words
    .replace(/[\u0640\uFE73\uFE70\uFE71]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strictly scores whether a decoded string is a genuine TV/Radio channel name.
 * Rejects RAR/binary garbage like "dump_all.bin/", "'KpuTC3$w`@wZm", "حBظظjYfه", "+ם~ב", "كجQ".
 */
export function scoreChannelName(raw: string): number {
  const s = cleanDecodedText(raw);
  if (s.length < 2 || s.length > 48) return -100;

  // Reject archive/file/system names immediately
  if (/dump_all|\.(bin|rar|zip|abs|db|sdx|udf|xml|tar|gz|7z|exe|dll|so|cfg|ini|img|rom)\b/i.test(s)) return -100;
  if (/[\\<>;=`~$^§¤±×÷¿¡،؛؟µÿ]/.test(s)) return -100;
  if (/^[\d\u0660-\u0669\s\-_+.:#*'"|/()«»\[\]{}﴿﴾۩۞★☆◆◇●♥►◄♪♫•]+$/.test(s)) return -100;

  // Reject non-Arabic / non-Latin junk scripts (Hebrew, Cyrillic, Greek, CJK, Thai, etc.)
  // Allow common decorative Arabic/media symbols in U+25A0..U+26FF (★☆◆◇●♥►◄♪♫)
  if (/[\u0370-\u05FF\u0900-\u0EFF\u1000-\u1FFF\u2100-\u259F\u2700-\u2FFF\u3000-\u9FFF\uAC00-\uD7AF]/.test(s)) {
    return -100;
  }

  // Reject classic ISO-8859-6 <-> Windows-1256 / binary mojibake Latin-1 symbols (allow °, ·, «, »)
  if (/[\u00A1-\u00AA\u00AC-\u00AF\u00B1-\u00B6\u00B8-\u00BA\u00BC-\u00FF]/.test(s)) {
    return -100;
  }

  // Strip repeated decorative bars/dots/hyphens/tatweel/ornaments only for scoring
  const strippedDecor = s
    .replace(/[«»﴿﴾۩۞★☆◆◇●♥►◄♪♫•\[\]{}]/g, ' ')
    .replace(/[|\-._*\u0640]{2,}/g, ' ')
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (strippedDecor.length < 2) return -100;

  // Reject excessive weird punctuation (allow legitimate dots, hyphens, plus, &, |, /, parentheses, and spaces)
  const weirdPunct = (strippedDecor.match(/[!@#$%^*?"',`_\\;]/g) || []).length;
  if (weirdPunct >= 2) return -100;
  if (weirdPunct === 1 && !/[!&'+-]/.test(strippedDecor)) return -100;

  // Reject leading/trailing garbage punctuation (allow trailing '+' for Canal+/MBC+/OSN+)
  if (/^['"` ,;!@#$%^*+\-/]|['"`,;_/\-]$/.test(strippedDecor)) return -100;

  const arabicLetters = (strippedDecor.match(/[\u0621-\u064A\u0671\u067E\u0686\u0698\u06AF]/g) || []).length;
  const arabicDiacritics = (strippedDecor.match(/[\u064B-\u0652]/g) || []).length;
  const latinLetters = (strippedDecor.match(/[A-Za-z]/g) || []).length;
  const digits = (strippedDecor.match(/[0-9\u0660-\u0669]/g) || []).length;
  const spaces = (strippedDecor.match(/ /g) || []).length;
  const allowedSymbols = (strippedDecor.match(/[.\-+&|/():_]/g) || []).length;
  const validTotal = arabicLetters + latinLetters + digits + spaces + allowedSymbols;

  if (validTotal < strippedDecor.length) return -100;
  if (arabicDiacritics >= 2 && arabicLetters <= 4) return -100;
  if (arabicLetters + latinLetters < 2) return -100;
  // Reject Persian/Urdu high-byte artifacts (e.g. 0x90 -> گ in Windows-1256) mixed with Latin or digits
  if (/[\u067E\u0686\u0698\u06AF]/.test(strippedDecor) && (latinLetters > 0 || digits > 0)) {
    return -100;
  }

  // Allow legitimate mixed Arabic+Latin short tokens like "قرآنHD", "MBC1مصر", "ONدراما", "CNبالعربية" — reject random binary mixes like "كhايا" / "ذhرخأ1C"
  const tokens = strippedDecor.split(' ').filter(Boolean);
  for (const tok of tokens) {
    const tAr = (tok.match(/[\u0621-\u064A\u0671\u067E\u0686\u0698\u06AF]/g) || []).length;
    const tLat = (tok.match(/[A-Za-z]/g) || []).length;
    if (tAr > 0 && tLat > 0) {
      const stripped = tok.replace(/(FHD|UHD|4K|HD|SD|TV)$/i, '');
      if (/[\u0621-\u064A\u0671\u067E\u0686\u0698\u06AF]/.test(stripped) && /[A-Za-z]/.test(stripped)) {
        const hasKnownPrefix = /^(MBC|DMC|CBC|ON|ART|OSN|BBC|FOX|SKY|SSC|NRT|LBC|MTV|B4U|ZEE|TEN|ROT|NILE|MIX|CN|AD|HD|SD|TV|FM)\d*[\u0621-\u064A]/i.test(stripped);
        if (!hasKnownPrefix) {
          return -100;
        }
      }
    }
    if (tAr > 0 && /\d/.test(tok) && !/(1|2|3|4|5|6|7|8|9|10|24|4K)$/i.test(tok) && !/^[\u0621-\u064A]{3,}\d+$/.test(tok)) {
      return -100;
    }
    if (tLat >= 4) {
      const transitions = (tok.match(/[a-z][A-Z]|[A-Z][a-z][A-Z]/g) || []).length;
      const upper = tok.toUpperCase();
      if (transitions >= 2 && !KNOWN_TV_TOKENS.has(upper)) return -100;
    }
    if (/[a-zA-Z]\d[a-zA-Z]/.test(tok) && !/^(B4U|F24|M6|3D|H265|S4C|C5|E4|W9|M4|V1|G1)$/i.test(tok)) return -100;
  }

  let score = 0;

  if (arabicLetters >= 2) {
    score += 28 + Math.min(arabicLetters, 16) * 2;
    const rareChars = (strippedDecor.match(/[ظضذغثخ]/g) || []).length;
    if (rareChars >= 5 && rareChars >= arabicLetters * 0.85) return -100;
    // Only reject 5+ repeated Arabic/Latin letters (never decorative bars already stripped!)
    if (/([\u0621-\u064AA-Za-z])\1\1\1\1/.test(strippedDecor)) return -100;
    // Real Arabic channel words bonus
    if (/(قناة|قرآن|قران|سنه|سنة|مصر|العربية|الجزيرة|دراما|أفلام|افلام|سينما|سيما|أطفال|اطفال|رياضة|الرياضية|أخبار|اخبار|النهار|الحياة|المجد|السنة|السعودية|دبي|أبوظبي|كوميدي|مباشر|زمان|النيل|القاهرة|صدى|البلد|المحور|الرحمة|اقرأ|اقرا|الرسالة|الناس|سبيستون|طيور|كراميش|روتانا|ميلودي|الأهلي|الاهلي|الزمالك|الكاس|فتافيت|سميرة|مزيكا|وناسة|شعبيات|مولد|الحدث|الغد|الشرق|الشارقة|افريقيا|قطر|حق|عثيمين|النبوى|النبوي|الإرث|الارث|اون|تايم|سبورت|مسلسلات|اكشن|موفيز|كلاسيك|حكايات|بوليود|هوليوود|الوطن|نور|صفا|وصال|هدى|ندى|مكة|المدينة|شمس|فجر|سما|ماجد|بطوط|ميكي|كرتون|ناشيونال|وثائقي|طبخ|سفرة|مكس|بلاس|اخبار|اليوم)/.test(strippedDecor)) {
      score += 42;
    }
    if (/\bال[\u0621-\u064A]{2,}/.test(strippedDecor)) score += 16;
    if (arabicLetters === 2 && latinLetters === 0 && !/(حق|ال|هو|دي|ون|ام|مي|غد|بي|سي|او|ار|كي|جي|تي|اس|ان|اي|صف|نور|صا|حا|نا|ما|دا|را|سا|فا|لا|ها)/.test(strippedDecor)) {
      return -100;
    }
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
  if (sampleLen === 0) return false;
  let nulls = 0;
  let ctrl = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) nulls++;
    else if (b < 9 || (b > 13 && b < 32)) ctrl++;
  }
  return nulls >= 3 || ctrl > sampleLen * 0.015;
}

function hasTextFormatMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 3) return false;
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
  while (start < Math.min(bytes.length, 64) && (bytes[start] === 0x20 || bytes[start] === 0x09 || bytes[start] === 0x0a || bytes[start] === 0x0d)) {
    start++;
  }
  const head = new TextDecoder('ascii', { fatal: false }).decode(bytes.subarray(start, Math.min(bytes.length, start + 32)));
  return (
    head.startsWith('SATCODX') ||
    head.startsWith('<') ||
    head.startsWith('eDVB services') ||
    head.startsWith('#NAME') ||
    head.startsWith('#SERVICE') ||
    head.startsWith('#EXTM3U') ||
    head.startsWith('{') ||
    head.startsWith('[')
  );
}

function isZlibHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x78 &&
    (bytes[1] === 0x01 || bytes[1] === 0x5e || bytes[1] === 0x9c || bytes[1] === 0xda) &&
    ((bytes[0] << 8) | bytes[1]) % 31 === 0
  );
}

function isSqliteBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  // "SQLite format 3\0"
  const magic = [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00];
  for (let i = 0; i < 16; i++) {
    if (bytes[i] !== magic[i]) return false;
  }
  return true;
}

function isRfc1950ZlibAt(bytes: Uint8Array, off: number): boolean {
  if (off + 8 > bytes.length) return false;
  const b0 = bytes[off];
  const b1 = bytes[off + 1];
  return (
    b0 === 0x78 &&
    (b1 === 0x01 || b1 === 0x5e || b1 === 0x9c || b1 === 0xda) &&
    ((b0 << 8) | b1) % 31 === 0
  );
}

function isGzipAt(bytes: Uint8Array, off: number): boolean {
  return off + 10 <= bytes.length && bytes[off] === 0x1f && bytes[off + 1] === 0x8b && bytes[off + 2] === 0x08;
}

function tryDecompressEmbeddedStream(
  bytes: Uint8Array
): { bytes: Uint8Array; kind: 'zlib' | 'gzip'; offset: number } | null {
  if (bytes.length < 16) return null;
  const scanLimit = Math.min(bytes.length - 12, 65536);
  let zlibAttempts = 0;
  let gzipAttempts = 0;
  let best: { bytes: Uint8Array; kind: 'zlib' | 'gzip'; offset: number } | null = null;

  for (let off = 0; off < scanLimit; off++) {
    const b0 = bytes[off];
    if (b0 !== 0x78 && b0 !== 0x1f) continue;

    if (b0 === 0x78 && zlibAttempts < 32 && isRfc1950ZlibAt(bytes, off)) {
      zlibAttempts++;
      try {
        const out = unzlibSync(bytes.subarray(off));
        if (out.length >= 64 && (off === 0 || out.length >= (bytes.length - off) * 0.35)) {
          if (!best || out.length > best.bytes.length) {
            best = { bytes: out, kind: 'zlib', offset: off };
            if (out.length >= 2048 || off === 0) return best;
          }
        }
      } catch {
        // False positive header or truncated chunk; continue scanning
      }
    } else if (b0 === 0x1f && gzipAttempts < 16 && isGzipAt(bytes, off)) {
      gzipAttempts++;
      try {
        const out = gunzipSync(bytes.subarray(off));
        if (out.length >= 64 && (off === 0 || out.length >= (bytes.length - off) * 0.35)) {
          if (!best || out.length > best.bytes.length) {
            best = { bytes: out, kind: 'gzip', offset: off };
            if (out.length >= 2048 || off === 0) return best;
          }
        }
      } catch {
        // Not a valid gzip stream at this offset
      }
    }
  }
  return best;
}

function unwrapEmbeddedStreams(
  bytes: Uint8Array
): { bytes: Uint8Array; notes: string[]; decompressed: boolean } {
  let cur = bytes;
  const notes: string[] = [];
  let decompressed = false;
  for (let layer = 0; layer < 3; layer++) {
    // Do not attempt to scan inside already-plain text files
    if (hasTextFormatMagic(cur) && !isProbablyBinary(cur)) break;
    const hit = tryDecompressEmbeddedStream(cur);
    if (!hit) break;
    cur = hit.bytes;
    decompressed = true;
    const loc = hit.offset > 0 ? ` بعد ترويسة ${hit.offset} بايت` : '';
    notes.push(`تم فك ضغط ملف SDX (${hit.kind}${loc}) تلقائياً.`);
  }
  return { bytes: cur, notes, decompressed };
}

function findAsciiSequence(bytes: Uint8Array, pattern: string, maxOffset: number): number {
  const limit = Math.min(bytes.length - pattern.length, maxOffset);
  if (limit < 0) return -1;
  const first = pattern.charCodeAt(0);
  for (let i = 0; i <= limit; i++) {
    if (bytes[i] !== first) continue;
    let ok = true;
    for (let j = 1; j < pattern.length; j++) {
      if (bytes[i + j] !== pattern.charCodeAt(j)) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function findEmbeddedTextOffset(
  bytes: Uint8Array
): { kind: 'satcodx' | 'xml' | 'json'; offset: number } | null {
  const maxOff = Math.min(bytes.length - 8, 65536);
  const candidates: Array<{ kind: 'satcodx' | 'xml' | 'json'; offset: number; priority: number }> = [];

  const satcoOff = findAsciiSequence(bytes, 'SATCODX', maxOff);
  if (satcoOff >= 0) {
    candidates.push({ kind: 'satcodx', offset: satcoOff, priority: 100 });
  }

  const xmlPrologOff = findAsciiSequence(bytes, '<?xml', maxOff);
  if (xmlPrologOff >= 0) {
    candidates.push({ kind: 'xml', offset: xmlPrologOff, priority: 95 });
  } else {
    const xmlTags = ['<satellites', '<Satellites', '<channels', '<Channels', '<ChannelList', '<DB', '<GX', '<root', '<sat ', '<prog '];
    for (const tag of xmlTags) {
      const tagOff = findAsciiSequence(bytes, tag, maxOff);
      if (tagOff >= 0) {
        candidates.push({ kind: 'xml', offset: tagOff, priority: 85 });
        break;
      }
    }
  }

  // Detect GX/StarSat SDX & CHL/Chmax JSON object or stream after optional binary header
  const jsonKeyRe = /"(?:sat|sat_list|tp|tp_list|prog|prog_name|ch|ch_name|chName|channelList|channels|service|services|freq|name|list|tv|tv_list|radio|hd|ver|version|transponder|satellite)[^"]*"\s*:/i;
  const decoder = new TextDecoder('ascii', { fatal: false });
  for (let i = 0; i <= maxOff; i++) {
    const b = bytes[i];
    if (b !== 0x7b && b !== 0x5b) continue; // '{' or '['
    const peek = decoder.decode(bytes.subarray(i, Math.min(bytes.length, i + 180)));
    if (jsonKeyRe.test(peek)) {
      candidates.push({ kind: 'json', offset: i, priority: 90 });
      break;
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.offset - b.offset || b.priority - a.priority);
  return { kind: candidates[0].kind, offset: candidates[0].offset };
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

function looksLikeArchiveBytes(bytes: Uint8Array): 'rar' | 'zip' | 'gz' | 'zlib' | null {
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
  // ZLIB magic (used by some compressed .sdx / .bin receiver lists)
  if (isZlibHeader(bytes)) {
    return 'zlib';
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

  if (kind === 'zlib') {
    try {
      const decompressed = unzlibSync(bytes);
      if (decompressed.length > 64) {
        warnings.push(`تم فك ضغط ملف (${fileName}) المضغوط بصيغة zlib تلقائياً.`);
        return { fileName, bytes: decompressed, archiveSourceName: fileName, warnings };
      }
    } catch {
      // false positive zlib header; continue reading raw bytes
    }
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
    'utf-16be',
  ];

  // For text files, verify UTF-8 validity first — but still check Arabic density
  if (!isProbablyBinary(bytes) || textHint) {
    try {
      const strict = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFC]/.test(strict) || strict.length > 0) return 'utf-8';
    } catch {
      // Not valid UTF-8 -> fall through to Arabic codepages
    }
  }

  let best: Exclude<EncodingOption, 'auto'> = 'windows-1256';
  let bestScore = -1;

  for (const enc of candidates) {
    const sample = bytes.length > 65536 ? bytes.subarray(0, 65536) : bytes;
    const text = decodeBytes(sample, enc);
    const ar = (text.match(/[\u0621-\u064A\uFB50-\uFDFF\uFE70-\uFEFC]{2,}/g) || []).length;
    const alHits = (text.match(/ال[\u0621-\u064A]{2,}/g) || []).length;
    const repl = (text.match(/\uFFFD/g) || []).length;
    const junk = (text.match(/[\u0370-\u05FF]/g) || []).length;
    const mojibake = (text.match(/[àâçèéêëîïôùûüÀÂÇÈÉÊËÎÏÔÙÛÜ]/g) || []).length;
    const sc = ar * 4 + alHits * 10 - repl * 3 - junk * 5 - mojibake * 8;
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
  const cleanedRaw = cleanDecodedText(rawName);
  const meta = detectSatelliteMeta(cleanedRaw);
  const hasArabic = /[\u0621-\u064A]{2,}/.test(cleanedRaw);
  const name = hasArabic ? cleanedRaw : meta?.name || cleanedRaw || 'Nilesat 7°W';
  const position = meta?.position || detectOrbitalPosition(cleanedRaw) || fallbackPos;
  const key = (position ? `${position}|${name}` : name).toLowerCase();
  const existing = byName.get(key) || byName.get(name.toLowerCase());
  if (existing) {
    if (!existing.position && position) existing.position = position;
    return existing;
  }
  const sat: Satellite = {
    id: makeId('sat'),
    name,
    position,
  };
  sats.push(sat);
  byName.set(key, sat);
  byName.set(name.toLowerCase(), sat);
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
        const posMeta = tp?.pos ? detectSatelliteMeta(tp.pos) : null;
        const satName = posMeta?.name || (tp?.pos ? `Satellite ${tp.pos}` : 'Nilesat 7°W');
        const satPos = posMeta?.position || tp?.pos || '7.0°W';
        const sat = getOrCreateSatellite(satellites, satByKey, satName, satPos);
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
      else if (isLikelySatelliteOnlyName(name)) currentSat = getOrCreateSatellite(satellites, satByKey, name);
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
  const start = text.indexOf('<');
  const end = text.lastIndexOf('>');
  if (start < 0 || end <= start) return null;
  const sliced = text.slice(start, end + 1);
  if (!/<(channel|prog|service|program|tp|sat|gx|tv)/i.test(sliced)) return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(sliced, 'text/xml');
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
      const parentSatEl = el.closest('sat, satellite, Sat, Satellite');
      const satRef =
        el.getAttribute('sat_id') ||
        el.getAttribute('satId') ||
        el.getAttribute('satellite') ||
        el.querySelector('sat, satellite')?.textContent ||
        tp?.satId ||
        parentSatEl?.getAttribute('id') ||
        parentSatEl?.getAttribute('idx') ||
        parentSatEl?.getAttribute('index') ||
        parentSatEl?.getAttribute('name') ||
        parentSatEl?.querySelector('name, Name')?.textContent ||
        '';
      const sat =
        (satRef && (satById.get(satRef) || satByName.get(satRef.trim().toLowerCase()))) ||
        getOrCreateSatellite(satellites, satByName, satRef || 'Nilesat 7°W');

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
        originalName: name,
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
    const shortName = line.slice(43, 51);
    const extName = line.length >= 127 ? line.slice(115, 127) : '';
    const rawName = (shortName + extName).trim() || line.slice(43, 68);
    const srCol = Number(line.slice(69, 74).trim());
    const srMatch = line.match(/(\d{4,5})\s*[HVLR]?/g);
    const freq = freqRaw > 100000 ? Math.round(freqRaw / 1000) : Math.round(freqRaw) || 11000;
    const srCandidate =
      srCol >= 1000 && srCol <= 65000
        ? srCol
        : srMatch
        ? Number(srMatch[srMatch.length - 1].replace(/\D/g, ''))
        : 27500;
    const sr = srCandidate >= 1000 && srCandidate <= 65000 ? srCandidate : 27500;
    const name = cleanDecodedText(rawName.replace(/\s{2,}/g, ' '));
    if (!name || isLikelySatelliteOnlyName(name)) continue;

    // Extract orbital position from standard SatcoDX position column (e.g. "0070W" or "0130E")
    let fallbackPos = '';
    const posSlice = line.length >= 105 ? line.slice(98, 106) : '';
    const posM = posSlice.match(/(\d{3})(\d)\s*([EWew])/);
    if (posM) {
      const deg = Number(posM[1]) + Number(posM[2]) / 10;
      if (deg >= 0 && deg <= 180) fallbackPos = `${deg.toFixed(1)}°${posM[3].toUpperCase()}`;
    }

    const sat = getOrCreateSatellite(satellites, satByName, satRaw || 'Nilesat 7°W', fallbackPos);
    channels.push({
      id: makeId('ch'),
      order: order++,
      name,
      originalName: name,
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

function extractJsonObjectsFromStream(text: string): unknown[] {
  const trimmed = text.replace(/\u0000/g, '').trim();
  if (!trimmed) return [];
  // Fast path: single valid JSON object or array
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const single = JSON.parse(trimmed);
      return Array.isArray(single) ? single : [single];
    } catch {
      // Fall through to balanced-brace multi-object stream scanner (NDJSON / concatenated JSON)
    }
  }

  const objects: unknown[] = [];
  const len = trimmed.length;
  let i = 0;

  while (i < len) {
    const startBrace = trimmed.indexOf('{', i);
    const startBracket = trimmed.indexOf('[', i);
    let start = -1;
    let openCh = '{';
    let closeCh = '}';
    if (startBrace >= 0 && (startBracket < 0 || startBrace < startBracket)) {
      start = startBrace;
      openCh = '{';
      closeCh = '}';
    } else if (startBracket >= 0) {
      start = startBracket;
      openCh = '[';
      closeCh = ']';
    } else {
      break;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let j = start; j < len; j++) {
      const ch = trimmed[j];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === openCh) {
        depth++;
      } else if (ch === closeCh) {
        depth--;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }

    if (end < 0) break;
    const chunk = trimmed.slice(start, end + 1);
    try {
      const parsed = JSON.parse(chunk);
      if (Array.isArray(parsed)) {
        for (const item of parsed) objects.push(item);
      } else if (parsed && typeof parsed === 'object') {
        objects.push(parsed);
      }
    } catch {
      // Skip malformed chunk and keep scanning
    }
    i = end + 1;
  }

  return objects;
}

function pickFirstProp(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) {
    if (k in obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      return obj[k];
    }
  }
  return undefined;
}

function parseSdxFreq(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n > 100000000) return Math.round(n / 1000000);
  if (n > 100000) return Math.round(n / 1000);
  return Math.round(n);
}

function parseSdxSr(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 27500;
  if (n > 100000) return Math.round(n / 1000);
  const rounded = Math.round(n);
  return rounded >= 500 && rounded <= 65000 ? rounded : 27500;
}

function parseSdxOrbitalPos(obj: Record<string, unknown>): string {
  const rawPos = pickFirstProp(obj, ['position', 'pos', 'orbital', 'orbit', 'angle', 'longitude', 'lon', 'sat_pos', 'satPos', 'deg']);
  if (rawPos === undefined) return '';
  if (typeof rawPos === 'string') {
    const detected = detectOrbitalPosition(rawPos);
    if (detected) return detected;
  }
  const n = Number(rawPos);
  if (!Number.isFinite(n)) return '';
  const dirRaw = String(pickFirstProp(obj, ['dir', 'direction', 'ew', 'west_east', 'hemisphere']) || '').toUpperCase();
  if (dirRaw === 'W' || dirRaw === '1') {
    const deg = Math.abs(n) > 180 ? Math.abs(n) / 10 : Math.abs(n);
    return deg <= 180 ? `${deg.toFixed(1)}°W` : '';
  }
  if (dirRaw === 'E' || dirRaw === '0') {
    const deg = Math.abs(n) > 180 ? Math.abs(n) / 10 : Math.abs(n);
    return deg <= 180 ? `${deg.toFixed(1)}°E` : '';
  }
  if (n < 0 && Math.abs(n) <= 180) return `${Math.abs(n).toFixed(1)}°W`;
  if (n > 1800 && n <= 3600) return `${((3600 - n) / 10).toFixed(1)}°W`;
  if (n > 180 && n <= 1800) return `${(n / 10).toFixed(1)}°E`;
  if (n > 0 && n <= 180) return `${n.toFixed(1)}°E`;
  return '';
}

function findFirstPresentKey(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    if (k in obj && obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      return k;
    }
  }
  return undefined;
}

function parseOptionalOrderNumber(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n);
}

const SDX_SAT_LIST_KEYS = ['satellites', 'sats', 'SatList', 'SAT', 'satellite_list', 't_sat', 'sat_list', 'satlist', 'satellites_list', 'SatelliteList', 'Satellites'];
const SDX_TP_LIST_KEYS = ['transponders', 'tps', 'TpList', 'TP', 'transponder_list', 't_tp', 'tp_list', 'tplist', 'TransponderList', 'Transponders'];
const SDX_CH_LIST_KEYS = ['channels', 'progs', 'programs', 'services', 'ProgList', 'ChannelList', 'channelList', 'tv', 'tv_list', 'TVList', 'TV', 'ch', 't_prog', 'ch_list', 'chan_list', 'prog_list', 'program_list', 'Programs', 'Channels', 'ServiceList', 'services_list', 'items'];
const SDX_RADIO_LIST_KEYS = ['radio', 'radio_list', 'RadioList', 'Radio'];
const SDX_WRAPPER_KEYS = ['data', 'db', 'result', 'payload', 'database', 'root', 'export'];

const CH_NAME_KEYS = ['name', 'title', 'prog_name', 'progName', 'ch_name', 'chName', 'channel_name', 'service_name', 'serviceName', 'ServiceName', 'ProgName', 'ChannelName', 's_name', 'sName', 'str_name', 'Name', 'Title', 'label', 'n'];
const CH_ORDER_KEYS = ['order', 'num', 'number', 'chNum', 'ch_num', 'chNo', 'ch_no', 'progNo', 'prog_no', 'lcn', 'LCN', 'channelNum', 'channel_num', 'index', 'idx', 'pos'];
const CH_FAV_KEYS = ['favorite', 'fav', 'is_fav', 'isFav'];
const CH_LOCK_KEYS = ['locked', 'lock', 'is_lock', 'isLock'];
const CH_SCRAM_KEYS = ['scrambled', 'scramble', 'cas', 'is_scramble', 'isScramble', 'encrypt', 'encrypted'];
const CH_SAT_NAME_KEYS = ['satelliteName', 'sat_name', 'satName', 'SatName', 'satellite', 'satellite_name'];
const CH_FREQ_KEYS = ['freq', 'frequency', 'tp_freq', 'Freq', 'Frequency', 'f'];
const CH_SR_KEYS = ['sr', 'symbolRate', 'symbol_rate', 'symrate', 'sym_rate', 'symRate', 'sym', 'SR', 'SymbolRate', 's'];
const CH_POL_KEYS = ['polar', 'pol', 'polarity', 'polarization', 'Pol', 'Polar', 'p'];

function parseSdxJsonOrStream(
  text: string,
  providerName: string
): { satellites: Satellite[]; channels: Channel[]; rawJsonMeta?: RawStructuredJsonMeta } | null {
  if (!text.includes('{') && !text.includes('[')) return null;
  const trimmed = text.trim();

  let roots: unknown[] = [];
  let isNdjson = false;
  let prettyPrint = false;
  let isTopLevelArray = false;

  // Prefer single valid JSON parse so top-level object OR array structure is preserved 1:1 on export
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      isTopLevelArray = true;
      roots = [parsed];
    } else if (parsed && typeof parsed === 'object') {
      roots = [parsed];
    }
    prettyPrint = /\n\s{2,}"/.test(trimmed);
  } catch {
    roots = extractJsonObjectsFromStream(text);
    isNdjson = roots.length > 1;
    prettyPrint = false;
  }

  if (roots.length === 0) return null;

  const satEntries: Array<Record<string, unknown>> = [];
  const tpEntries: Array<Record<string, unknown>> = [];
  const chArrays: RawJsonChannelArrayMeta[] = [];
  const chEntries: Array<{ obj: Record<string, unknown>; forceRadio: boolean; arrMetaIdx: number; origItemIdx: number }> = [];
  let isStandaloneStream = false;

  const sampleKey = (arr: unknown[], keys: string[]): string | undefined => {
    for (const item of arr) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const hit = findFirstPresentKey(item as Record<string, unknown>, keys);
        if (hit) return hit;
      }
    }
    return undefined;
  };

  const registerChannelArray = (
    rootIdx: number,
    path: string[],
    key: string,
    arr: unknown[],
    forceRadio: boolean
  ) => {
    const validItems = arr.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
    if (validItems.length === 0) return;
    const nameKey = sampleKey(validItems, CH_NAME_KEYS) || 'name';
    const meta: RawJsonChannelArrayMeta = {
      rootIdx,
      path,
      key,
      nameKey,
      orderKey: sampleKey(validItems, CH_ORDER_KEYS),
      favKey: sampleKey(validItems, CH_FAV_KEYS),
      lockKey: sampleKey(validItems, CH_LOCK_KEYS),
      scramKey: sampleKey(validItems, CH_SCRAM_KEYS),
      satKey: sampleKey(validItems, CH_SAT_NAME_KEYS),
      freqKey: sampleKey(validItems, CH_FREQ_KEYS),
      srKey: sampleKey(validItems, CH_SR_KEYS),
      polKey: sampleKey(validItems, CH_POL_KEYS),
      isRadio: forceRadio || undefined,
    };
    const arrMetaIdx = chArrays.length;
    chArrays.push(meta);
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        chEntries.push({ obj: item as Record<string, unknown>, forceRadio, arrMetaIdx, origItemIdx: i });
      }
    }
  };

  const walkNode = (node: unknown, rootIdx: number, path: string[], depth: number): boolean => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
    const rec = node as Record<string, unknown>;
    let matched = false;

    for (const k of SDX_SAT_LIST_KEYS) {
      if (Array.isArray(rec[k])) {
        matched = true;
        for (const item of rec[k] as unknown[]) {
          if (item && typeof item === 'object' && !Array.isArray(item)) satEntries.push(item as Record<string, unknown>);
        }
      }
    }
    for (const k of SDX_TP_LIST_KEYS) {
      if (Array.isArray(rec[k])) {
        matched = true;
        for (const item of rec[k] as unknown[]) {
          if (item && typeof item === 'object' && !Array.isArray(item)) tpEntries.push(item as Record<string, unknown>);
        }
      }
    }
    for (const k of SDX_CH_LIST_KEYS) {
      if (Array.isArray(rec[k])) {
        const arr = rec[k] as unknown[];
        registerChannelArray(rootIdx, path, k, arr, false);
        matched = true;
      }
    }
    for (const k of SDX_RADIO_LIST_KEYS) {
      if (Array.isArray(rec[k])) {
        const arr = rec[k] as unknown[];
        registerChannelArray(rootIdx, path, k, arr, true);
        matched = true;
      }
    }

    if (depth < 3) {
      for (const wk of SDX_WRAPPER_KEYS) {
        if (rec[wk] && typeof rec[wk] === 'object' && !Array.isArray(rec[wk])) {
          if (walkNode(rec[wk], rootIdx, [...path, wk], depth + 1)) {
            matched = true;
          }
        }
      }
    }

    return matched;
  };

  if (isTopLevelArray) {
    const arr = roots[0] as unknown[];
    // Handle top-level array of channel objects directly
    registerChannelArray(0, [], '', arr, false);
  } else {
    for (let rootIdx = 0; rootIdx < roots.length; rootIdx++) {
      const root = roots[rootIdx];
      if (!root || typeof root !== 'object' || Array.isArray(root)) continue;
      if (walkNode(root, rootIdx, [], 0)) continue;

      const rec = root as Record<string, unknown>;
      // Standalone stream object (NDJSON / StarSat SDX Mode 2A)
      const objType = String(rec.type ?? rec.kind ?? rec.record_type ?? '').toLowerCase();
      const hasFreq = pickFirstProp(rec, CH_FREQ_KEYS) !== undefined;
      const hasSr = pickFirstProp(rec, CH_SR_KEYS) !== undefined;
      const hasChName = pickFirstProp(rec, ['prog_name', 'progName', 'ch_name', 'chName', 'channel_name', 'service_name', 'serviceName', 'ServiceName', 'ProgName', 'ChannelName', 's_name', 'sName', 'str_name']) !== undefined;
      const hasGenericName = pickFirstProp(rec, ['name', 'title', 'Name', 'Title', 'label', 'n']) !== undefined;
      const hasPos = pickFirstProp(rec, ['position', 'pos', 'orbital', 'orbit', 'angle', 'longitude', 'lon', 'sat_pos', 'satPos', 'deg']) !== undefined;
      const hasServiceId = pickFirstProp(rec, ['sid', 'service_id', 'ServiceId', 'vpid', 'video_pid', 'VideoPid', 'apid', 'audio_pid']) !== undefined;
      const hasTpRef = pickFirstProp(rec, ['tp_id', 'tpId', 'tp_idx', 'tpIdx', 'transponder_id', 'transponderId', 'tp_no', 'tpNo']) !== undefined;

      if (objType === 'sat' || objType === 'satellite' || (hasPos && !hasFreq && !hasServiceId && !hasChName)) {
        satEntries.push(rec);
      } else if (objType === 'tp' || objType === 'transponder' || (hasFreq && hasSr && !hasChName && !hasServiceId && !hasGenericName)) {
        tpEntries.push(rec);
      } else if (objType === 'tv' || objType === 'radio' || objType === 'channel' || objType === 'prog' || objType === 'service' || hasChName || (hasGenericName && (hasFreq || hasServiceId || hasTpRef))) {
        isStandaloneStream = true;
        const arrMetaIdx = chArrays.length;
        chArrays.push({
          rootIdx,
          path: [],
          key: '',
          nameKey: findFirstPresentKey(rec, CH_NAME_KEYS) || 'name',
          orderKey: findFirstPresentKey(rec, CH_ORDER_KEYS),
          favKey: findFirstPresentKey(rec, CH_FAV_KEYS),
          lockKey: findFirstPresentKey(rec, CH_LOCK_KEYS),
          scramKey: findFirstPresentKey(rec, CH_SCRAM_KEYS),
          satKey: findFirstPresentKey(rec, CH_SAT_NAME_KEYS),
          freqKey: findFirstPresentKey(rec, CH_FREQ_KEYS),
          srKey: findFirstPresentKey(rec, CH_SR_KEYS),
          polKey: findFirstPresentKey(rec, CH_POL_KEYS),
          isRadio: objType === 'radio' || undefined,
        });
        chEntries.push({ obj: rec, forceRadio: objType === 'radio', arrMetaIdx, origItemIdx: 0 });
      }
    }
  }

  if (chEntries.length === 0) return null;

  const satellites: Satellite[] = [];
  const satByName = new Map<string, Satellite>();
  const satById = new Map<string, Satellite>();
  const satPositional: Satellite[] = [];

  for (let i = 0; i < satEntries.length; i++) {
    const s = satEntries[i];
    const rawName = String(
      pickFirstProp(s, ['name', 'sat_name', 'satName', 'SatName', 'satellite_name', 'satelliteName', 'Name', 'title', 's_name', 'n']) || ''
    );
    const pos = parseSdxOrbitalPos(s);
    const label = cleanDecodedText(rawName) || (pos ? `Satellite ${pos}` : `Satellite ${i + 1}`);
    const created = getOrCreateSatellite(satellites, satByName, label, pos);
    satPositional.push(created);

    const idVal = pickFirstProp(s, ['id', 'idx', 'index', 'sat_id', 'satId', 'sat_idx', 'satIdx', 'sat_no', 'satNo', 'no', 'num', 's_id']);
    if (idVal !== undefined) satById.set(String(idVal), created);
    if (!satById.has(String(i))) satById.set(String(i), created);
  }

  const tpById = new Map<string, { freq: number; sr: number; polar: Polarization; satId?: string }>();
  const tpPositional: Array<{ freq: number; sr: number; polar: Polarization; satId?: string }> = [];
  for (let i = 0; i < tpEntries.length; i++) {
    const t = tpEntries[i];
    const freq = parseSdxFreq(pickFirstProp(t, CH_FREQ_KEYS));
    if (freq <= 0) continue;
    const sr = parseSdxSr(pickFirstProp(t, CH_SR_KEYS));
    const polar = normalizePolar(String(pickFirstProp(t, CH_POL_KEYS) ?? 'H'));
    const satRefRaw = pickFirstProp(t, ['sat_id', 'satId', 'satelliteId', 'satellite_id', 'sat_idx', 'satIdx', 'sat_no', 'satNo', 'sat', 'satellite', 's_id']);
    const tpObj = { freq, sr, polar, satId: satRefRaw !== undefined ? String(satRefRaw) : undefined };
    tpPositional.push(tpObj);

    const tpIdRaw = pickFirstProp(t, ['id', 'idx', 'index', 'tp_id', 'tpId', 'tp_idx', 'tpIdx', 'tp_no', 'tpNo', 'no']);
    if (tpIdRaw !== undefined) tpById.set(String(tpIdRaw), tpObj);
    if (!tpById.has(String(i))) tpById.set(String(i), tpObj);
  }

  const channels: Channel[] = [];
  let order = 1;

  for (const { obj: item, forceRadio, arrMetaIdx, origItemIdx } of chEntries) {
    const rawName = String(pickFirstProp(item, CH_NAME_KEYS) || '');
    const name = cleanDecodedText(rawName);
    if (!name || isLikelySatelliteOnlyName(name)) continue;

    const tpRefRaw = pickFirstProp(item, ['tp_id', 'tpId', 'tp_idx', 'tpIdx', 'transponder_id', 'transponderId', 'tp_no', 'tpNo', 'tp']);
    const tp = tpRefRaw !== undefined ? tpById.get(String(tpRefRaw)) || tpPositional[Number(tpRefRaw)] : undefined;

    const satRefRaw = pickFirstProp(item, ['sat_id', 'satId', 'satelliteId', 'satellite_id', 'sat_idx', 'satIdx', 'sat_no', 'satNo', 'sat', 's_id']);
    const satNameRaw = pickFirstProp(item, CH_SAT_NAME_KEYS);

    let sat: Satellite | undefined;
    if (satRefRaw !== undefined) {
      sat = satById.get(String(satRefRaw)) || satPositional[Number(satRefRaw)];
    }
    if (!sat && tp?.satId !== undefined) {
      sat = satById.get(tp.satId) || satPositional[Number(tp.satId)];
    }
    if (!sat && satNameRaw !== undefined) {
      sat = getOrCreateSatellite(satellites, satByName, cleanDecodedText(String(satNameRaw)) || String(satNameRaw));
    }
    if (!sat) {
      sat = satPositional[0] || getOrCreateSatellite(satellites, satByName, 'Nilesat 7°W', '7.0°W');
    }

    const freq = parseSdxFreq(pickFirstProp(item, CH_FREQ_KEYS)) || tp?.freq || 0;
    const srRaw = pickFirstProp(item, CH_SR_KEYS);
    const sr = srRaw !== undefined ? parseSdxSr(srRaw) : tp?.sr || 27500;
    const polRaw = pickFirstProp(item, CH_POL_KEYS);
    const polar = polRaw !== undefined ? normalizePolar(String(polRaw)) : tp?.polar || 'H';

    const typeRaw = String(pickFirstProp(item, ['type', 'service_type', 'srv_type', 'tv_radio']) ?? '').toLowerCase();
    const isRadio =
      forceRadio ||
      item.is_radio === true ||
      item.is_radio === 1 ||
      item.radio === true ||
      item.radio === 1 ||
      /radio|audio|^r$|^2$/.test(typeRaw) ||
      detectType(name) === 'radio';

    const favVal = pickFirstProp(item, CH_FAV_KEYS);
    const lockVal = pickFirstProp(item, CH_LOCK_KEYS);
    const scramVal = pickFirstProp(item, CH_SCRAM_KEYS);
    const hdVal = pickFirstProp(item, ['isHd', 'is_hd', 'hd']);
    const sidVal = pickFirstProp(item, ['sid', 'service_id', 'ServiceId']);
    const vpidVal = pickFirstProp(item, ['vpid', 'video_pid', 'VideoPid']);
    const apidVal = pickFirstProp(item, ['apid', 'audio_pid', 'AudioPid']);
    const sourceOrder = parseOptionalOrderNumber(pickFirstProp(item, CH_ORDER_KEYS));

    const quality: ChannelQuality =
      typeof item.quality === 'string' && /^(HD|SD|UHD|4K)$/i.test(item.quality)
        ? (item.quality.toUpperCase() as ChannelQuality)
        : hdVal === true || hdVal === 1 || hdVal === '1'
          ? 'HD'
          : detectQuality(name);

    channels.push({
      id: makeId('ch'),
      order: order++,
      name,
      originalName: name,
      satelliteId: sat.id,
      satelliteName: sat.name,
      frequency: freq,
      symbolRate: sr,
      polar,
      type: isRadio ? 'radio' : 'tv',
      quality,
      category: (typeof item.category === 'string' && item.category.trim() ? item.category.trim() : isRadio ? 'راديو' : guessCategory(name)),
      provider: providerName,
      favorite: favVal === true || favVal === 1 || favVal === '1',
      locked: lockVal === true || lockVal === 1 || lockVal === '1',
      scrambled: scramVal === true || scramVal === 1 || scramVal === '1',
      sid: sidVal !== undefined ? String(sidVal) : undefined,
      vpid: vpidVal !== undefined ? String(vpidVal) : undefined,
      apid: apidVal !== undefined ? String(apidVal) : undefined,
      sourceOrder,
      rawRecordRef: `${arrMetaIdx}:${origItemIdx}`,
    });
  }

  if (channels.length === 0) return null;

  const rawJsonMeta: RawStructuredJsonMeta = {
    roots,
    encoding: 'utf-8',
    hadBom: false,
    isNdjson,
    prettyPrint,
    chArrays,
    isStandaloneStream: isStandaloneStream || undefined,
  };

  return { satellites, channels, rawJsonMeta };
}

function parseJsonOrCsvOrM3u(
  text: string,
  ext: string,
  providerName: string
): { satellites: Satellite[]; channels: Channel[]; rawJsonMeta?: RawStructuredJsonMeta } | null {
  const trimmed = text.trim();
  const satellites: Satellite[] = [];
  const satByName = new Map<string, Satellite>();
  const channels: Channel[] = [];

  // JSON
  if (ext === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const isTopArr = Array.isArray(parsed);
      const listKey = isTopArr ? '' : Array.isArray(parsed?.channels) ? 'channels' : Array.isArray(parsed?.items) ? 'items' : '';
      const list = isTopArr ? parsed : listKey ? parsed[listKey] : [];
      if (Array.isArray(list) && list.length > 0) {
        const jsonSatById = new Map<string, Satellite>();
        if (!isTopArr && Array.isArray(parsed?.satellites)) {
          for (let si = 0; si < parsed.satellites.length; si++) {
            const s = parsed.satellites[si];
            if (s?.name) {
              const created = getOrCreateSatellite(satellites, satByName, cleanDecodedText(String(s.name)) || String(s.name), String(s.position || ''));
              if (s.id !== undefined) jsonSatById.set(String(s.id), created);
              if (s.idx !== undefined) jsonSatById.set(String(s.idx), created);
              jsonSatById.set(String(si), created);
            }
          }
        }
        const firstObj = list.find((it) => it && typeof it === 'object') as Record<string, unknown> | undefined;
        const arrMeta: RawJsonChannelArrayMeta = {
          rootIdx: 0,
          path: [],
          key: listKey,
          nameKey: (firstObj && findFirstPresentKey(firstObj, CH_NAME_KEYS)) || 'name',
          orderKey: firstObj ? findFirstPresentKey(firstObj, CH_ORDER_KEYS) : undefined,
          favKey: firstObj ? findFirstPresentKey(firstObj, CH_FAV_KEYS) : undefined,
          lockKey: firstObj ? findFirstPresentKey(firstObj, CH_LOCK_KEYS) : undefined,
          scramKey: firstObj ? findFirstPresentKey(firstObj, CH_SCRAM_KEYS) : undefined,
          satKey: firstObj ? findFirstPresentKey(firstObj, CH_SAT_NAME_KEYS) : undefined,
          freqKey: firstObj ? findFirstPresentKey(firstObj, CH_FREQ_KEYS) : undefined,
          srKey: firstObj ? findFirstPresentKey(firstObj, CH_SR_KEYS) : undefined,
          polKey: firstObj ? findFirstPresentKey(firstObj, CH_POL_KEYS) : undefined,
        };
        let order = 1;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (!item || typeof item !== 'object') continue;
          const name = cleanDecodedText(String(pickFirstProp(item as Record<string, unknown>, CH_NAME_KEYS) || ''));
          if (!name || isLikelySatelliteOnlyName(name)) continue;
          const refSatId = item?.satelliteId ?? item?.satId ?? item?.sat_id ?? item?.satellite_id;
          const sat =
            (refSatId !== undefined && jsonSatById.get(String(refSatId))) ||
            getOrCreateSatellite(satellites, satByName, cleanDecodedText(String(item?.satelliteName || item?.satellite || 'Nilesat 7°W')) || 'Nilesat 7°W');
          channels.push({
            id: makeId('ch'),
            order: order++,
            name,
            originalName: name,
            satelliteId: sat.id,
            satelliteName: sat.name,
            frequency: Number(item?.frequency || item?.freq || 11000) || 11000,
            symbolRate: Number(item?.symbolRate || item?.sr || 27500) || 27500,
            polar: normalizePolar(String(item?.polar || item?.pol || 'H')),
            type: item?.type === 'radio' ? 'radio' : detectType(name, 'tv'),
            quality: item?.quality || detectQuality(name),
            category: item?.category || guessCategory(name),
            provider: providerName,
            favorite: Boolean(item?.favorite ?? item?.fav),
            locked: Boolean(item?.locked ?? item?.lock),
            scrambled: Boolean(item?.scrambled ?? item?.scramble),
            sid: item?.sid ? String(item.sid) : undefined,
            sourceOrder: parseOptionalOrderNumber(pickFirstProp(item as Record<string, unknown>, CH_ORDER_KEYS)),
            rawRecordRef: `0:${i}`,
          });
        }
        if (channels.length > 0) {
          return {
            satellites,
            channels,
            rawJsonMeta: {
              roots: [parsed],
              encoding: 'utf-8',
              hadBom: false,
              isNdjson: false,
              prettyPrint: /\n\s{2,}"/.test(trimmed),
              chArrays: [arrMeta],
            },
          };
        }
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
      const satIdx = header.findIndex((h) => /sat|قمر|group|bouquet|باقة/.test(h));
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

function isArabicOrBasicHighByte(hi: number): boolean {
  // Basic Latin/Latin-1 (0x00), Arabic block (0x06), Arabic Presentation Forms A/B (0xFB-0xFE)
  return hi === 0x00 || hi === 0x06 || (hi >= 0xfb && hi <= 0xfe);
}

function isArabicHighByte(hi: number): boolean {
  return hi === 0x06 || (hi >= 0xfb && hi <= 0xfe);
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
  // Handle leading DVB character-table selector byte (EN 300 468)
  let start = offset;
  let effectiveEnc: Exclude<EncodingOption, 'auto'> = encoding;
  if (start < end) {
    const lead = bytes[start];
    if (lead === 0x10 && start + 2 < end && bytes[start + 1] === 0x00) {
      if (bytes[start + 2] === 0x06) effectiveEnc = 'iso-8859-6';
      start += 3;
    } else if (lead === 0x06) {
      // ISO-8859-6 Arabic DVB selector — NEVER substitute windows-1256 (bytes 0xE0-0xEA map completely differently!)
      effectiveEnc = 'iso-8859-6';
      start += 1;
    } else if (lead === 0x15) {
      effectiveEnc = 'utf-8';
      start += 1;
    } else if (lead === 0x11) {
      // UTF-16BE DVB selector
      start += 1;
      let realEnd = start;
      for (let i = start; i + 1 < end; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) break;
        realEnd = i + 2;
      }
      return cleanDecodedText(decodeBytes(bytes.subarray(start, realEnd), 'utf-16be'));
    } else if (lead > 0 && lead < 0x20 && lead !== 0x09) {
      start += 1;
    }
  }
  let realEnd = start;
  for (let i = start; i < end; i++) {
    if (bytes[i] === 0 || bytes[i] === 0xff) break;
    realEnd = i + 1;
  }
  const slice = bytes.subarray(start, realEnd);
  // Per-slot auto-detection when a windows-1256 scan hits real ISO-8859-6 Arabic bytes
  // (0xE0 tatweel fill, mid-word 0xE0 between Arabic bytes, or 0xC7 0xE4 "ال" + 0xE2/E7/E8/E9/EA)
  if (effectiveEnc === 'windows-1256' && slice.length >= 3) {
    let e0Count = 0;
    let arRangeCount = 0;
    let isoMarkers = 0;
    let hasIsoAl = false;
    let hasWinAl = false;
    let hasMidWordIsoTatweel = false;
    for (let i = 0; i < slice.length; i++) {
      const b = slice[i];
      if (b >= 0xc1 && b <= 0xea) arRangeCount++;
      if (b === 0xe0) {
        e0Count++;
        const prevB = i > 0 ? slice[i - 1] : 0;
        const nextB = i + 1 < slice.length ? slice[i + 1] : 0;
        const isArPrev = (prevB >= 0xc1 && prevB <= 0xea) || prevB === 0xe0;
        const isArNext = (nextB >= 0xc1 && nextB <= 0xea) || nextB === 0xe0;
        if (isArPrev && isArNext) hasMidWordIsoTatweel = true;
      }
      if (b === 0xe2 || b === 0xe7 || b === 0xe8 || b === 0xe9 || b === 0xea) isoMarkers++;
      if (i + 1 < slice.length && b === 0xc7 && slice[i + 1] === 0xe4) hasIsoAl = true;
      if (i + 1 < slice.length && b === 0xc7 && slice[i + 1] === 0xe1) hasWinAl = true;
    }
    if (
      hasMidWordIsoTatweel ||
      e0Count >= 2 ||
      (e0Count >= 1 && arRangeCount >= 2) ||
      (hasIsoAl && !hasWinAl) ||
      (e0Count >= 1 && isoMarkers >= 1)
    ) {
      effectiveEnc = 'iso-8859-6';
    }
  }
  // Receivers frequently pad fixed-width Arabic slots with leading/trailing tatweel (0xE0 in ISO-8859-6, 0xDC in Windows-1256) or spaces
  if (effectiveEnc === 'iso-8859-6' || effectiveEnc === 'windows-1256') {
    const tatweelByte = effectiveEnc === 'iso-8859-6' ? 0xe0 : 0xdc;
    let trimmedStart = 0;
    let trimmedEnd = slice.length;
    while (
      trimmedStart < trimmedEnd &&
      (slice[trimmedStart] === tatweelByte || slice[trimmedStart] === 0x20 || slice[trimmedStart] === 0xe0 || slice[trimmedStart] === 0xdc)
    ) {
      if (slice[trimmedStart] === 0xe0 && effectiveEnc === 'windows-1256') break;
      trimmedStart++;
    }
    while (
      trimmedEnd > trimmedStart &&
      (slice[trimmedEnd - 1] === tatweelByte || slice[trimmedEnd - 1] === 0x20 || (effectiveEnc === 'iso-8859-6' && slice[trimmedEnd - 1] === 0xe0))
    ) {
      trimmedEnd--;
    }
    return cleanDecodedText(decodeBytes(slice.subarray(trimmedStart, trimmedEnd), effectiveEnc));
  }
  return cleanDecodedText(decodeBytes(slice, effectiveEnc));
}

function isValidSatFreqMhz(val: number): boolean {
  return (val >= 10700 && val <= 12750) || (val >= 3400 && val <= 4200);
}

function tryExtractNearbyTransponder(bytes: Uint8Array, offset: number, stride: number): {
  frequency: number;
  symbolRate: number;
  polar: Polarization;
} {
  const windowStart = Math.max(0, offset - Math.min(stride, 32));
  const windowEnd = Math.min(bytes.length - 4, offset + stride + 28);
  let frequency = 0;
  let symbolRate = 0;
  let polar: Polarization = 'H';

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Pass 1: 16-bit LE Ku-band (10700-12750) / C-band (3400-4200) and SR
  for (let p = windowStart; p < windowEnd - 2; p += 2) {
    const u16le = dv.getUint16(p, true);
    if (!frequency && isValidSatFreqMhz(u16le)) {
      frequency = u16le;
      const nextByte = bytes[p + 2];
      if (nextByte === 1 || nextByte === 0x01 || nextByte === 0x56) polar = 'V';
      else if (nextByte === 0 || nextByte === 0x48) polar = 'H';
    } else if (
      !symbolRate &&
      (u16le === 27500 ||
        u16le === 30000 ||
        u16le === 22000 ||
        u16le === 29900 ||
        u16le === 29700 ||
        (u16le >= 1000 && u16le <= 45000 && u16le !== frequency))
    ) {
      symbolRate = u16le;
    }
  }

  // Pass 2: 32-bit LE kHz values (e.g. 11863000 -> 11863)
  if (!frequency) {
    for (let p = windowStart; p < windowEnd - 4; p += 2) {
      const u32le = dv.getUint32(p, true);
      if (u32le >= 10700000 && u32le <= 12750000) {
        frequency = Math.round(u32le / 1000);
        break;
      }
      if (u32le >= 3400000 && u32le <= 4200000) {
        frequency = Math.round(u32le / 1000);
        break;
      }
    }
  }

  // Pass 3: 16-bit BE fallback
  if (!frequency) {
    for (let p = windowStart; p < windowEnd - 4; p += 2) {
      const u16be = dv.getUint16(p, false);
      if (isValidSatFreqMhz(u16be)) {
        frequency = u16be;
        break;
      }
    }
  }

  return {
    frequency,
    symbolRate: frequency && !symbolRate ? 27500 : symbolRate,
    polar,
  };
}

/**
 * Dedicated binary satellite-table scanner.
 * Scans independent of the channel table stride so files with 35+ satellites
 * (stored in a separate fixed-stride satellite header table) never get collapsed to 5!
 */
const satScanCache = new WeakMap<
  Uint8Array,
  Map<string, Array<{ name: string; position: string; byteOffset: number }>>
>();
const encodingPreviewCache = new WeakMap<Uint8Array, EncodingPreviewItem[]>();

function scanBinarySatellites(
  bytes: Uint8Array,
  primaryEncoding: Exclude<EncodingOption, 'auto'>,
  maxBytes = 6 * 1024 * 1024
): Array<{ name: string; position: string; byteOffset: number }> {
  const cacheKey = `${primaryEncoding}:${maxBytes}`;
  let perBuf = satScanCache.get(bytes);
  if (perBuf?.has(cacheKey)) return perBuf.get(cacheKey)!;

  const scanLimit = Math.min(bytes.length, maxBytes);
  const encodingsToScan: Array<Exclude<EncodingOption, 'auto'>> = [
    primaryEncoding,
    ...(primaryEncoding === 'iso-8859-6' ? [] : (['iso-8859-6'] as const)),
    ...(primaryEncoding === 'windows-1256' ? [] : (['windows-1256'] as const)),
    ...(primaryEncoding === 'utf-16le' ? [] : (['utf-16le'] as const)),
  ];

  const found: Array<{ name: string; position: string; byteOffset: number }> = [];
  const seenKeys = new Set<string>();

  for (const enc of encodingsToScan) {
    const isUtf16 = enc === 'utf-16le' || enc === 'utf-16be';
    const step = isUtf16 ? 2 : 1;
    const maxLen = isUtf16 ? 56 : 32;

    for (let i = 0; i < scanLimit - 6; i += step) {
      if (isUtf16) {
        const isBe = enc === 'utf-16be';
        const hi = isBe ? bytes[i] : bytes[i + 1];
        const lo = isBe ? bytes[i + 1] : bytes[i];
        if ((lo === 0 && hi === 0) || !isArabicOrBasicHighByte(hi)) continue;
        if (i >= 2) {
          const pHi = isBe ? bytes[i - 2] : bytes[i - 1];
          const pLo = isBe ? bytes[i - 1] : bytes[i - 2];
          // Never skip an Arabic satellite name preceded by a 0x00xx numeric metadata field
          if (isArabicHighByte(hi)) {
            if (isArabicHighByte(pHi)) continue;
          } else if (isArabicOrBasicHighByte(pHi) && (pHi !== 0x00 || pLo >= 0x20)) {
            continue;
          }
        }
      } else {
        const b0 = bytes[i];
        if (b0 === 0 || b0 === 0xff || b0 < 0x20) continue;
        if (i > 0 && bytes[i - 1] !== 0 && bytes[i - 1] !== 0xff && bytes[i - 1] >= 0x20 && bytes[i - 1] !== 0x20) continue;
      }

      const raw = readNullTerminatedSlot(bytes, i, maxLen, enc);
      if (raw.length < 3 || raw.length > 34) continue;
      if (!isLikelySatelliteOnlyName(raw)) continue;

      const meta = detectSatelliteMeta(raw);
      const pos = meta?.position || detectOrbitalPosition(raw);
      const hasArabic = /[\u0621-\u064A]{2,}/.test(raw);
      // Skip bare generic coordinates unless accompanied by a real satellite name prefix
      if (!hasArabic && /^\d{1,3}(?:\.\d)?\s*°?\s*[EWew]$/.test(raw.trim())) continue;

      const displayName = hasArabic ? raw.trim() : meta?.name || raw.trim();
      const dedupeKey = (pos ? `${pos}|${displayName.replace(/\s+/g, '')}` : displayName.replace(/\s+/g, '')).toLowerCase();
      if (seenKeys.has(dedupeKey)) continue;
      // Avoid duplicating same orbital position from secondary encoding pass
      if (pos && found.some((f) => f.position === pos && enc !== primaryEncoding)) continue;

      seenKeys.add(dedupeKey);
      found.push({ name: displayName, position: pos, byteOffset: i });
      if (found.length >= 120) break;
    }

    // If the primary encoding already uncovered a full satellite table (>= 10), keep it clean
    if (enc === primaryEncoding && found.length >= 10) {
      break;
    }
    if (found.length >= 120) break;
  }

  found.sort((a, b) => a.byteOffset - b.byteOffset);

  // Prefer the dominant contiguous fixed-stride satellite header table when >= 4 satellites share an exact stride
  // so table indices 0..N-1 match receiver satIndex values cleanly without noise entries breaking alignment!
  if (found.length >= 6) {
    const satStrideCounts = new Map<number, number>();
    for (let i = 0; i < found.length; i++) {
      for (let j = i + 1; j < Math.min(found.length, i + 6); j++) {
        const d = found[j].byteOffset - found[i].byteOffset;
        if (d >= 12 && d <= 256) {
          satStrideCounts.set(d, (satStrideCounts.get(d) || 0) + 1);
        }
      }
    }
    let bestSatGroup: Array<{ name: string; position: string; byteOffset: number }> = [];
    for (const [d, cnt] of satStrideCounts.entries()) {
      if (cnt < 3) continue;
      const byPhase = new Map<number, Array<{ name: string; position: string; byteOffset: number }>>();
      for (const s of found) {
        const ph = s.byteOffset % d;
        const arr = byPhase.get(ph) ?? [];
        arr.push(s);
        byPhase.set(ph, arr);
      }
      for (const arr of byPhase.values()) {
        if (arr.length > bestSatGroup.length) bestSatGroup = arr;
      }
    }
    if (bestSatGroup.length >= 4 && bestSatGroup.length >= found.length * 0.45) {
      const sorted = bestSatGroup.sort((a, b) => a.byteOffset - b.byteOffset);
      if (!perBuf) {
        perBuf = new Map();
        satScanCache.set(bytes, perBuf);
      }
      perBuf.set(cacheKey, sorted);
      return sorted;
    }
  }

  if (!perBuf) {
    perBuf = new Map();
    satScanCache.set(bytes, perBuf);
  }
  perBuf.set(cacheKey, found);
  return found;
}

function scanAlignedBinaryTables(
  bytes: Uint8Array,
  encoding: Exclude<EncodingOption, 'auto'>,
  providerName: string,
  opts?: { maxScanBytes?: number; minRun?: number }
): {
  satellites: Satellite[];
  channels: Channel[];
  stride: number;
  maxNameLen: number;
  arabicRatio: number;
  arabicCount: number;
  avgScore: number;
} | null {
  const isUtf16 = encoding === 'utf-16le' || encoding === 'utf-16be';
  const isUtf16Be = encoding === 'utf-16be';
  const step = isUtf16 ? 2 : 1;
  // Support long stretched Arabic & English names without truncating (Sunplus/GX/Daki/ALi/Enigma2)
  const maxNameLen = isUtf16 ? 128 : 96;
  const minRun = opts?.minRun ?? 5;

  // Step 1: Collect high-confidence string runs across the file (covers full multi-satellite .sdx / .bin dumps up to 12MB)
  const scanLimit = Math.min(bytes.length, opts?.maxScanBytes ?? 12 * 1024 * 1024);
  const candidates: BinaryCandidate[] = [];

  for (let i = 0; i < scanLimit - 4; i += step) {
    if (isUtf16) {
      const hi = isUtf16Be ? bytes[i] : bytes[i + 1];
      const lo = isUtf16Be ? bytes[i + 1] : bytes[i];
      if (lo === 0 && hi === 0) continue;
      if (!isArabicOrBasicHighByte(hi)) continue;
      if (hi === 0x00 && lo <= 0x20) continue;
      if (i >= 2) {
        const pHi = isUtf16Be ? bytes[i - 2] : bytes[i - 1];
        const pLo = isUtf16Be ? bytes[i - 1] : bytes[i - 2];
        // Critical fix: NEVER skip an Arabic UTF-16 channel name just because the previous uint16 metadata field had pHi===0x00!
        if (isArabicHighByte(hi)) {
          if (isArabicHighByte(pHi)) continue;
        } else if (isArabicOrBasicHighByte(pHi) && (pHi !== 0x00 || pLo > 0x20)) {
          continue;
        }
      }
    } else {
      const b0 = bytes[i];
      const isTatweelPad =
        (encoding === 'iso-8859-6' && b0 === 0xe0) ||
        (encoding === 'windows-1256' && (b0 === 0xdc || b0 === 0xe0));
      if (b0 === 0 || b0 === 0xff || b0 === 0x20 || isTatweelPad) continue;
      // Fast pre-filter: skip non-text bytes immediately (massive speedup on binary dumps)
      const isDvbLead = b0 === 0x05 || b0 === 0x06 || b0 === 0x10 || b0 === 0x11 || b0 === 0x15;
      const isValidLead = isDvbLead || (b0 >= 0x21 && b0 <= 0x7e) || (b0 >= 0xc0 && b0 <= 0xfe);
      if (!isValidLead) continue;
      if (i > 0) {
        const prev = bytes[i - 1];
        // Allow leading space (0x20) or Arabic tatweel filler (0xE0 in ISO-8859-6 / 0xDC in Windows-1256)
        const isPrevTatweel =
          (encoding === 'iso-8859-6' && prev === 0xe0) ||
          (encoding === 'windows-1256' && (prev === 0xdc || prev === 0xe0));
        const isAllowedPad = prev === 0 || prev === 0xff || prev < 0x20 || prev === 0x20 || isPrevTatweel;
        if (!isAllowedPad) continue;
      }
    }

    const name = readNullTerminatedSlot(bytes, i, maxNameLen, encoding);
    if (name.length < 2) continue;

    const sc = scoreChannelName(name);
    if (sc >= 14) {
      const isArabic = /[\u0621-\u064A]{2,}/.test(name);
      candidates.push({ offset: i, name, score: sc, length: name.length, isArabic });
    }
  }

  if (candidates.length < minRun) return null;

  // Step 2: Detect dominant repeating record stride (TRACKING ARABIC STRIDES SEPARATELY so English never crowds out Arabic!)
  const channelCandidates = candidates.filter((c) => !isLikelySatelliteOnlyName(c.name));
  const stridePool = channelCandidates.length >= minRun ? channelCandidates : candidates;
  const arabicPool = stridePool.filter((c) => c.isArabic);

  const countStrides = (pool: BinaryCandidate[]): Map<number, number> => {
    const map = new Map<number, number>();
    for (let i = 0; i < pool.length; i++) {
      const o1 = pool[i].offset;
      for (let j = i + 1; j < Math.min(pool.length, i + 12); j++) {
        const d = pool[j].offset - o1;
        if (d >= 16 && d <= 512) {
          map.set(d, (map.get(d) || 0) + 1);
        }
      }
    }
    return map;
  };

  const strideCounts = countStrides(stridePool);
  const arabicStrideCounts = arabicPool.length >= minRun ? countStrides(arabicPool) : new Map<number, number>();

  const mergedStrideSet = new Set<number>();
  for (const [d] of Array.from(arabicStrideCounts.entries())
    .filter(([, cnt]) => cnt >= minRun)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)) {
    mergedStrideSet.add(d);
  }
  for (const [d] of Array.from(strideCounts.entries())
    .filter(([, cnt]) => cnt >= minRun)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)) {
    mergedStrideSet.add(d);
  }
  const topStrides: Array<[number, number]> = Array.from(mergedStrideSet).map((d) => [d, strideCounts.get(d) || 0]);

  let bestStride = 0;
  let selected: BinaryCandidate[] = [];
  let bestPhaseScore = -1;

  for (const [d] of topStrides) {
    const phaseGroups = new Map<number, BinaryCandidate[]>();
    for (const c of stridePool) {
      const phase = c.offset % d;
      const g = phaseGroups.get(phase) ?? [];
      g.push(c);
      phaseGroups.set(phase, g);
    }
    for (const g of phaseGroups.values()) {
      if (g.length < minRun) continue;
      const arCount = g.filter((x) => x.isArabic).length;
      const arRatio = arCount / g.length;
      const sumScore =
        g.reduce((a, b) => a + b.score, 0) +
        arCount * 120 +
        (arRatio >= 0.2 ? arRatio * 5000 : 0);
      if (sumScore > bestPhaseScore) {
        bestPhaseScore = sumScore;
        bestStride = d;
        selected = g;
      }
    }
  }

  // Fallback: pick only ultra-high-confidence candidates in order (never random debris)
  if (selected.length < minRun) {
    selected = candidates.filter((c) => c.score >= 30 || (c.isArabic && c.score >= 22));
    bestStride = 0;
  }

  if (selected.length < 3) return null;

  // Second pass: if a true fixed stride was found, recover any shorter aligned names (e.g. ON, CN, RT, DW, 2-letter Arabic)
  // that sat on the exact same phase so NO real channel is skipped and original order stays intact!
  if (bestStride >= 16 && selected.length >= minRun) {
    const phase = selected[0].offset % bestStride;
    const minOff = selected[0].offset;
    const maxOff = selected[selected.length - 1].offset;
    const existingOffsets = new Set(selected.map((c) => c.offset));
    // Walk 3 slots before first and 3 slots after last, plus fill any gaps inside the exact aligned table
    const scanStart = Math.max(0, minOff - bestStride * 3);
    const scanEnd = Math.min(bytes.length - 4, maxOff + bestStride * 3);
    for (let off = scanStart; off <= scanEnd; off += bestStride) {
      const alignedOff = off - (off % bestStride) + phase;
      const pos = alignedOff < scanStart ? alignedOff + bestStride : alignedOff;
      if (pos < 0 || pos >= bytes.length - 2 || existingOffsets.has(pos)) continue;
      const alignedMaxLen = bestStride > 4 ? Math.min(maxNameLen, bestStride - 1) : maxNameLen;
      const rawName = readNullTerminatedSlot(bytes, pos, alignedMaxLen, encoding);
      if (rawName.length < 2) continue;
      const sc = scoreChannelName(rawName);
      const isArabic = /[\u0621-\u064A]{2,}/.test(rawName);
      const isShortTv = /^[A-Z0-9]{2,5}(?:\s*(?:HD|SD|TV|4K))?$/i.test(rawName.trim()) && /[A-Z]{2}/i.test(rawName);
      // Never bypass scoreChannelName for corrupted/mojibake strings (sc === -100)!
      if (sc >= 11 || (isShortTv && sc >= 0)) {
        selected.push({ offset: pos, name: rawName, score: sc, length: rawName.length, isArabic });
        existingOffsets.add(pos);
      }
    }
  }

  // Guarantee exact physical file order (strict ascending byte offset)
  selected.sort((a, b) => a.offset - b.offset);

  // Separate satellite headers from channels & run independent binary satellite scan
  const satellites: Satellite[] = [];
  const satByName = new Map<string, Satellite>();

  const inlineSatCandidates = candidates.filter((c) => isLikelySatelliteOnlyName(c.name));
  const extraBinarySats = scanBinarySatellites(bytes, encoding);

  // Check if inline satellite headers are physically interleaved with the selected channel table
  const firstChOff = selected[0].offset;
  const lastChOff = selected[selected.length - 1].offset;
  const interleavedSats = inlineSatCandidates.filter(
    (sc) => sc.offset >= firstChOff - (bestStride || 64) && sc.offset <= lastChOff
  );

  // Register satellites from dedicated binary table first (preserving physical table order 0..N-1!)
  for (const es of extraBinarySats) {
    const sat = getOrCreateSatellite(satellites, satByName, es.name, es.position);
    if (sat.byteOffset === undefined) sat.byteOffset = es.byteOffset;
  }
  // Register any additional inline satellite headers not already present
  for (const sc of inlineSatCandidates) {
    const sat = getOrCreateSatellite(satellites, satByName, sc.name);
    if (sat.byteOffset === undefined) sat.byteOffset = sc.offset;
  }

  // Sort satellites by their byte order in the file when available
  satellites.sort((a, b) => (a.byteOffset ?? 0) - (b.byteOffset ?? 0));

  // Detect true per-channel satIndex byte/uint16 field inside fixed-stride binary records
  let satIndexDetector: { rel: number; width: 1 | 2; oneBased: boolean; endian: 'le' | 'be' } | null = null;
  if (bestStride >= 16 && satellites.length >= 2 && selected.length >= 6) {
    const satCount = satellites.length;
    // Measure average name length to skip name region
    const avgNameBytes = Math.max(
      8,
      Math.round(selected.slice(0, 20).reduce((acc, c) => acc + c.length, 0) / Math.min(20, selected.length))
    );
    const nameSkipEnd = isUtf16 ? avgNameBytes * 2 : avgNameBytes;

    // Include candidate offsets before the name (Sunplus/ALi/GX store satIdx in header before name) AND after
    const testRels: number[] = [];
    const backSpan = Math.min(bestStride - 2, 64);
    for (let r = -backSpan; r < 0; r++) testRels.push(r);
    for (let r = nameSkipEnd; r < bestStride; r++) testRels.push(r);

    // Sample EVENLY across the ENTIRE file so all 35+ satellites are represented (never just first 400!)
    const maxSamples = 700;
    const sample: BinaryCandidate[] = [];
    if (selected.length <= maxSamples) {
      sample.push(...selected);
    } else {
      const stepIdx = (selected.length - 1) / (maxSamples - 1);
      for (let s = 0; s < maxSamples; s++) {
        sample.push(selected[Math.round(s * stepIdx)]);
      }
    }

    let bestScore = -1;

    for (const width of [1, 2] as const) {
      for (const endian of width === 1 ? (['le'] as const) : (['le', 'be'] as const)) {
        for (const rel of testRels) {
          if (width === 2 && rel + 1 >= bestStride) continue;
          const vals: number[] = [];
          let validZero = 0;
          let validOne = 0;

          for (const ch of sample) {
            const idx = ch.offset + rel;
            if (idx < 0 || idx + width > bytes.length) continue;
            const v =
              width === 1
                ? bytes[idx]
                : endian === 'le'
                ? bytes[idx] | (bytes[idx + 1] << 8)
                : (bytes[idx] << 8) | bytes[idx + 1];
            vals.push(v);
            if (v >= 0 && v < satCount) validZero++;
            if (v >= 1 && v <= satCount) validOne++;
          }

          if (vals.length < 6) continue;
          const ratioZero = validZero / vals.length;
          const ratioOne = validOne / vals.length;
          const bestRatio = Math.max(ratioZero, ratioOne);
          if (bestRatio < 0.80) continue;

          const oneBased = ratioOne > ratioZero;
          const inRangeVals = vals.filter((v) => (oneBased ? v >= 1 && v <= satCount : v >= 0 && v < satCount));
          const distinctSet = new Set(inRangeVals);
          if (distinctSet.size < 2 || distinctSet.size > satCount) continue;

          // Measure locality/run continuity (channels on the same satellite sit adjacent, or interleaved user order)
          let sameAdj = 0;
          let nonDec = 0;
          for (let i = 1; i < vals.length; i++) {
            if (vals[i] === vals[i - 1]) sameAdj++;
            if (vals[i] >= vals[i - 1]) nonDec++;
          }
          const continuity = sameAdj / (vals.length - 1);
          const monotonicity = nonDec / (vals.length - 1);

          // Accept slightly lower validity (80%+) ONLY when continuity proves it is a genuine contiguous satIndex field
          if (bestRatio < 0.88 && continuity < 0.35) continue;
          // Allow interleaved user-ordered multi-satellite files when validity is high (>=93%)
          const isPerfectMultiSat = bestRatio >= 0.93 && distinctSet.size <= satCount;
          if (continuity < 0.12 && monotonicity < 0.72 && !isPerfectMultiSat) continue;
          // Pure strictly incrementing channel number (0,1,2,3...) has continuity === 0 and maxVal === vals.length-1
          if (continuity < 0.04 && distinctSet.size >= vals.length * 0.7) continue;

          const score =
            distinctSet.size * 22 +
            continuity * 115 +
            monotonicity * 40 +
            bestRatio * 70 +
            (width === 1 ? 8 : 10) +
            (rel >= 0 ? 10 : 6);

          if (score > bestScore) {
            bestScore = score;
            satIndexDetector = { rel, width, oneBased, endian };
          }
        }
      }
    }
  }

  let currentSat = satellites[0] || getOrCreateSatellite(satellites, satByName, 'Nilesat 7°W', '7.0°W');
  const channels: Channel[] = [];
  const seenOffsets = new Set<number>();
  let order = 1;

  // Build merged walk stream if inline satellites are genuinely interleaved with channels
  const walkItems: Array<{ kind: 'sat' | 'ch'; offset: number; candidate: BinaryCandidate }> = [];
  for (const c of selected) {
    walkItems.push({ kind: isLikelySatelliteOnlyName(c.name) ? 'sat' : 'ch', offset: c.offset, candidate: c });
  }
  if (!satIndexDetector && interleavedSats.length >= 2) {
    for (const sc of interleavedSats) {
      if (!selected.some((c) => c.offset === sc.offset)) {
        walkItems.push({ kind: 'sat', offset: sc.offset, candidate: sc });
      }
    }
    walkItems.sort((a, b) => a.offset - b.offset);
  }

  for (const item of walkItems) {
    const c = item.candidate;
    if (seenOffsets.has(c.offset)) continue;
    seenOffsets.add(c.offset);

    if (item.kind === 'sat') {
      currentSat = getOrCreateSatellite(satellites, satByName, c.name);
      if (currentSat.byteOffset === undefined) currentSat.byteOffset = c.offset;
      continue;
    }

    let targetSat = currentSat;
    if (satIndexDetector) {
      const idxPos = c.offset + satIndexDetector.rel;
      if (idxPos >= 0 && idxPos + satIndexDetector.width <= bytes.length) {
        const rawIdx =
          satIndexDetector.width === 1
            ? bytes[idxPos]
            : satIndexDetector.endian === 'le'
            ? bytes[idxPos] | (bytes[idxPos + 1] << 8)
            : (bytes[idxPos] << 8) | bytes[idxPos + 1];
        const satIdx = satIndexDetector.oneBased ? rawIdx - 1 : rawIdx;
        if (satIdx >= 0 && satIdx < satellites.length) {
          targetSat = satellites[satIdx];
        }
      }
    }

    const tp = bestStride > 0 ? tryExtractNearbyTransponder(bytes, c.offset, bestStride) : { frequency: 0, symbolRate: 0, polar: 'H' as Polarization };

    channels.push({
      id: makeId('ch'),
      order: order++,
      name: c.name,
      originalName: c.name,
      satelliteId: targetSat.id,
      satelliteName: targetSat.name,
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
    arabicCount: arCount,
    avgScore,
  };
}

/**
 * Inspects how a raw byte buffer decodes under every supported encoding,
 * returning sample channel names and readability score so the user can choose visually.
 */
export function inspectEncodings(bytes: Uint8Array, providerName = 'Esmail Galhoum'): EncodingPreviewItem[] {
  const cached = encodingPreviewCache.get(bytes);
  if (cached) return cached;

  // Unwrap header-wrapped GX zlib/gzip streams so Encoding Preview inspects the real payload
  const unwrapped = unwrapEmbeddedStreams(bytes);
  const effectiveBytes = unwrapped.bytes;

  const encodings: Array<{ id: Exclude<EncodingOption, 'auto'>; label: string }> = [
    { id: 'iso-8859-6', label: 'ISO-8859-6 (عربي قياسي للريسيفر)' },
    { id: 'windows-1256', label: 'Windows-1256 (عربي ويندوز)' },
    { id: 'utf-8', label: 'UTF-8 (عالمي)' },
    { id: 'utf-16le', label: 'UTF-16 LE' },
    { id: 'utf-16be', label: 'UTF-16 BE' },
  ];

  // Never emit fake garbage previews on raw SQLite database files
  if (isSqliteBytes(effectiveBytes)) {
    const empty = encodings.map((enc) => ({
      encoding: enc.id,
      label: enc.label,
      sampleNames: [],
      arabicCount: 0,
      totalFound: 0,
      readabilityScore: 0,
    }));
    encodingPreviewCache.set(bytes, empty);
    return empty;
  }

  // Fast representative scan window (1.5MB) so encoding preview renders instantaneously even on large dumps
  const fastBytes = effectiveBytes.length > 1536 * 1024 ? effectiveBytes.subarray(0, 1536 * 1024) : effectiveBytes;
  const embedded = findEmbeddedTextOffset(fastBytes);
  const items: EncodingPreviewItem[] = [];

  for (const enc of encodings) {
    // Prefer embedded structured text (SDX Mode 2 JSON / XML / SatcoDX) when present
    if (embedded) {
      const slice = fastBytes.subarray(embedded.offset, Math.min(fastBytes.length, embedded.offset + 256 * 1024));
      const text = decodeBytes(slice, enc.id);
      let structRes: { satellites: Satellite[]; channels: Channel[] } | null = null;
      if (embedded.kind === 'json') structRes = parseSdxJsonOrStream(text, providerName);
      else if (embedded.kind === 'satcodx') structRes = parseSatcoDx(text, providerName);
      else if (embedded.kind === 'xml') structRes = parseXmlFile(text, providerName);
      if (structRes && structRes.channels.length > 0) {
        let validUtf8Bonus = 0;
        if (enc.id === 'utf-8') {
          try {
            new TextDecoder('utf-8', { fatal: true }).decode(slice);
            validUtf8Bonus = 30;
          } catch {
            validUtf8Bonus = -20;
          }
        }
        let sampleScoreSum = 0;
        let alBonus = 0;
        let mojibakePenalty = 0;
        const sampleSlice = structRes.channels.slice(0, 20);
        for (const ch of sampleSlice) {
          const sc = scoreChannelName(ch.name);
          if (sc > 0) sampleScoreSum += sc;
          else mojibakePenalty += 12;
          if (/(?:^|\s)ال[\u0621-\u064A]{2,}/.test(ch.name)) alBonus += 12;
          if (/[\u00A1-\u00AF\u00B1-\u00B6\u00B8-\u00FF]/.test(ch.name)) mojibakePenalty += 15;
        }
        const arabicCount = structRes.channels.filter((c) => /[\u0621-\u064A]{2,}/.test(c.name)).length;
        const avgStructScore = sampleScoreSum / Math.max(1, sampleSlice.length);
        const readabilityScore = Math.max(
          0,
          Math.min(100, Math.round(avgStructScore + validUtf8Bonus + Math.min(alBonus, 24) - mojibakePenalty + Math.min(structRes.channels.length, 20)))
        );
        items.push({
          encoding: enc.id,
          label: enc.label,
          sampleNames: structRes.channels.slice(0, 6).map((c) => c.name),
          arabicCount,
          totalFound: structRes.channels.length,
          readabilityScore,
        });
        continue;
      }
    }

    const res = scanAlignedBinaryTables(fastBytes, enc.id, providerName, {
      maxScanBytes: 1536 * 1024,
      minRun: 3,
    });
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
    } else if (!isProbablyBinary(fastBytes) || hasTextFormatMagic(fastBytes)) {
      // Try plain text decode sample only for genuinely non-binary / structured text files
      const text = decodeBytes(fastBytes.subarray(0, 12288), enc.id);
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
    } else {
      items.push({
        encoding: enc.id,
        label: enc.label,
        sampleNames: [],
        arabicCount: 0,
        totalFound: 0,
        readabilityScore: 0,
      });
    }
  }

  const sorted = items.sort((a, b) => b.readabilityScore - a.readabilityScore);
  encodingPreviewCache.set(bytes, sorted);
  return sorted;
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
  /** When true (default on upload), preserves exact original order, names, language & channel count without inserting extra channels. */
  preserveOriginalStrictly?: boolean;
}

async function tryParseSamsungScm(
  fileName: string,
  bytes: Uint8Array,
  options: ParseOptions
): Promise<ParsedDataset | null> {
  try {
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    const xmlEntry = names.find((n) => /\.xml$/i.test(n));
    if (xmlEntry) {
      const content = await zip.files[xmlEntry].async('uint8array');
      const parsed = parseReceiverBytes(xmlEntry, content, { ...options, profile: 'samsung_tv' }, fileName);
      if (parsed.channels.length > 0) {
        return {
          ...parsed,
          fileName,
          fileExtension: 'scm',
          detectedFormat: 'Samsung Smart TV (.scm / XML)',
          rawBytes: bytes,
        };
      }
    }
    const mapEntry = names.find((n) => /map-SateD|Clone\.bin|SatDataBase/i.test(n));
    if (mapEntry) {
      const content = await zip.files[mapEntry].async('uint8array');
      const parsed = parseReceiverBytes(mapEntry, content, { ...options, profile: 'samsung_tv', encoding: options.encoding === 'auto' ? 'utf-16le' : options.encoding }, fileName);
      if (parsed.channels.length > 0) {
        return {
          ...parsed,
          fileName,
          fileExtension: 'scm',
          detectedFormat: 'Samsung Smart TV (.scm)',
          rawBytes: bytes,
        };
      }
    }
  } catch {
    // not a zip .scm
  }
  return null;
}

export async function parseReceiverFile(
  file: File,
  options: ParseOptions
): Promise<ParsedDataset> {
  const initialBuf = new Uint8Array(await file.arrayBuffer());
  const ext = getFileExtension(file.name);
  if (ext === 'scm' || options.profile === 'samsung_tv') {
    const scm = await tryParseSamsungScm(file.name, initialBuf, options);
    if (scm) return scm;
  }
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
  const originalBytes = bytes;

  // 0. Unwrap GX / StarSat header-wrapped zlib or gzip SDX streams (SDX Mode 1)
  const unwrapped = unwrapEmbeddedStreams(bytes);
  const workBytes = unwrapped.bytes;
  if (unwrapped.notes.length > 0) {
    warnings.push(...unwrapped.notes);
  }

  // 0b. Detect SQLite 3 database files cleanly (never emit random binary garbage!)
  if (isSqliteBytes(workBytes)) {
    warnings.push(
      'هذا الملف هو قاعدة بيانات SQLite 3 وليس جدول SDX نصي أو ثنائي مباشر. يرجى تصدير قائمة القنوات بصيغة .xml أو .bin أو .sdx غير مشفّر من الريسيفر.'
    );
    return {
      fileName,
      fileExtension: ext,
      archiveSourceName,
      profileUsed: options.profile,
      detectedFormat: 'قاعدة بيانات SQLite 3',
      encodingUsed: options.encoding === 'auto' ? 'utf-8' : options.encoding,
      satellites: [],
      channels: [],
      warnings,
      rawBytes: originalBytes,
      encryptedOrUnreadable: true,
    };
  }

  const binary = isProbablyBinary(workBytes);
  const embedded = findEmbeddedTextOffset(workBytes);

  const chosenEncoding: Exclude<EncodingOption, 'auto'> =
    options.encoding === 'auto'
      ? autoPickEncoding(embedded && embedded.offset > 0 ? workBytes.subarray(embedded.offset) : workBytes)
      : options.encoding;

  let detectedFormat = 'ملف غير معروف';
  let result: { satellites: Satellite[]; channels: Channel[]; rawJsonMeta?: RawStructuredJsonMeta } | null = null;
  let originalText: string | undefined;
  let binaryRecordStride: number | undefined;
  let binaryNameMaxLen: number | undefined;
  let usedEncoding: EncodingOption = chosenEncoding;

  // 1. Try structured text formats first (XML, Enigma2 lamedb/.tv/.radio, SatcoDX, GX SDX / CHL Chmax JSON stream, M3U, CSV/TXT)
  // Also scan up to 64KB past optional binary wrapper headers for embedded SATCODX / XML / JSON streams!
  const hasUtf8Bom =
    workBytes.length >= 3 && workBytes[0] === 0xef && workBytes[1] === 0xbb && workBytes[2] === 0xbf;
  const hasUtf16Bom =
    workBytes.length >= 2 &&
    ((workBytes[0] === 0xff && workBytes[1] === 0xfe) || (workBytes[0] === 0xfe && workBytes[1] === 0xff));
  const textMagic = hasTextFormatMagic(workBytes);

  if (!binary || hasUtf16Bom || textMagic || embedded) {
    const tryStructuredText = (enc: Exclude<EncodingOption, 'auto'>) => {
      const targetSlice = embedded && embedded.offset > 0 ? workBytes.subarray(embedded.offset) : workBytes;
      const txt = decodeBytes(targetSlice, enc);
      let parsedRes: { satellites: Satellite[]; channels: Channel[]; rawJsonMeta?: RawStructuredJsonMeta } | null = null;
      let fmt = '';

      if (embedded?.kind === 'satcodx') {
        parsedRes = parseSatcoDx(txt, providerName);
        if (parsedRes) fmt = embedded.offset > 0 ? 'SatcoDX (داخل SDX)' : 'SatcoDX';
      } else if (embedded?.kind === 'json') {
        parsedRes = parseSdxJsonOrStream(txt, providerName);
        if (parsedRes) {
          fmt =
            ext === 'chl'
              ? 'CHL / Chmax JSON'
              : embedded.offset > 0
                ? 'GX/StarSat SDX (JSON Stream)'
                : ext === 'sdx'
                  ? 'SDX JSON'
                  : 'JSON';
        }
      } else if (embedded?.kind === 'xml') {
        parsedRes = parseXmlFile(txt, providerName);
        if (parsedRes) fmt = ext === 'chl' ? 'CHL / Chmax XML' : options.profile === 'gx' ? 'GX XML' : 'XML Database';
      }

      if (!parsedRes && (options.profile === 'enigma2' || /lamedb/i.test(fileName))) {
        parsedRes = parseEnigmaLamedb(txt, providerName);
        if (parsedRes) fmt = 'Enigma2 lamedb';
      }
      if (!parsedRes && (ext === 'tv' || ext === 'radio' || /#SERVICE\s+/i.test(txt))) {
        parsedRes = parseEnigmaBouquet(txt, ext, providerName);
        if (parsedRes) fmt = 'Enigma2 Bouquet';
      }
      if (!parsedRes) {
        parsedRes = parseXmlFile(txt, providerName);
        if (parsedRes) fmt = ext === 'chl' ? 'CHL / Chmax XML' : options.profile === 'gx' ? 'GX XML' : 'XML Database';
      }
      if (!parsedRes) {
        parsedRes = parseSatcoDx(txt, providerName);
        if (parsedRes) fmt = 'SatcoDX';
      }
      if (!parsedRes) {
        parsedRes = parseSdxJsonOrStream(txt, providerName);
        if (parsedRes) {
          fmt =
            ext === 'chl'
              ? 'CHL / Chmax JSON'
              : ext === 'sdx'
                ? 'GX/StarSat SDX (JSON Stream)'
                : 'JSON';
        }
      }
      // Only allow generic CSV/TSV/TXT parsing on genuinely non-binary text files!
      if (!parsedRes && !binary) {
        parsedRes = parseJsonOrCsvOrM3u(txt, ext, providerName);
        if (parsedRes) fmt = ext === 'chl' && parsedRes.rawJsonMeta ? 'CHL / Chmax JSON' : ext.toUpperCase() || 'قائمة نصية';
      }
      return parsedRes ? { res: parsedRes, fmt, txt } : null;
    };

    const primaryStruct = tryStructuredText(chosenEncoding);
    if (primaryStruct) {
      result = primaryStruct.res;
      detectedFormat = primaryStruct.fmt;
      originalText = primaryStruct.txt;
      usedEncoding = chosenEncoding;
      // If auto mode decoded zero Arabic characters from a text file, test Arabic single-byte & UTF-16 encodings!
      if (options.encoding === 'auto') {
        let bestArCount = primaryStruct.res.channels.filter((c) => /[\u0621-\u064A]{2,}/.test(c.name)).length;
        if (bestArCount === 0) {
          const retryEncs: Exclude<EncodingOption, 'auto'>[] = ['utf-8', 'windows-1256', 'iso-8859-6', 'utf-16le', 'utf-16be'];
          for (const retryEnc of retryEncs) {
            if (retryEnc === chosenEncoding) continue;
            try {
              const altStruct = tryStructuredText(retryEnc);
              if (!altStruct) continue;
              const arAlt = altStruct.res.channels.filter((c) => /[\u0621-\u064A]{2,}/.test(c.name)).length;
              if (arAlt > bestArCount) {
                bestArCount = arAlt;
                result = altStruct.res;
                detectedFormat = altStruct.fmt;
                originalText = altStruct.txt;
                usedEncoding = retryEnc;
              }
            } catch {
              // ignore incompatible encoding retry
            }
          }
        }
      }
    } else if (!binary) {
      originalText = decodeBytes(workBytes, chosenEncoding);
    }
  }

  // 2. Deep binary scan (strongly prefers genuine multi-channel Arabic/English tables over tiny garbage runs!)
  if (!result) {
    const entropy = shannonEntropy(workBytes);
    const isGarbageDebris = (trial: NonNullable<ReturnType<typeof scanAlignedBinaryTables>>) => {
      if (trial.channels.length >= 25) return false;
      const hasFreq = trial.channels.some((c) => c.frequency >= 3000);
      if (!hasFreq && trial.arabicCount < 3 && entropy > 7.0) return true;
      if (!hasFreq && trial.channels.length <= 12 && entropy > 7.3) return true;
      return false;
    };

    const scoreTrialRank = (trial: NonNullable<ReturnType<typeof scanAlignedBinaryTables>>, enc: Exclude<EncodingOption, 'auto'>) => {
      let alBonus = 0;
      let mojibakePenalty = 0;
      let falseAnPenalty = 0;
      for (const ch of trial.channels) {
        if (/(?:^|\s)ال[\u0621-\u064A]{2,}/.test(ch.name)) alBonus += 6;
        if (/(?:^|\s)ان[\u0621-\u064A]{2,}/.test(ch.name) && enc === 'windows-1256') falseAnPenalty += 3;
        if (/[\u00A1-\u00AF\u00B1-\u00B6\u00B8-\u00FF]/.test(ch.name)) mojibakePenalty += 40;
      }
      const countBonus = Math.min(trial.channels.length, 3000) * 0.6;
      const arBonus =
        trial.arabicCount >= 5
          ? 1200 + trial.arabicRatio * 800 + Math.min(trial.arabicCount, 500) * 3
          : trial.arabicRatio * 120;
      const satBonus = Math.min(trial.satellites.length, 60) * 8;
      const freqBonus = trial.channels.some((c) => c.frequency >= 3000) ? 180 : 0;
      return (
        trial.avgScore +
        countBonus +
        arBonus +
        Math.min(alBonus, 600) +
        satBonus +
        freqBonus -
        mojibakePenalty -
        Math.min(falseAnPenalty, 240)
      );
    };

    if (options.encoding === 'auto') {
      const trials: Exclude<EncodingOption, 'auto'>[] = ['iso-8859-6', 'windows-1256', 'utf-8', 'utf-16le', 'utf-16be'];
      let bestTrial: ReturnType<typeof scanAlignedBinaryTables> = null;
      let bestEnc: Exclude<EncodingOption, 'auto'> = 'windows-1256';
      let bestRank = -1;

      for (const enc of trials) {
        const trial = scanAlignedBinaryTables(workBytes, enc, providerName);
        if (!trial || isGarbageDebris(trial)) continue;
        const rank = scoreTrialRank(trial, enc);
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
        detectedFormat =
          ext === 'chl'
            ? unwrapped.decompressed
              ? 'CHL / Chmax (ثنائي مفكوك الضغط)'
              : 'CHL / Chmax (ثنائي)'
            : unwrapped.decompressed
              ? `جدول ثنائي مفكوك الضغط (${ext ? '.' + ext : options.profile})`
              : `جدول ثنائي (${ext ? '.' + ext : options.profile})`;
      }
    } else {
      let trial = scanAlignedBinaryTables(workBytes, chosenEncoding, providerName, { minRun: 4 });
      if (!trial) {
        trial = scanAlignedBinaryTables(workBytes, chosenEncoding, providerName, { minRun: 3, maxScanBytes: 12 * 1024 * 1024 });
      }
      if (trial && isGarbageDebris(trial)) {
        trial = null;
      }
      // Also check if chosen encoding produced a tiny/weak result while another encoding holds the REAL full channel table!
      if (!trial || trial.channels.length < 15) {
        const fallbackEncs: Exclude<EncodingOption, 'auto'>[] = ['iso-8859-6', 'windows-1256', 'utf-8', 'utf-16le', 'utf-16be'];
        let bestAlt: ReturnType<typeof scanAlignedBinaryTables> = null;
        let bestAltEnc: Exclude<EncodingOption, 'auto'> | null = null;
        let bestAltRank = trial ? scoreTrialRank(trial, chosenEncoding) : -1;
        for (const fb of fallbackEncs) {
          if (fb === chosenEncoding) continue;
          const fbTrial = scanAlignedBinaryTables(workBytes, fb, providerName, { minRun: 3 });
          if (!fbTrial || fbTrial.channels.length === 0 || isGarbageDebris(fbTrial)) continue;
          const r = scoreTrialRank(fbTrial, fb);
          if (
            (!trial && fbTrial.channels.length > 0) ||
            (fbTrial.channels.length >= Math.max(25, (trial?.channels.length || 0) * 3) && r > bestAltRank)
          ) {
            bestAlt = fbTrial;
            bestAltEnc = fb;
            bestAltRank = r;
          }
        }
        if (bestAlt && bestAltEnc) {
          trial = bestAlt;
          usedEncoding = bestAltEnc;
          warnings.push(
            `الترميز (${chosenEncoding}) غير مناسب لهذا الملف، فتم عرض كامل القنوات تلقائياً بالترميز الأنسب (${bestAltEnc}).`
          );
        }
      }
      if (trial) {
        result = { satellites: trial.satellites, channels: trial.channels };
        if (!warnings.some((w) => w.includes('غير مناسب لهذا الملف'))) {
          usedEncoding = chosenEncoding;
        }
        binaryRecordStride = trial.stride || undefined;
        binaryNameMaxLen = trial.maxNameLen;
        detectedFormat =
          ext === 'chl'
            ? unwrapped.decompressed
              ? 'CHL / Chmax (ثنائي مفكوك الضغط)'
              : 'CHL / Chmax (ثنائي)'
            : unwrapped.decompressed
              ? `جدول ثنائي مفكوك الضغط (${ext ? '.' + ext : options.profile})`
              : `جدول ثنائي (${ext ? '.' + ext : options.profile})`;
      }
    }
  }

  // 3. Check if file is encrypted / compressed proprietary firmware
  if (!result || result.channels.length === 0) {
    const entropy = shannonEntropy(workBytes);
    const encryptedOrUnreadable = entropy > 7.2;
    if (encryptedOrUnreadable) {
      warnings.push(
        ext === 'sdx'
          ? 'ملف الـ SDX هذا مشفّر أو مضغوط بصيغة خاصة بأحد موديلات GX غير القياسية (لم يُعثر داخله على تيار zlib أو JSON أو XML أو SatcoDX مفتوح). جرّب تصدير قائمة القنوات بصيغة .bin أو .xml أو أرسل أول سطور الملف للمساعد لإضافة دعم هذا الموديل مباشرة.'
          : 'يبدو أن هذا الملف مشفّر أو مضغوط بصيغة خاصة بالريسيفر. يرجى تصدير ملف القنوات فقط (بصيغة .bin / .sdx / .xml / .service) أو تجربة ترميز آخر من زر «فحص ومعاينة الترميزات».'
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
      rawBytes: originalBytes,
      originalText,
      encryptedOrUnreadable,
    };
  }

  const strictOriginal = options.preserveOriginalStrictly !== false;

  // Preserve original receiver order stably when at least half of channels carry an explicit positive order/number field
  const orderedCount = result.channels.filter((c) => c.sourceOrder !== undefined && c.sourceOrder > 0).length;
  const baseChannels =
    orderedCount >= Math.max(1, Math.ceil(result.channels.length * 0.5))
      ? result.channels
          .map((ch, idx) => ({ ch, idx }))
          .sort((a, b) => {
            const ao = a.ch.sourceOrder ?? Number.MAX_SAFE_INTEGER;
            const bo = b.ch.sourceOrder ?? Number.MAX_SAFE_INTEGER;
            return ao !== bo ? ao - bo : a.idx - b.idx;
          })
          .map((e) => e.ch)
      : result.channels;

  const normalizedOriginalChannels = baseChannels.map((ch, idx) => ({
    ...ch,
    order: idx + 1,
    originalName: ch.originalName ?? ch.name,
  }));

  const finalChannels = strictOriginal
    ? normalizedOriginalChannels
    : ensureDeveloperChannelOnSatellites(
        normalizedOriginalChannels,
        result.satellites,
        options.developerChannelName,
        options.developerName,
        options.autoAddDevChannel
      );

  // Label Smart TV formats clearly
  if (ext === 'tll' || options.profile === 'lg_tv') {
    detectedFormat = `LG Smart TV (${detectedFormat})`;
  } else if (/sdb\.xml$/i.test(fileName) || options.profile === 'sony_tv') {
    detectedFormat = `Sony BRAVIA (${detectedFormat})`;
  } else if (ext === 'scm' || options.profile === 'samsung_tv') {
    detectedFormat = `Samsung Smart TV (${detectedFormat})`;
  }

  let rawJsonMeta: RawStructuredJsonMeta | undefined;
  if (result.rawJsonMeta) {
    const resolvedEnc: Exclude<EncodingOption, 'auto'> = usedEncoding;
    const prefixBytes =
      embedded && embedded.offset > 0 && !unwrapped.decompressed
        ? workBytes.slice(0, embedded.offset)
        : undefined;
    rawJsonMeta = {
      ...result.rawJsonMeta,
      encoding: resolvedEnc,
      hadBom: hasUtf8Bom || hasUtf16Bom,
      prefixBytes,
    };
  }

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
    rawBytes: originalBytes,
    originalText,
    rawJsonMeta,
    binaryRecordStride,
    binaryNameMaxLen,
  };
}

/**
 * Computes fast local diagnostics on any parsed dataset for the AI Diagnostics / Editor health view.
 */
export function detectFileDiagnostics(
  detectedFormat: string,
  satellites: Satellite[],
  channels: Channel[]
): FileDiagnostics {
  const tpSet = new Set<string>();
  const nameCount = new Map<string, number>();
  let tvCount = 0;
  let radioCount = 0;
  let missingTpCount = 0;
  let emptyNameCount = 0;
  let mojibakeCount = 0;

  for (const ch of channels) {
    if (ch.type === 'radio') radioCount++;
    else tvCount++;
    if (ch.frequency >= 3000) tpSet.add(`${ch.satelliteId}:${ch.frequency}:${ch.polar}:${ch.symbolRate}`);
    else missingTpCount++;
    const clean = ch.name.trim();
    if (!clean) emptyNameCount++;
    else {
      const k = clean.toLowerCase();
      nameCount.set(k, (nameCount.get(k) || 0) + 1);
    }
    if (/[\uFFFD]|Ã|Ø|Ù/.test(clean)) mojibakeCount++;
  }

  let duplicateNameCount = 0;
  for (const cnt of nameCount.values()) {
    if (cnt > 1) duplicateNameCount += cnt - 1;
  }

  const issues: string[] = [];
  if (missingTpCount > 0) issues.push(`يوجد ${missingTpCount} قناة بدون تردد مؤكد.`);
  if (duplicateNameCount > 0) issues.push(`تم رصد ${duplicateNameCount} قناة مكررة بالاسم.`);
  if (emptyNameCount > 0) issues.push(`يوجد ${emptyNameCount} قناة بدون اسم.`);
  if (mojibakeCount > 0) issues.push(`تم رصد ${mojibakeCount} اسم قد يحتاج تغيير ترميز (Windows-1256 / UTF-8).`);

  return {
    detectedFormat,
    channelCount: channels.length,
    tvCount,
    radioCount,
    satelliteCount: satellites.length,
    uniqueTpCount: tpSet.size,
    missingTpCount,
    duplicateNameCount,
    emptyNameCount,
    mojibakeCount,
    issues,
  };
}
