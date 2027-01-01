import type {
  BissKeyItem,
  Channel,
  ConversionReport,
  ConvertibleFormat,
  EncodingOption,
  ParsedDataset,
  Satellite,
} from '../types';
import { triggerDownload } from './utils';

/**
 * Windows-1256 encoding map for Arabic & common symbols so edited Arabic names
 * export cleanly back into Sunplus/Daki/ALi/GX binary channel files without turning into "???".
 */
const UNICODE_TO_WIN1256 = new Map<number, number>([
  [0x060C, 0xA1], [0x061B, 0xBA], [0x061F, 0xBF],
  [0x0621, 0xC1], [0x0622, 0xC2], [0x0623, 0xC3], [0x0624, 0xC4],
  [0x0625, 0xC5], [0x0626, 0xC6], [0x0627, 0xC7], [0x0628, 0xC8],
  [0x0629, 0xC9], [0x062A, 0xCA], [0x062B, 0xCB], [0x062C, 0xCC],
  [0x062D, 0xCD], [0x062E, 0xCE], [0x062F, 0xCF], [0x0630, 0xD0],
  [0x0631, 0xD1], [0x0632, 0xD2], [0x0633, 0xD3], [0x0634, 0xD4],
  [0x0635, 0xD5], [0x0636, 0xD6], [0x0637, 0xD8], [0x0638, 0xD9],
  [0x0639, 0xDA], [0x063A, 0xDB], [0x0640, 0xDC], [0x0641, 0xDD],
  [0x0642, 0xDE], [0x0643, 0xDF], [0x0644, 0xE1], [0x0645, 0xE3],
  [0x0646, 0xE4], [0x0647, 0xE5], [0x0648, 0xE6], [0x0649, 0xEC],
  [0x064A, 0xED], [0x064B, 0xF0], [0x064C, 0xF1], [0x064D, 0xF2],
  [0x064E, 0xF3], [0x064F, 0xF5], [0x0650, 0xF6], [0x0651, 0xF8],
  [0x0652, 0xFA], [0x0671, 0xC7], [0x067E, 0x81], [0x0686, 0x8D],
  [0x0698, 0x8E], [0x06AF, 0x90], [0x06A9, 0xDF], [0x06CC, 0xED],
]);

/**
 * ISO-8859-6 encoding map for Arabic receivers (Sunplus/GX/StarSat/etc.).
 * Distinct from Windows-1256: e.g. ل=0xE4 (not 0xE1), م=0xE5 (not 0xE3), ي=0xEA (not 0xED).
 */
const UNICODE_TO_ISO8859_6 = new Map<number, number>([
  [0x00AD, 0xAD],
  [0x060C, 0xAC], [0x061B, 0xBB], [0x061F, 0xBF],
  [0x0621, 0xC1], [0x0622, 0xC2], [0x0623, 0xC3], [0x0624, 0xC4],
  [0x0625, 0xC5], [0x0626, 0xC6], [0x0627, 0xC7], [0x0628, 0xC8],
  [0x0629, 0xC9], [0x062A, 0xCA], [0x062B, 0xCB], [0x062C, 0xCC],
  [0x062D, 0xCD], [0x062E, 0xCE], [0x062F, 0xCF], [0x0630, 0xD0],
  [0x0631, 0xD1], [0x0632, 0xD2], [0x0633, 0xD3], [0x0634, 0xD4],
  [0x0635, 0xD5], [0x0636, 0xD6], [0x0637, 0xD7], [0x0638, 0xD8],
  [0x0639, 0xD9], [0x063A, 0xDA],
  [0x0640, 0xE0], [0x0641, 0xE1], [0x0642, 0xE2], [0x0643, 0xE3],
  [0x0644, 0xE4], [0x0645, 0xE5], [0x0646, 0xE6], [0x0647, 0xE7],
  [0x0648, 0xE8], [0x0649, 0xE9], [0x064A, 0xEA],
  [0x064B, 0xEB], [0x064C, 0xEC], [0x064D, 0xED], [0x064E, 0xEE],
  [0x064F, 0xEF], [0x0650, 0xF0], [0x0651, 0xF1], [0x0652, 0xF2],
  [0x0671, 0xC7], [0x06A9, 0xE3], [0x06CC, 0xEA],
]);

export function encodeTextToBytes(text: string, encoding: EncodingOption): Uint8Array {
  if (encoding === 'utf-16le') {
    const out = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      out[i * 2] = code & 0xff;
      out[i * 2 + 1] = (code >> 8) & 0xff;
    }
    return out;
  }
  if (encoding === 'utf-16be') {
    const out = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      out[i * 2] = (code >> 8) & 0xff;
      out[i * 2 + 1] = code & 0xff;
    }
    return out;
  }
  if (encoding === 'windows-1256' || encoding === 'iso-8859-6') {
    const map = encoding === 'iso-8859-6' ? UNICODE_TO_ISO8859_6 : UNICODE_TO_WIN1256;
    const out: number[] = [];
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 0x80) out.push(code);
      else if (map.has(code)) out.push(map.get(code)!);
      else if (code >= 0x0660 && code <= 0x0669) out.push(0x30 + (code - 0x0660));
      else out.push(0x20);
    }
    return new Uint8Array(out);
  }
  return new TextEncoder().encode(text);
}

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportAsXml(satellites: Satellite[], channels: Channel[], fileName = 'channels.xml'): void {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<editsat_db>',
    '  <satellites>',
    ...satellites.map(
      (s, i) => `    <sat id="${i + 1}" name="${escapeXml(s.name)}" pos="${escapeXml(s.position)}" />`
    ),
    '  </satellites>',
    '  <channels>',
    ...channels.map((ch) => {
      const satIdx = Math.max(1, satellites.findIndex((s) => s.id === ch.satelliteId) + 1);
      return `    <channel order="${ch.order}" sat_id="${satIdx}" sat_name="${escapeXml(ch.satelliteName)}" name="${escapeXml(ch.name)}" freq="${ch.frequency}" sr="${ch.symbolRate}" pol="${ch.polar}" type="${ch.type}" quality="${ch.quality}" category="${escapeXml(ch.category)}" provider="${escapeXml(ch.provider)}" fav="${ch.favorite ? 1 : 0}" lock="${ch.locked ? 1 : 0}" scramble="${ch.scrambled ? 1 : 0}" sid="${escapeXml(ch.sid || '')}" />`;
    }),
    '  </channels>',
    '</editsat_db>',
  ];
  triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'application/xml;charset=utf-8' }), fileName);
}

export function exportAsCsv(channels: Channel[], fileName = 'channels.csv'): void {
  const header = ['Order', 'Name', 'Satellite', 'Frequency', 'Polar', 'SymbolRate', 'Type', 'Quality', 'Category', 'Provider', 'Favorite', 'Locked', 'SID'];
  const rows = channels.map((c) =>
    [c.order, c.name, c.satelliteName, c.frequency, c.polar, c.symbolRate, c.type, c.quality, c.category, c.provider, c.favorite ? 1 : 0, c.locked ? 1 : 0, c.sid || '']
      .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
      .join(',')
  );
  triggerDownload(
    new Blob(['\uFEFF' + [header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' }),
    fileName
  );
}

export function exportAsJson(satellites: Satellite[], channels: Channel[], fileName = 'channels.json'): void {
  const payload = { exportedAt: new Date().toISOString(), satellites, channels };
  triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), fileName);
}

export function exportAsTxt(satellites: Satellite[], channels: Channel[], fileName = 'channels.txt'): void {
  const lines: string[] = [];
  for (const sat of satellites) {
    lines.push(`=== ${sat.name} ${sat.position ? '(' + sat.position + ')' : ''} ===`);
    const satChannels = channels.filter((c) => c.satelliteId === sat.id);
    satChannels.forEach((c, idx) => {
      lines.push(`${idx + 1}. ${c.name} | ${c.frequency}/${c.polar}/${c.symbolRate} | ${c.quality} | ${c.category}`);
    });
    lines.push('');
  }
  triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/plain;charset=utf-8' }), fileName);
}

export function exportAsM3u(channels: Channel[], fileName = 'channels.m3u'): void {
  const lines = ['#EXTM3U'];
  for (const c of channels) {
    lines.push(`#EXTINF:-1 group-title="${c.satelliteName}",${c.name}`);
    lines.push(`http://editsat.local/${c.satelliteId}/${c.frequency}/${c.polar}/${c.symbolRate}/${encodeURIComponent(c.name)}`);
  }
  triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'audio/x-mpegurl;charset=utf-8' }), fileName);
}

export function exportAsEnigmaBouquet(channels: Channel[], fileName = 'userbouquet.editsat.tv'): void {
  const lines = ['#NAME EditSat Channels'];
  channels.forEach((c, idx) => {
    const sid = c.sid || (idx + 1).toString(16).toUpperCase().padStart(4, '0');
    lines.push(`#SERVICE 1:0:${c.type === 'radio' ? '2' : '1'}:${sid}:1:1:EEEE0000:0:0:0:`);
    lines.push(`#DESCRIPTION ${c.name}`);
  });
  triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), fileName);
}

export function exportAsEnigmaLamedb(satellites: Satellite[], channels: Channel[], fileName = 'lamedb'): void {
  const lines: string[] = ['eDVB services /4/', 'transponders'];
  const tpMap = new Map<string, string>();
  let tpIdx = 1;
  for (const ch of channels) {
    const key = `${ch.satelliteId}:${ch.frequency}:${ch.polar}:${ch.symbolRate}`;
    if (!tpMap.has(key)) {
      const ns = `0${tpIdx.toString(16).padStart(7, '0')}`;
      const polNum = ch.polar === 'V' ? 1 : 0;
      tpMap.set(key, ns);
      lines.push(`${ns}:${tpIdx.toString(16).padStart(4, '0')}:0001`);
      lines.push(`\ts ${Math.max(0, ch.frequency) * 1000}:${Math.max(0, ch.symbolRate) * 1000}:${polNum}:0:70:2:0`);
      lines.push('/');
      tpIdx++;
    }
  }
  lines.push('end', 'services');
  channels.forEach((ch, idx) => {
    const key = `${ch.satelliteId}:${ch.frequency}:${ch.polar}:${ch.symbolRate}`;
    const ns = tpMap.get(key) || '00000001';
    const sid = (ch.sid || (idx + 1).toString(16)).padStart(4, '0').toLowerCase();
    lines.push(`${sid}:${ns}:0001:0001:${ch.type === 'radio' ? 2 : 1}:${idx + 1}`);
    lines.push(ch.name);
    lines.push(`p:${ch.provider || satellites[0]?.name || 'EditSat'}`);
  });
  lines.push('end', 'Have a lot of bugs!');
  triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), fileName);
}

export function exportAsSamsungXml(satellites: Satellite[], channels: Channel[], fileName = 'Samsung_ChannelList.xml'): void {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ChannelList format="SamsungTizenXML">',
    '  <Satellites>',
    ...satellites.map((s, i) => `    <Satellite Id="${i + 1}" Name="${escapeXml(s.name)}" Position="${escapeXml(s.position)}" />`),
    '  </Satellites>',
    '  <Services>',
    ...channels.map(
      (c, i) =>
        `    <Service Num="${i + 1}" Name="${escapeXml(c.name)}" Type="${c.type === 'radio' ? 'Radio' : 'TV'}" Satellite="${escapeXml(c.satelliteName)}" Frequency="${c.frequency}" SymbolRate="${c.symbolRate}" Polarization="${c.polar}" SID="${escapeXml(c.sid || String(i + 1))}" Lock="${c.locked ? 1 : 0}" Fav="${c.favorite ? 1 : 0}" />`
    ),
    '  </Services>',
    '</ChannelList>',
  ];
  triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'application/xml;charset=utf-8' }), fileName);
}

export function exportAsLgXml(satellites: Satellite[], channels: Channel[], fileName = 'LG_GlobalClone.tll'): void {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TLLDATA>',
    '  <ModelInfo><Brand>LG</Brand><ExportedBy>EditSat</ExportedBy></ModelInfo>',
    '  <SATELLITELIST>',
    ...satellites.map((s, i) => `    <SAT><Index>${i}</Index><Name>${escapeXml(s.name)}</Name><Angle>${escapeXml(s.position)}</Angle></SAT>`),
    '  </SATELLITELIST>',
    '  <CHANNEL>',
    ...channels.map(
      (c, i) =>
        `    <ITEM><prNum>${i + 1}</prNum><vchName>${escapeXml(c.name)}</vchName><chType>${c.type === 'radio' ? '1' : '0'}</chType><satName>${escapeXml(c.satelliteName)}</satName><frequency>${c.frequency}</frequency><symbolRate>${c.symbolRate}</symbolRate><polar>${c.polar}</polar><isSkipped>0</isSkipped><isBlocked>${c.locked ? '1' : '0'}</isBlocked><isFavorite>${c.favorite ? '1' : '0'}</isFavorite></ITEM>`
    ),
    '  </CHANNEL>',
    '</TLLDATA>',
  ];
  triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'application/xml;charset=utf-8' }), fileName);
}

export function exportAsLgJson(satellites: Satellite[], channels: Channel[], fileName = 'LG_ChannelList.json'): void {
  const payload = {
    format: 'LG_webOS_ChannelList_JSON',
    exportedAt: new Date().toISOString(),
    satellites,
    channels: channels.map((c, i) => ({
      number: i + 1,
      name: c.name,
      type: c.type,
      satellite: c.satelliteName,
      frequency: c.frequency,
      polarization: c.polar,
      symbolRate: c.symbolRate,
      favorite: c.favorite,
      locked: c.locked,
      category: c.category,
    })),
  };
  triggerDownload(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }), fileName);
}

export function exportAsSonySdbXml(satellites: Satellite[], channels: Channel[], fileName = 'sdb.xml'): void {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ChannelList vendor="Sony" exportedBy="EditSat">',
    '  <Satellites>',
    ...satellites.map((s, i) => `    <Satellite id="${i + 1}" name="${escapeXml(s.name)}" pos="${escapeXml(s.position)}" />`),
    '  </Satellites>',
    '  <Programs>',
    ...channels.map(
      (c, i) =>
        `    <Program number="${i + 1}" name="${escapeXml(c.name)}" type="${c.type === 'radio' ? 'AUDIO' : 'VIDEO'}" sat="${escapeXml(c.satelliteName)}" freq="${c.frequency}" sr="${c.symbolRate}" pol="${c.polar}" fav="${c.favorite ? 1 : 0}" locked="${c.locked ? 1 : 0}" />`
    ),
    '  </Programs>',
    '</ChannelList>',
  ];
  triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'application/xml;charset=utf-8' }), fileName);
}

export function exportSoftCamKey(keys: BissKeyItem[], fileName = 'SoftCam.Key'): void {
  const lines = [
    '; SoftCam.Key generated by EditSat',
    `; Updated: ${new Date().toISOString().slice(0, 10)}`,
    '',
  ];
  for (const item of keys) {
    const cleanKey = item.key.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    const sid = (item.sid || '0001').replace(/[^a-fA-F0-9]/g, '').toUpperCase().padStart(4, '0');
    if (cleanKey.length >= 16) {
      lines.push(`; ${item.channelName} (${item.satellite} ${item.frequency}${item.polar} ${item.symbolRate})`);
      lines.push(`F ${sid}1FFF 00 ${cleanKey.slice(0, 16)}`);
      lines.push(`F ${sid}1FFF 01 ${cleanKey.slice(0, 16)}`);
    }
  }
  triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), fileName);
}

function setFlagPreservingType(obj: Record<string, unknown>, key: string, value: boolean): void {
  const prev = obj[key];
  if (typeof prev === 'boolean') obj[key] = value;
  else if (typeof prev === 'number') obj[key] = value ? 1 : 0;
  else if (typeof prev === 'string') obj[key] = prev === 'true' || prev === 'false' ? (value ? 'true' : 'false') : value ? '1' : '0';
  else obj[key] = value ? 1 : 0;
}

function getNestedContainer(root: unknown, path: string[]): Record<string, unknown> | null {
  let cur: unknown = root;
  for (const seg of path) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return null;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur && typeof cur === 'object' && !Array.isArray(cur) ? (cur as Record<string, unknown>) : null;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/**
 * Rebuilds a structured JSON / CHL (Chmax) / SDX JSON file losslessly in the exact original schema:
 * - Preserves all unknown firmware fields (PIDs, SID, TSID, ONID, FEC, sat_id, tp_id, CAS, headers, etc.)
 * - Applies edited/Arabized channel names, current order (sequential 1..N), and fav/lock/scramble flags
 * - Preserves original encoding, BOM, NDJSON / pretty-print format, and any binary prefix header bytes
 */
export function rebuildStructuredJsonBytes(
  dataset: ParsedDataset,
  channels: Channel[]
): Uint8Array | null {
  const meta = dataset.rawJsonMeta;
  if (!meta || meta.roots.length === 0 || meta.chArrays.length === 0) return null;

  const clonedRoots: unknown[] = JSON.parse(JSON.stringify(meta.roots));
  const activeChannels = channels.filter((c) => !c.isDeveloperChannel);

  const getOriginalItem = (arrMetaIdx: number, origItemIdx: number): Record<string, unknown> | null => {
    const arrMeta = meta.chArrays[arrMetaIdx];
    if (!arrMeta) return null;
    const root = clonedRoots[arrMeta.rootIdx];
    if (meta.isStandaloneStream) {
      return root && typeof root === 'object' && !Array.isArray(root) ? (root as Record<string, unknown>) : null;
    }
    if (arrMeta.key === '' && Array.isArray(root)) {
      const it = root[origItemIdx];
      return it && typeof it === 'object' && !Array.isArray(it) ? (it as Record<string, unknown>) : null;
    }
    const container = getNestedContainer(root, arrMeta.path);
    const list = container?.[arrMeta.key];
    if (Array.isArray(list)) {
      const it = list[origItemIdx];
      return it && typeof it === 'object' && !Array.isArray(it) ? (it as Record<string, unknown>) : null;
    }
    return null;
  };

  const applyChannelEdits = (
    target: Record<string, unknown>,
    arrMeta: (typeof meta.chArrays)[number],
    ch: Channel,
    seqOrder: number
  ): Record<string, unknown> => {
    target[arrMeta.nameKey] = ch.name;
    if (arrMeta.orderKey) {
      target[arrMeta.orderKey] = typeof target[arrMeta.orderKey] === 'string' ? String(seqOrder) : seqOrder;
    }
    if (arrMeta.favKey) setFlagPreservingType(target, arrMeta.favKey, ch.favorite);
    if (arrMeta.lockKey) setFlagPreservingType(target, arrMeta.lockKey, ch.locked);
    if (arrMeta.scramKey) setFlagPreservingType(target, arrMeta.scramKey, ch.scrambled);
    return target;
  };

  let serialized = '';

  if (meta.isStandaloneStream) {
    const chRootIndices = new Set(meta.chArrays.map((a) => a.rootIdx));
    const outObjects: unknown[] = [];
    // Keep non-channel objects (sat/tp/header records) in their original stream position
    for (let i = 0; i < clonedRoots.length; i++) {
      if (!chRootIndices.has(i)) outObjects.push(clonedRoots[i]);
    }
    let seq = 1;
    for (const ch of activeChannels) {
      if (!ch.rawRecordRef) continue;
      const [arrIdxStr, itemIdxStr] = ch.rawRecordRef.split(':');
      const arrIdx = Number(arrIdxStr);
      const itemIdx = Number(itemIdxStr);
      const arrMeta = meta.chArrays[arrIdx];
      const baseObj = getOriginalItem(arrIdx, itemIdx);
      if (!arrMeta || !baseObj) continue;
      outObjects.push(applyChannelEdits(baseObj, arrMeta, ch, seq++));
    }
    serialized = outObjects.map((o) => JSON.stringify(o)).join('\n');
  } else {
    // Group current channels back into their original array slots while honoring the NEW order
    const rebuiltArrays = meta.chArrays.map(() => [] as Record<string, unknown>[]);
    const seqPerArray = meta.chArrays.map(() => 1);
    let globalSeq = 1;

    for (const ch of activeChannels) {
      if (!ch.rawRecordRef) continue;
      const [arrIdxStr, itemIdxStr] = ch.rawRecordRef.split(':');
      const arrIdx = Number(arrIdxStr);
      const itemIdx = Number(itemIdxStr);
      const arrMeta = meta.chArrays[arrIdx];
      const baseObj = getOriginalItem(arrIdx, itemIdx);
      if (!arrMeta || !baseObj) continue;
      const orderNum = meta.chArrays.length === 1 ? globalSeq++ : seqPerArray[arrIdx]++;
      rebuiltArrays[arrIdx].push(applyChannelEdits(baseObj, arrMeta, ch, orderNum));
    }

    for (let i = 0; i < meta.chArrays.length; i++) {
      const arrMeta = meta.chArrays[i];
      if (arrMeta.key === '' && Array.isArray(clonedRoots[arrMeta.rootIdx])) {
        clonedRoots[arrMeta.rootIdx] = rebuiltArrays[i];
      } else {
        const container = getNestedContainer(clonedRoots[arrMeta.rootIdx], arrMeta.path);
        if (container) {
          container[arrMeta.key] = rebuiltArrays[i];
        }
      }
    }

    if (meta.isNdjson) {
      serialized = clonedRoots.map((o) => JSON.stringify(o)).join('\n');
    } else {
      const single = clonedRoots[0];
      serialized = meta.prettyPrint ? JSON.stringify(single, null, 2) : JSON.stringify(single);
    }
  }

  const bodyBytes = encodeTextToBytes(serialized, meta.encoding);
  const parts: Uint8Array[] = [];
  if (meta.prefixBytes && meta.prefixBytes.length > 0) {
    parts.push(meta.prefixBytes);
  }
  if (meta.hadBom) {
    if (meta.encoding === 'utf-8') parts.push(new Uint8Array([0xef, 0xbb, 0xbf]));
    else if (meta.encoding === 'utf-16le') parts.push(new Uint8Array([0xff, 0xfe]));
    else if (meta.encoding === 'utf-16be') parts.push(new Uint8Array([0xfe, 0xff]));
  }
  parts.push(bodyBytes);
  return concatBytes(parts);
}

/**
 * Patches binary receiver channel files in place — and when channels belong to a contiguous
 * fixed-stride binary table (dataset.binaryRecordStride), reorders the FULL fixed-size records
 * to match the user's sorted channel order before patching each name with the original encoding.
 */
export function patchBinaryChannelBytes(
  dataset: ParsedDataset,
  channels: Channel[]
): Uint8Array | null {
  if (!dataset.rawBytes) return null;
  const patched = new Uint8Array(dataset.rawBytes);
  const enc = dataset.encodingUsed === 'auto' ? 'windows-1256' : dataset.encodingUsed;
  const stride = dataset.binaryRecordStride;

  const editable = channels.filter(
    (ch) => !ch.isDeveloperChannel && ch.byteOffset !== undefined && (ch.rawNameMaxBytes || 0) > 0
  );

  // Check if all editable records align to one contiguous fixed-stride table for lossless reordering
  if (stride && stride >= 8 && editable.length >= 2) {
    const offsets = editable.map((c) => c.byteOffset!);
    const uniqueSorted = [...new Set(offsets)].sort((a, b) => a - b);
    const minOff = uniqueSorted[0];
    const maxOff = uniqueSorted[uniqueSorted.length - 1];
    const sameStride = uniqueSorted.every((off) => (off - minOff) % stride === 0);
    const maxLen = Math.max(...editable.map((c) => c.rawNameMaxBytes || 0));
    const tableEnd = maxOff + stride;

    if (sameStride && uniqueSorted.length === editable.length && maxLen < stride && tableEnd <= patched.length) {
      // Snapshot each original slot slice [slotStart .. slotStart + stride)
      const slotSnapshots = uniqueSorted.map((slotStart) =>
        dataset.rawBytes!.slice(slotStart, slotStart + stride)
      );
      const offToSlotIdx = new Map<number, number>();
      uniqueSorted.forEach((off, idx) => offToSlotIdx.set(off, idx));

      // Write reordered full binary records back into the exact same slot positions
      for (let i = 0; i < editable.length; i++) {
        const ch = editable[i];
        const origSlotIdx = offToSlotIdx.get(ch.byteOffset!);
        if (origSlotIdx === undefined) continue;
        const targetStart = uniqueSorted[i];
        const recordCopy = new Uint8Array(slotSnapshots[origSlotIdx]);
        const nameMax = ch.rawNameMaxBytes || maxLen;
        const encoded = encodeTextToBytes(ch.name, enc);
        for (let b = 0; b < nameMax && b < recordCopy.length; b++) {
          recordCopy[b] = 0;
        }
        const copyLen = Math.min(encoded.length, Math.max(0, nameMax - 1));
        for (let b = 0; b < copyLen && b < recordCopy.length; b++) {
          recordCopy[b] = encoded[b];
        }
        patched.set(recordCopy, targetStart);
      }
      return patched;
    }
  }

  // Safe fallback: patch edited names strictly in place at original byte offsets
  for (const ch of editable) {
    const start = ch.byteOffset!;
    const maxLen = ch.rawNameMaxBytes!;
    const encoded = encodeTextToBytes(ch.name, enc);
    for (let i = 0; i < maxLen && start + i < patched.length; i++) {
      patched[start + i] = 0;
    }
    const copyLen = Math.min(encoded.length, Math.max(0, maxLen - 1));
    for (let i = 0; i < copyLen && start + i < patched.length; i++) {
      patched[start + i] = encoded[i];
    }
  }
  return patched;
}

/**
 * Exports in the ORIGINAL file format & extension whenever possible.
 * - For structured JSON / CHL (Chmax) / SDX JSON files: rebuilds exact schema preserving unknown firmware fields & current order.
 * - For binary receiver files (.bin/.abs/.chl/.sdx/.service/.db): reorders contiguous fixed-stride records and patches names with exact encoding.
 */
export function exportInOriginalFormat(
  dataset: ParsedDataset | null,
  satellites: Satellite[],
  channels: Channel[]
): void {
  if (!dataset) {
    exportAsXml(satellites, channels, 'EditSat_channels.xml');
    return;
  }

  const baseName = dataset.fileName.replace(/\.[^.]+$/, '') || 'EditSat_channels';
  const ext = dataset.fileExtension || 'xml';

  // 1. Lossless structured JSON / CHL (Chmax) / SDX JSON export preserving exact extension & receiver schema
  if (dataset.rawJsonMeta) {
    const rebuilt = rebuildStructuredJsonBytes(dataset, channels);
    if (rebuilt) {
      const outExt = ext === 'rar' || ext === 'zip' || ext === 'gz' ? 'json' : ext;
      const mime = outExt === 'json' ? 'application/json;charset=utf-8' : 'application/octet-stream';
      triggerDownload(new Blob([rebuilt as Uint8Array<ArrayBuffer>], { type: mime }), `${baseName}_edited.${outExt}`);
      return;
    }
  }

  // 2. Binary receiver file patching + contiguous fixed-stride record reordering
  if (dataset.rawBytes && dataset.detectedFormat.includes('ثنائي')) {
    const patched = patchBinaryChannelBytes(dataset, channels);
    if (patched) {
      const outExt = ext === 'rar' || ext === 'zip' || ext === 'gz' ? 'bin' : ext;
      triggerDownload(
        new Blob([patched as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }),
        `${baseName}_edited.${outExt}`
      );
      return;
    }
  }

  // 3. XML / SatcoDX / text-based .chl & .sdx must ALWAYS keep their original extension (never degrade to .txt)
  if (ext === 'chl' || ext === 'sdx') {
    const orig = (dataset.originalText || '').trim();
    if (orig.startsWith('<') || dataset.detectedFormat.toUpperCase().includes('XML')) {
      return exportAsXml(satellites, channels, `${baseName}_edited.${ext}`);
    }
    return exportAsJson(satellites, channels, `${baseName}_edited.${ext}`);
  }

  if (ext === 'xml') return exportAsXml(satellites, channels, `${baseName}_edited.xml`);
  if (ext === 'csv') return exportAsCsv(channels, `${baseName}_edited.csv`);
  if (ext === 'json') return exportAsJson(satellites, channels, `${baseName}_edited.json`);
  if (ext === 'm3u' || ext === 'm3u8') return exportAsM3u(channels, `${baseName}_edited.m3u`);
  if (ext === 'tll') return exportAsLgXml(satellites, channels, `${baseName}_edited.tll`);
  if (ext === 'tv' || ext === 'radio') return exportAsEnigmaBouquet(channels, `${baseName}_edited.${ext}`);
  return exportAsTxt(satellites, channels, `${baseName}_edited.txt`);
}

/**
 * Genuine Format Converter that exports the selected target format without modifying
 * the original uploaded dataset, returning an honest report of converted vs unconverted items.
 */
export function convertAndDownloadDataset(
  dataset: ParsedDataset | null,
  satellites: Satellite[],
  channels: Channel[],
  target: ConvertibleFormat
): ConversionReport {
  const baseName = (dataset?.fileName || 'EditSat_channels').replace(/\.[^.]+$/, '') || 'EditSat_channels';
  const sourceFormat = dataset?.detectedFormat || 'قائمة قنوات في مساحة العمل';
  const missingTp = channels.filter((c) => !c.frequency || c.frequency < 3000).length;
  const warnings: string[] = [];
  let convertedFields: string[] = ['الترتيب', 'الاسم', 'القمر', 'التردد', 'الاستقطاب', 'معدل الترميز', 'النوع'];
  let binaryPatched = false;

  if (missingTp > 0) {
    warnings.push(`${missingTp} قناة بدون تردد مؤكد (سيُصدّر لها 0 للتحقق لاحقاً على الريسيفر).`);
  }

  switch (target) {
    case 'original':
      exportInOriginalFormat(dataset, satellites, channels);
      binaryPatched = Boolean(dataset?.rawBytes && dataset.detectedFormat.includes('ثنائي'));
      if (binaryPatched) {
        warnings.push('تم التعديل الثنائي مع الحفاظ على بنية الملف الأصلي والترميز وتحديث الترتيب والأسماء.');
      } else if (dataset?.rawJsonMeta) {
        convertedFields = [...convertedFields, 'جميع حقول السوفت الأصلية (PIDs / SID / FEC / Headers)'];
      }
      break;
    case 'xml':
      exportAsXml(satellites, channels, `${baseName}_converted.xml`);
      convertedFields = [...convertedFields, 'الجودة', 'الفئة', 'المفضلة', 'القفل', 'SID'];
      break;
    case 'csv':
      exportAsCsv(channels, `${baseName}_converted.csv`);
      convertedFields = [...convertedFields, 'الجودة', 'الفئة', 'المفضلة', 'القفل', 'SID'];
      break;
    case 'txt':
      exportAsTxt(satellites, channels, `${baseName}_converted.txt`);
      warnings.push('صيغة TXT مخصصة للعرض والأرشفة ولا تُمرّر مباشرة للريسيفر.');
      break;
    case 'm3u':
      exportAsM3u(channels, `${baseName}_converted.m3u`);
      warnings.push('ملف M3U يمثل فهرس القنوات المرجعي (بدون روابط بث مباشرة لأن الملف الأصلي من الريسيفر).');
      break;
    case 'json':
      exportAsJson(satellites, channels, `${baseName}_converted.json`);
      convertedFields = [...convertedFields, 'كامل البيانات الوصفية للأقمار والقنوات'];
      break;
    case 'enigma2_tv':
      exportAsEnigmaBouquet(channels, `userbouquet.${baseName}.tv`);
      warnings.push('يجب رفع ملف userbouquet مع ملف lamedb المطابق داخل /etc/enigma2/.');
      break;
    case 'enigma2_lamedb':
      exportAsEnigmaLamedb(satellites, channels, `${baseName}_lamedb`);
      warnings.push('تحقق من مطابقة Namespace مع ملف satellites.xml على جهاز Enigma2.');
      break;
    case 'samsung_xml':
      exportAsSamsungXml(satellites, channels, `${baseName}_samsung.xml`);
      warnings.push('صيغة XML المتوافقة مع الشاشات — لبعض موديلات .scm الثنائية يلزم دمجها بأداة Samsung الأصلية.');
      break;
    case 'lg_xml':
      exportAsLgXml(satellites, channels, `${baseName}_lg.tll`);
      warnings.push('تحقق من تطابق رقم موديل شاشة LG قبل إعادة الاستيراد عبر USB.');
      break;
    case 'lg_json':
      exportAsLgJson(satellites, channels, `${baseName}_lg.json`);
      break;
    case 'sony_sdb_xml':
      exportAsSonySdbXml(satellites, channels, `sdb_${baseName}.xml`);
      warnings.push('ملف sdb.xml يُصدّر مع الحفاظ على اللغة الأصلية والترتيب.');
      break;
  }

  return {
    sourceFormat,
    targetFormat: target,
    exportedCount: channels.length,
    satellitesCount: satellites.length,
    convertedFields,
    unconvertedWarnings: warnings,
    binaryPatched,
  };
}

/**
 * Simple CRC32 checksum helper for binary header inspection.
 */
export function computeCrc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
