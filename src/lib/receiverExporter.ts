import type { BissKeyItem, Channel, EncodingOption, ParsedDataset, Satellite } from '../types';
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
    const out: number[] = [];
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 0x80) out.push(code);
      else if (UNICODE_TO_WIN1256.has(code)) out.push(UNICODE_TO_WIN1256.get(code)!);
      else if (code === 0x0660) out.push(0x30);
      else if (code >= 0x0660 && code <= 0x0669) out.push(0x30 + (code - 0x0660));
      else out.push(0x20);
    }
    return new Uint8Array(out);
  }
  return new TextEncoder().encode(text);
}

function escapeXml(str: string): string {
  return str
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
      return `    <channel order="${ch.order}" sat_id="${satIdx}" sat_name="${escapeXml(ch.satelliteName)}" name="${escapeXml(ch.name)}" freq="${ch.frequency}" sr="${ch.symbolRate}" pol="${ch.polar}" type="${ch.type}" quality="${ch.quality}" category="${escapeXml(ch.category)}" provider="${escapeXml(ch.provider)}" fav="${ch.favorite ? 1 : 0}" lock="${ch.locked ? 1 : 0}" scramble="${ch.scrambled ? 1 : 0}" />`;
    }),
    '  </channels>',
    '</editsat_db>',
  ];
  triggerDownload(new Blob(['\uFEFF' + lines.join('\n')], { type: 'application/xml;charset=utf-8' }), fileName);
}

export function exportAsCsv(channels: Channel[], fileName = 'channels.csv'): void {
  const header = ['Order', 'Name', 'Satellite', 'Frequency', 'Polar', 'SymbolRate', 'Type', 'Quality', 'Category', 'Provider'];
  const rows = channels.map((c) =>
    [c.order, c.name, c.satelliteName, c.frequency, c.polar, c.symbolRate, c.type, c.quality, c.category, c.provider]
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

/**
 * Exports in the ORIGINAL file format & extension whenever possible.
 * For binary receiver files (.bin/.abs/.service/.db), patches ONLY the edited channel names
 * directly into the exact original byte offsets using the original encoding and fixed width.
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

  if (dataset.rawBytes && dataset.detectedFormat.includes('ثنائي')) {
    const patched = new Uint8Array(dataset.rawBytes);
    const enc = dataset.encodingUsed === 'auto' ? 'windows-1256' : dataset.encodingUsed;
    for (const ch of channels) {
      if (ch.byteOffset === undefined || !ch.rawNameMaxBytes) continue;
      if (ch.isDeveloperChannel) continue;
      const encoded = encodeTextToBytes(ch.name, enc);
      const maxLen = ch.rawNameMaxBytes;
      // Clear slot safely with nulls
      for (let i = 0; i < maxLen && ch.byteOffset + i < patched.length; i++) {
        patched[ch.byteOffset + i] = 0;
      }
      const copyLen = Math.min(encoded.length, maxLen - 1);
      for (let i = 0; i < copyLen && ch.byteOffset + i < patched.length; i++) {
        patched[ch.byteOffset + i] = encoded[i];
      }
    }
    const outExt = ext === 'rar' || ext === 'zip' || ext === 'gz' ? 'bin' : ext;
    triggerDownload(
      new Blob([patched], { type: 'application/octet-stream' }),
      `${baseName}_edited.${outExt}`
    );
    return;
  }

  if (ext === 'xml') return exportAsXml(satellites, channels, `${baseName}_edited.xml`);
  if (ext === 'csv') return exportAsCsv(channels, `${baseName}_edited.csv`);
  if (ext === 'json') return exportAsJson(satellites, channels, `${baseName}_edited.json`);
  if (ext === 'm3u' || ext === 'm3u8') return exportAsM3u(channels, `${baseName}_edited.m3u`);
  if (ext === 'tv' || ext === 'radio') return exportAsEnigmaBouquet(channels, `${baseName}_edited.${ext}`);
  return exportAsTxt(satellites, channels, `${baseName}_edited.txt`);
}
