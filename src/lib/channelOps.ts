import type {
  Channel,
  DuplicateGroup,
  ParsedDataset,
  Satellite,
  SortingTemplate,
  UnifiedCategoryKey,
} from '../types';
import { getSmartSortRank } from './arabizeDictionary';

/**
 * Normalizes model strings so "HANISTAR-X11", "HANISTARX-11", "HANISTAR X11"
 * all collapse to "hanistarx11".
 */
export function normalizeModelName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\s\-_./\\+]+/g, '')
    .trim();
}

/**
 * Generates common spelling variants of a receiver model name for smart search badges.
 */
export function generateModelVariants(input: string): string[] {
  const clean = input.trim();
  if (!clean) return [];
  const compact = clean.replace(/[\s\-_]+/g, '');
  const withDashBeforeNum = clean
    .replace(/[\s\-_]+/g, '')
    .replace(/([a-zA-Z])(\d)/g, '$1-$2');
  const splitLetters = clean
    .replace(/[\s\-_]+/g, '')
    .replace(/([a-zA-Z]+)([A-Za-z]\d+)/g, '$1-$2');
  const withSpace = clean.replace(/[-_]+/g, ' ');
  return Array.from(new Set([clean, compact, withDashBeforeNum, splitLetters, withSpace].filter(Boolean)));
}

/**
 * Live remaining duration formatter for Access Codes.
 */
export function computeCountdown(expiresAt: string | null): {
  label: string;
  status: 'permanent' | 'active' | 'expiring_soon' | 'expired';
  daysLeft: number | null;
} {
  if (!expiresAt) {
    return { label: 'دائم (بلا انتهاء)', status: 'permanent', daysLeft: null };
  }
  const endMs = new Date(expiresAt).getTime();
  if (Number.isNaN(endMs)) {
    return { label: 'غير محدد', status: 'active', daysLeft: null };
  }
  const diff = endMs - Date.now();
  if (diff <= 0) {
    return { label: 'منتهي الصلاحية', status: 'expired', daysLeft: 0 };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);

  const label =
    days > 0
      ? `${days} يوم و ${hours} ساعة`
      : hours > 0
      ? `${hours} ساعة و ${mins} دقيقة`
      : `${Math.max(1, mins)} دقيقة متبقية`;

  return {
    label,
    status: days <= 3 ? 'expiring_soon' : 'active',
    daysLeft: days,
  };
}

/**
 * Maps any channel into one of the 13 unified sorting category keys.
 */
export function getUnifiedCategoryKey(
  ch: Pick<Channel, 'name' | 'type' | 'category'>,
  aiOverrides?: Record<string, UnifiedCategoryKey>
): UnifiedCategoryKey {
  if (aiOverrides?.[ch.name]) return aiOverrides[ch.name];
  if (ch.type === 'radio' || ch.category === 'راديو') return 'radio';

  const info = getSmartSortRank(ch.name, ch.type, ch.category);
  switch (info.rank) {
    case 10: return 'religion';
    case 20: return 'news';
    case 30: return 'kids';
    case 40: return 'general';
    case 50: return 'drama';
    case 60: return 'movies_ar';
    case 61: return 'movies_en';
    case 70: return 'sports';
    case 80: return 'docs';
    case 90: return 'cooking';
    case 100: return 'music';
    case 120: return 'radio';
    default: return 'other';
  }
}

export const CATEGORY_KEY_TO_ARABIC: Record<UnifiedCategoryKey, string> = {
  religion: 'دينية',
  news: 'أخبار',
  kids: 'أطفال',
  general: 'عام',
  drama: 'دراما',
  movies_ar: 'أفلام عربية',
  movies_en: 'أفلام أجنبية',
  sports: 'رياضة',
  docs: 'وثائقيات',
  cooking: 'طبخ وأسرة',
  music: 'أغاني',
  radio: 'راديو',
  other: 'عام',
};

/**
 * Applies a customizable SortingTemplate to channels while:
 * - Keeping excluded channel IDs untouched in their original relative place.
 * - Never deleting ANY unclassified channel (they go to 'other' at the end).
 * - Optionally grouping per satellite or flattening for Smart TV.
 */
export function applySortingTemplate(
  channels: Channel[],
  template: SortingTemplate,
  options: {
    targetSatId?: string;
    excludedIds?: Set<string>;
    flattenAcrossSatellites?: boolean;
    aiOverrides?: Record<string, UnifiedCategoryKey>;
  } = {}
): Channel[] {
  const targetSatId = options.targetSatId ?? 'all';
  const excludedIds = options.excludedIds ?? new Set<string>();
  const rankMap = new Map<UnifiedCategoryKey, number>();
  template.categoriesOrder.forEach((k, i) => rankMap.set(k, i));

  const getRank = (ch: Channel) => {
    const key = getUnifiedCategoryKey(ch, options.aiOverrides);
    const rank = rankMap.has(key) ? rankMap.get(key)! : template.categoriesOrder.length;
    return { key, rank };
  };

  if (options.flattenAcrossSatellites) {
    const excluded = channels.filter((c) => excludedIds.has(c.id));
    const sorted = channels
      .filter((c) => !excludedIds.has(c.id))
      .map((ch, idx) => {
        const info = getRank(ch);
        return { ch: { ...ch, category: CATEGORY_KEY_TO_ARABIC[info.key] }, rank: info.rank, idx };
      })
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
      .map((x) => x.ch);
    return [...sorted, ...excluded].map((c, idx) => ({ ...c, order: idx + 1 }));
  }

  const bySat = new Map<string, Channel[]>();
  const satOrder: string[] = [];
  for (const ch of channels) {
    if (!bySat.has(ch.satelliteId)) {
      bySat.set(ch.satelliteId, []);
      satOrder.push(ch.satelliteId);
    }
    bySat.get(ch.satelliteId)!.push(ch);
  }

  const out: Channel[] = [];
  for (const satId of satOrder) {
    const list = bySat.get(satId)!;
    if (targetSatId !== 'all' && satId !== targetSatId) {
      out.push(...list);
      continue;
    }
    const excluded = list.filter((c) => excludedIds.has(c.id));
    const sorted = list
      .filter((c) => !excludedIds.has(c.id))
      .map((ch, idx) => {
        const info = getRank(ch);
        return { ch: { ...ch, category: CATEGORY_KEY_TO_ARABIC[info.key] }, rank: info.rank, idx };
      })
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
      .map((x) => x.ch);
    out.push(...sorted, ...excluded);
  }

  return out.map((c, idx) => ({ ...c, order: idx + 1 }));
}

function normalizeChannelKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(hd|fhd|uhd|4k|sd|tv|hevc)\b/g, '')
    .replace(/[.\-_+/\\|:،,()\[\]]+/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, '')
    .trim();
}

function qualityScore(ch: Channel): number {
  let s = 0;
  if (ch.quality === '4K' || ch.quality === 'UHD') s += 40;
  else if (ch.quality === 'HD') s += 25;
  else s += 10;
  if (ch.frequency >= 3400 && ch.frequency <= 13000) s += 15;
  if (ch.symbolRate >= 1000) s += 10;
  if (ch.sid) s += 8;
  if (ch.vpid || ch.apid) s += 6;
  if (!ch.scrambled) s += 4;
  return s;
}

/**
 * Finds duplicate channels across three accurate modes:
 * exact_name, same_tp_sid, and fuzzy_name.
 */
export function findDuplicateGroups(
  channels: Channel[],
  mode: 'exact_name' | 'same_tp_sid' | 'fuzzy_name'
): DuplicateGroup[] {
  const buckets = new Map<string, { label: string; items: Channel[] }>();

  for (const ch of channels) {
    let key = '';
    let label = '';
    if (mode === 'exact_name') {
      const k = ch.name.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!k) continue;
      key = `${ch.satelliteId}::${k}`;
      label = `${ch.name} (${ch.satelliteName})`;
    } else if (mode === 'same_tp_sid') {
      if (!ch.frequency || ch.frequency < 3000) continue;
      key = `${ch.satelliteId}::${ch.frequency}::${ch.polar}::${ch.symbolRate}::${ch.sid || ch.name.trim().toLowerCase()}`;
      label = `${ch.frequency}/${ch.polar}/${ch.symbolRate} — ${ch.sid ? 'SID ' + ch.sid : ch.name}`;
    } else {
      const norm = normalizeChannelKey(ch.name);
      if (norm.length < 3) continue;
      key = `${ch.satelliteId}::${norm}`;
      label = `تشابه: ${ch.name} (${ch.satelliteName})`;
    }

    const bucket = buckets.get(key) ?? { label, items: [] };
    bucket.items.push(ch);
    buckets.set(key, bucket);
  }

  const groups: DuplicateGroup[] = [];
  let idx = 1;
  for (const [, b] of buckets.entries()) {
    if (b.items.length < 2) continue;
    const sortedBest = [...b.items].sort((a, b2) => qualityScore(b2) - qualityScore(a));
    groups.push({
      id: `dup_${mode}_${idx++}`,
      reason: mode,
      reasonLabel:
        mode === 'exact_name'
          ? 'تطابق الاسم بالكامل'
          : mode === 'same_tp_sid'
          ? 'نفس التردد / SID'
          : 'تشابه بالاسم (SD/HD أو مسافات)',
      keyLabel: b.label,
      channels: b.items,
      suggestedKeepId: sortedBest[0].id,
    });
  }
  return groups;
}

/**
 * Merges two or more channel datasets while preserving satellites, TPs, and order,
 * with user-chosen duplicate handling.
 */
export function mergeDatasets(
  sources: Array<{
    dataset: ParsedDataset;
    selectedSatelliteIds: Set<string>;
  }>,
  duplicatePolicy: 'keep_best' | 'keep_first' | 'keep_all'
): { satellites: Satellite[]; channels: Channel[]; skippedDuplicates: number; mergedCount: number } {
  const satellites: Satellite[] = [];
  const satByNorm = new Map<string, Satellite>();
  const channels: Channel[] = [];
  const indexByKey = new Map<string, number>();
  let skippedDuplicates = 0;

  for (const src of sources) {
    const satMap = new Map<string, Satellite>();
    for (const sat of src.dataset.satellites) {
      if (!src.selectedSatelliteIds.has(sat.id)) continue;
      const normKey = normalizeModelName(sat.name + (sat.position || ''));
      let targetSat = satByNorm.get(normKey);
      if (!targetSat) {
        targetSat = {
          id: `sat_m_${satellites.length + 1}_${Date.now().toString(36)}`,
          name: sat.name,
          position: sat.position || '',
        };
        satByNorm.set(normKey, targetSat);
        satellites.push(targetSat);
      }
      satMap.set(sat.id, targetSat);
    }

    for (const ch of src.dataset.channels) {
      const targetSat = satMap.get(ch.satelliteId);
      if (!targetSat) continue;

      const dupKey = `${targetSat.id}::${ch.type}::${normalizeChannelKey(ch.name)}::${ch.frequency}::${ch.polar}`;
      const existingIdx = indexByKey.get(dupKey);

      if (duplicatePolicy !== 'keep_all' && existingIdx !== undefined) {
        if (duplicatePolicy === 'keep_best' && qualityScore(ch) > qualityScore(channels[existingIdx])) {
          channels[existingIdx] = {
            ...ch,
            id: `ch_m_${existingIdx + 1}_${Date.now().toString(36)}`,
            satelliteId: targetSat.id,
            satelliteName: targetSat.name,
          };
        }
        skippedDuplicates++;
        continue;
      }

      const nextCh: Channel = {
        ...ch,
        id: `ch_m_${channels.length + 1}_${Date.now().toString(36)}`,
        order: channels.length + 1,
        satelliteId: targetSat.id,
        satelliteName: targetSat.name,
      };
      indexByKey.set(dupKey, channels.length);
      channels.push(nextCh);
    }
  }

  return {
    satellites,
    channels: channels.map((c, i) => ({ ...c, order: i + 1 })),
    skippedDuplicates,
    mergedCount: channels.length,
  };
}

/**
 * Transfers selected satellites (or specific channel IDs) from a source dataset into target arrays.
 */
export function transferSatellites(
  sourceSatellites: Satellite[],
  sourceChannels: Channel[],
  targetSatellites: Satellite[],
  targetChannels: Channel[],
  options: {
    selectedSatelliteIds: Set<string>;
    selectedChannelIds?: Set<string>;
    skipDuplicates: boolean;
  }
): {
  satellites: Satellite[];
  channels: Channel[];
  addedSatellites: number;
  addedChannels: number;
  skippedChannels: number;
} {
  const nextSats = [...targetSatellites];
  const nextChs = [...targetChannels];
  const satByNorm = new Map<string, Satellite>();
  for (const s of nextSats) {
    satByNorm.set(normalizeModelName(s.name + (s.position || '')), s);
  }
  const existingKeys = new Set(
    nextChs.map((c) => `${c.satelliteId}::${normalizeChannelKey(c.name)}::${c.frequency}`)
  );

  let addedSatellites = 0;
  let addedChannels = 0;
  let skippedChannels = 0;

  for (const srcSat of sourceSatellites) {
    if (!options.selectedSatelliteIds.has(srcSat.id)) continue;
    const norm = normalizeModelName(srcSat.name + (srcSat.position || ''));
    let destSat = satByNorm.get(norm);
    if (!destSat) {
      destSat = {
        id: `sat_tr_${nextSats.length + 1}_${Date.now().toString(36)}`,
        name: srcSat.name,
        position: srcSat.position || '',
      };
      nextSats.push(destSat);
      satByNorm.set(norm, destSat);
      addedSatellites++;
    }

    const srcChs = sourceChannels.filter(
      (c) =>
        c.satelliteId === srcSat.id &&
        (!options.selectedChannelIds || options.selectedChannelIds.size === 0 || options.selectedChannelIds.has(c.id))
    );
    for (const ch of srcChs) {
      const k = `${destSat.id}::${normalizeChannelKey(ch.name)}::${ch.frequency}`;
      if (options.skipDuplicates && existingKeys.has(k)) {
        skippedChannels++;
        continue;
      }
      existingKeys.add(k);
      nextChs.push({
        ...ch,
        id: `ch_tr_${nextChs.length + 1}_${Date.now().toString(36)}`,
        order: nextChs.length + 1,
        satelliteId: destSat.id,
        satelliteName: destSat.name,
      });
      addedChannels++;
    }
  }

  return {
    satellites: nextSats,
    channels: nextChs.map((c, i) => ({ ...c, order: i + 1 })),
    addedSatellites,
    addedChannels,
    skippedChannels,
  };
}
