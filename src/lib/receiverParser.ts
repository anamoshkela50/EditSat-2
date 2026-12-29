import { gunzipSync } from 'fflate';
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

function cleanDecodedText(raw: string): string {
  const normalized = /[\uFB50-\uFDFF\uFE70-\uFEFC]/.test(raw) ? raw.normalize('NFKC') : raw;
  return normalized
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

  // Reject excessive weird punctuation (allow legitimate dots, hyphens, plus, &, and spaces like "المجد . قران" or "بBن . عثيمين")
  const weirdPunct = (s.match(/[!@#$%^*()[\]?"',`_\\:;]/g) || []).length;
  if (weirdPunct >= 3) return -100;
  if (weirdPunct === 1 && !/[!&'+-]/.test(s)) return -100;

  // Reject leading/trailing garbage punctuation (allow leading/trailing dot only inside valid Arabic words)
  if (/^['"` ,:;!@#$%^*()\-_+]/.test(s) || /['"`,:;_]$/.test(s)) return -100;

  const arabicLetters = (s.match(/[\u0621-\u064A\u0671]/g) || []).length;
  const arabicDiacritics = (s.match(/[\u064B-\u0652]/g) || []).length;
  const latinLetters = (s.match(/[A-Za-z]/g) || []).length;
  const digits = (s.match(/[0-9]/g) || []).length;
  const spaces = (s.match(/ /g) || []).length;
  const allowedSymbols = (s.match(/[.\-+&]/g) || []).length;
  const validTotal = arabicLetters + latinLetters + digits + spaces + allowedSymbols;

  if (validTotal < s.length - 1) return -100;
  if (arabicDiacritics >= 2 && arabicLetters <= 4) return -100;
  if (arabicLetters + latinLetters < 2) return -100;

  // Allow legitimate mixed Arabic+Latin short tokens like "بBن", "قرآنHD", "دراماTV" while rejecting random noise
  const tokens = s.split(' ').filter(Boolean);
  for (const tok of tokens) {
    const tAr = (tok.match(/[\u0621-\u064A]/g) || []).length;
    const tLat = (tok.match(/[A-Za-z]/g) || []).length;
    if (tAr > 0 && tLat > 0) {
      const stripped = tok.replace(/(FHD|UHD|4K|HD|SD|TV)$/i, '');
      if (/[\u0621-\u064A]/.test(stripped) && /[A-Za-z]/.test(stripped)) {
        // Keep short valid mixed labels & known TV prefixes attached to Arabic names (e.g. "MBC1مصر", "ONدراما", "بBن")
        const hasKnownPrefix = /^(MBC|DMC|CBC|ON|ART|OSN|BBC|FOX|SKY|SSC|NRT|LBC|MTV|B4U|ZEE|TEN|ROT|NILE|MIX)\d*/i.test(stripped);
        if (!hasKnownPrefix && (arabicLetters < 3 || tLat > 3)) {
          return -100;
        }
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

  if (arabicLetters >= 2) {
    score += 24 + Math.min(arabicLetters, 14) * 2;
    // Penalize only extreme rare-letter noise (so real names like "الشارقة", "الرحمة", "الفتح", "عثيمين" pass easily)
    const rareChars = (s.match(/[ظضذغثخ]/g) || []).length;
    if (rareChars >= 4 && rareChars >= arabicLetters * 0.75) return -100;
    if (/(.)\1\1\1/.test(s)) return -100;
    // Real Arabic channel words bonus
    if (/(قناة|قرآن|قران|سنه|سنة|مصر|العربية|الجزيرة|دراما|أفلام|افلام|سينما|سيما|أطفال|اطفال|رياضة|الرياضية|أخبار|اخبار|النهار|الحياة|المجد|السنة|السعودية|دبي|أبوظبي|كوميدي|مباشر|زمان|النيل|القاهرة|صدى|البلد|المحور|الرحمة|اقرأ|الرسالة|الناس|سبيستون|طيور|كراميش|روتانا|ميلودي|الأهلي|الزمالك|الكاس|فتافيت|سميرة|مزيكا|وناسة|شعبيات|مولد|الحدث|الغد|الشرق|الشارقة|افريقيا|قطر|حق|عثيمين|النبوى|النبوي|الإرث|الارث)/.test(s)) {
      score += 40;
    }
    // Common Arabic prefix "ال"
    if (/\bال[\u0621-\u064A]{2,}/.test(s)) score += 14;
    if (arabicLetters === 2 && latinLetters === 0 && !/(حق|ال|هو|دي|ون|ام|مي|غد|نور)/.test(s)) return -100;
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
function scanBinarySatellites(
  bytes: Uint8Array,
  primaryEncoding: Exclude<EncodingOption, 'auto'>
): Array<{ name: string; position: string; byteOffset: number }> {
  const scanLimit = Math.min(bytes.length, 16 * 1024 * 1024);
  const encodingsToScan: Array<Exclude<EncodingOption, 'auto'>> = [
    primaryEncoding,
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
        const lo = bytes[i];
        const hi = bytes[i + 1];
        if ((lo === 0 && hi === 0) || (hi !== 0x00 && hi !== 0x06)) continue;
        if (i >= 2 && (bytes[i - 1] === 0x00 || bytes[i - 1] === 0x06) && bytes[i - 2] >= 0x20) continue;
      } else {
        const b0 = bytes[i];
        if (b0 === 0 || b0 === 0xff || b0 < 0x20) continue;
        if (i > 0 && bytes[i - 1] !== 0 && bytes[i - 1] !== 0xff && bytes[i - 1] >= 0x20) continue;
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
      if (found.length >= 120) return found;
    }

    // If the primary encoding already uncovered a full satellite table (>= 10), keep it clean
    if (enc === primaryEncoding && found.length >= 10) {
      break;
    }
  }

  return found.sort((a, b) => a.byteOffset - b.byteOffset);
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
  arabicCount: number;
  avgScore: number;
} | null {
  const isUtf16 = encoding === 'utf-16le' || encoding === 'utf-16be';
  const step = isUtf16 ? 2 : 1;
  const maxNameLen = isUtf16 ? 56 : 36;
  const minRun = 5;

  // Step 1: Collect high-confidence string runs across the file (cap scan at 12MB)
  const scanLimit = Math.min(bytes.length, 12 * 1024 * 1024);
  const candidates: BinaryCandidate[] = [];

  for (let i = 0; i < scanLimit - 4; i += step) {
    if (isUtf16) {
      const b0 = bytes[i];
      const b1 = bytes[i + 1];
      if (b0 === 0 && b1 === 0) continue;
      if (b1 !== 0x00 && b1 !== 0x06) continue;
      if (b1 === 0x00 && b0 < 0x20) continue;
      if (i >= 2 && (bytes[i - 1] === 0x00 || bytes[i - 1] === 0x06) && bytes[i - 2] >= 0x20) continue;
    } else {
      const b0 = bytes[i];
      if (b0 === 0 || b0 === 0xff || b0 < 0x20 || b0 === 0x20) continue;
      // Allow starting after null, 0xFF, control/DVB prefix byte (<0x20), OR space padding (0x20)
      if (i > 0) {
        const prev = bytes[i - 1];
        if (prev !== 0 && prev !== 0xff && prev >= 0x20 && prev !== 0x20) continue;
      }
    }

    const name = readNullTerminatedSlot(bytes, i, maxNameLen, encoding);
    if (name.length < 2) continue;

    const sc = scoreChannelName(name);
    if (sc >= 16) {
      const isArabic = /[\u0621-\u064A]{2,}/.test(name);
      candidates.push({ offset: i, name, score: sc, length: name.length, isArabic });
    }
  }

  if (candidates.length < minRun) return null;

  // Step 2: Detect dominant repeating record stride on channel candidates (excluding satellite table rows!)
  const channelCandidates = candidates.filter((c) => !isLikelySatelliteOnlyName(c.name));
  const stridePool = channelCandidates.length >= minRun ? channelCandidates : candidates;

  const strideCounts = new Map<number, number>();
  for (let i = 0; i < stridePool.length; i++) {
    const o1 = stridePool[i].offset;
    for (let j = i + 1; j < Math.min(stridePool.length, i + 8); j++) {
      const d = stridePool[j].offset - o1;
      if (d >= 16 && d <= 256) {
        strideCounts.set(d, (strideCounts.get(d) || 0) + 1);
      }
    }
  }

  // Evaluate top candidate strides by their best alignment phase score (strongly preferring Arabic channel tables)
  const topStrides = Array.from(strideCounts.entries())
    .filter(([, cnt]) => cnt >= minRun)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);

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

    // Also include candidate offsets just before the name (e.g. Sunplus/ALi store satIdx in header before name)
    const testRels: number[] = [];
    const backSpan = Math.min(bestStride - 4, 24);
    for (let r = -backSpan; r < 0; r++) testRels.push(r);
    for (let r = nameSkipEnd; r < bestStride; r++) testRels.push(r);

    let bestScore = -1;
    const sample = selected.slice(0, Math.min(selected.length, 400));

    for (const width of [1, 2] as const) {
      for (const endian of width === 1 ? (['le'] as const) : (['le', 'be'] as const)) {
        for (const rel of testRels) {
          if (width === 2 && rel + 1 >= bestStride) continue;
          const vals: number[] = [];
          let valid = 0;
          let maxVal = -1;
          let minVal = 999999;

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
            if (v >= 0 && v <= satCount) {
              valid++;
              if (v > maxVal) maxVal = v;
              if (v < minVal) minVal = v;
            }
          }

          if (vals.length < 6 || valid / vals.length < 0.94) continue;
          const distinctSet = new Set(vals.filter((v) => v >= 0 && v <= satCount));
          if (distinctSet.size < 2 || distinctSet.size > satCount) continue;

          // Determine 0-based vs 1-based
          const hasZero = distinctSet.has(0);
          const oneBased = !hasZero && maxVal <= satCount && minVal >= 1;
          if (hasZero && maxVal >= satCount) continue;

          // Measure locality/run continuity (channels on the same satellite sit adjacent!)
          let sameAdj = 0;
          let nonDec = 0;
          for (let i = 1; i < vals.length; i++) {
            if (vals[i] === vals[i - 1]) sameAdj++;
            if (vals[i] >= vals[i - 1]) nonDec++;
          }
          const continuity = sameAdj / (vals.length - 1);
          const monotonicity = nonDec / (vals.length - 1);

          // Avoid picking a constant counter (0,1,2,3...) or random noise
          if (continuity < 0.35 && monotonicity < 0.85) continue;
          // Pure strictly incrementing channel number (0,1,2,3...) has continuity === 0 and maxVal === vals.length-1
          if (continuity < 0.05 && distinctSet.size >= vals.length * 0.8) continue;

          const score =
            distinctSet.size * 18 +
            continuity * 120 +
            monotonicity * 45 +
            (valid / vals.length) * 60 +
            (width === 1 ? 8 : 10) +
            (rel >= 0 ? 12 : 0);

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
      const trials: Exclude<EncodingOption, 'auto'>[] = ['windows-1256', 'utf-8', 'utf-16le', 'utf-16be', 'iso-8859-6'];
      let bestTrial: ReturnType<typeof scanAlignedBinaryTables> = null;
      let bestEnc: Exclude<EncodingOption, 'auto'> = 'windows-1256';
      let bestRank = -1;

      for (const enc of trials) {
        const trial = scanAlignedBinaryTables(bytes, enc, providerName);
        if (!trial) continue;
        // Strongly prefer the real Arabic channel table over any ASCII/English fallback read!
        const arBonus =
          trial.arabicCount >= 5
            ? 400 + trial.arabicRatio * 350 + Math.min(trial.arabicCount, 200) * 2
            : trial.arabicRatio * 120;
        const satBonus = Math.min(trial.satellites.length, 60) * 1.5;
        const rank =
          trial.avgScore +
          Math.min(trial.channels.length, 600) * 0.18 +
          arBonus +
          satBonus;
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

  const strictOriginal = options.preserveOriginalStrictly !== false;
  const normalizedOriginalChannels = result.channels.map((ch, idx) => ({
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
