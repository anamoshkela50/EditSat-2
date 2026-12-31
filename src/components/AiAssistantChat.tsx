import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Phone,
  PhoneOff,
  Plus,
  Printer,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type { Channel, ParsedDataset, Satellite } from '../types';
import { parseReceiverBytes } from '../lib/receiverParser';
import { computeCrc32 } from '../lib/receiverExporter';
import { triggerDownload } from '../lib/utils';
import {
  deleteChatThread,
  loadChatState,
  saveThreadMessages,
  setActiveChatThread,
  startNewChatThread,
  subscribeChatState,
  type ChatMessage,
  type ChatThread,
} from '../lib/aiChatStore';

interface AiAssistantChatProps {
  activeDataset: ParsedDataset | null;
  activeSatellites: Satellite[];
  activeChannels: Channel[];
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  compact?: boolean;
}

interface ChatAttachment {
  id: string;
  kind: 'image' | 'document' | 'text' | 'audio';
  name: string;
  mimeType: string;
  size: number;
  data?: string;
  previewUrl?: string;
  text?: string;
}

interface PreviewFileState {
  name: string;
  content: string;
  ext: string;
}

function getMimeForExt(ext: string): { mime: string; addBom: boolean } {
  switch (ext) {
    case 'html':
    case 'htm':
      return { mime: 'text/html;charset=utf-8', addBom: false };
    case 'doc':
      return { mime: 'application/msword;charset=utf-8', addBom: true };
    case 'csv':
      return { mime: 'text/csv;charset=utf-8', addBom: true };
    case 'xml':
      return { mime: 'application/xml;charset=utf-8', addBom: false };
    case 'json':
      return { mime: 'application/json;charset=utf-8', addBom: false };
    case 'svg':
      return { mime: 'image/svg+xml;charset=utf-8', addBom: false };
    case 'm3u':
    case 'm3u8':
      return { mime: 'audio/x-mpegurl;charset=utf-8', addBom: true };
    default:
      return { mime: 'text/plain;charset=utf-8', addBom: true };
  }
}

function downloadGeneratedFile(fileName: string, content: string): void {
  const safeName = fileName.replace(/[\\/:*?"<>|]/g, '_').trim() || 'editsat_file.txt';
  const ext = safeName.includes('.') ? safeName.split('.').pop()!.toLowerCase() : 'txt';
  const { mime, addBom } = getMimeForExt(ext);
  const payload = addBom && !content.startsWith('\uFEFF') ? `\uFEFF${content}` : content;
  triggerDownload(new Blob([payload], { type: mime }), safeName);
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let k = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={k++} className="font-extrabold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={k++}
          dir="ltr"
          className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 font-mono-data text-[12px] inline-block"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={k++}>{token.slice(1, -1)}</em>);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

const CHANNEL_FILE_EXT_RE = /^(xml|json|csv|tsv|m3u|m3u8|txt|sdx|tv|radio)$/i;

const DownloadableFileCard: React.FC<{
  fileName: string;
  content: string;
  streaming?: boolean;
  onPreview: (f: PreviewFileState) => void;
  onOpenInEditor: (fileName: string, content: string) => void;
}> = ({ fileName, content, streaming, onPreview, onOpenInEditor }) => {
  const [copied, setCopied] = useState(false);
  const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : 'txt';
  const canPreview = ext === 'html' || ext === 'htm' || ext === 'doc' || ext === 'svg';
  const looksLikeChannelFile =
    !streaming &&
    CHANNEL_FILE_EXT_RE.test(ext) &&
    /(channel|prog|service|sat|lamedb|#EXTM3U|freq|symbol|tردد|قناة|قمر|mbc|bein|ssc|قرآن|أفلام|رياضة)/i.test(
      `${fileName}\n${content.slice(0, 2000)}`
    );
  const sizeKb = Math.max(0.1, new Blob([content]).size / 1024).toFixed(1);
  const svgUrl =
    ext === 'svg' && !streaming
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`
      : null;

  return (
    <div className="my-2 rounded-xl border border-[var(--sat-primary)]/35 bg-[var(--sat-surface)] p-3 space-y-2.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] flex items-center justify-center shrink-0">
            {ext === 'svg' ? <ImageIcon className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div dir="ltr" className="text-xs font-extrabold truncate text-right text-[var(--sat-ink)]">
              {fileName}
            </div>
            <div className="text-[10px] text-[var(--sat-ink-muted)] tabular-nums">
              {streaming ? 'جارٍ تجهيز الملف...' : `${ext.toUpperCase()} · ${sizeKb} ك.ب`}
            </div>
          </div>
        </div>
        {streaming && <Loader2 className="w-4 h-4 animate-spin text-[var(--sat-primary)] shrink-0" />}
      </div>

      {svgUrl && (
        <div className="rounded-lg border border-[var(--sat-line)] bg-white p-2 flex items-center justify-center max-h-48 overflow-hidden">
          <img src={svgUrl} alt={fileName} className="max-h-44 object-contain" />
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {looksLikeChannelFile && (
          <button
            type="button"
            onClick={() => onOpenInEditor(fileName, content)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold whitespace-nowrap cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>فتح في المحرر</span>
          </button>
        )}
        <button
          type="button"
          disabled={streaming}
          onClick={() => downloadGeneratedFile(fileName, content)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--sat-primary)] text-white text-[11px] font-bold whitespace-nowrap disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>تحميل</span>
        </button>
        {canPreview && (
          <button
            type="button"
            disabled={streaming}
            onClick={() => onPreview({ name: fileName, content, ext })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-[11px] font-bold text-[var(--sat-ink)] whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{ext === 'svg' ? 'تكبير' : 'معاينة'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(content).catch(() => {});
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1400);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--sat-line)] text-[11px] font-semibold text-[var(--sat-ink-muted)] hover:text-[var(--sat-ink)] whitespace-nowrap cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'تم' : 'نسخ'}</span>
        </button>
      </div>
    </div>
  );
};

const CodeBlock: React.FC<{ lang: string; code: string }> = ({ lang, code }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div dir="ltr" className="my-2 rounded-xl overflow-hidden border border-[var(--sat-line)] bg-[#0f172a] text-slate-100 text-left">
      <div className="flex items-center justify-between px-3 py-1.5 bg-white/5 text-[11px] text-slate-300">
        <span className="font-mono-data uppercase">{lang || 'text'}</span>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(code).catch(() => {});
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1400);
          }}
          className="inline-flex items-center gap-1 hover:text-white cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'تم' : 'نسخ'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[12px] leading-relaxed font-mono-data">
        <code>{code}</code>
      </pre>
    </div>
  );
};

const MarkdownContent: React.FC<{
  text: string;
  streaming?: boolean;
  onPreviewFile: (f: PreviewFileState) => void;
  onOpenInEditor: (fileName: string, content: string) => void;
}> = ({ text, streaming, onPreviewFile, onOpenInEditor }) => {
  // Handle both complete ```...``` blocks and an unclosed trailing ```file:... block while streaming
  const parts: Array<{ type: 'text' | 'code' | 'file'; lang?: string; fileName?: string; content: string; incomplete?: boolean }> = [];
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf('```', cursor);
    if (start === -1) {
      parts.push({ type: 'text', content: text.slice(cursor) });
      break;
    }
    if (start > cursor) {
      parts.push({ type: 'text', content: text.slice(cursor, start) });
    }
    const end = text.indexOf('```', start + 3);
    const rawBlock = end === -1 ? text.slice(start + 3) : text.slice(start + 3, end);
    const nl = rawBlock.indexOf('\n');
    const header = nl >= 0 ? rawBlock.slice(0, nl).trim() : rawBlock.trim();
    const body = nl >= 0 ? rawBlock.slice(nl + 1) : '';
    if (/^file:/i.test(header)) {
      const fileName = header.replace(/^file:/i, '').trim() || 'file.txt';
      parts.push({ type: 'file', fileName, content: body.replace(/\n$/, ''), incomplete: end === -1 });
    } else {
      parts.push({ type: 'code', lang: header, content: body.trimEnd(), incomplete: end === -1 });
    }
    if (end === -1) break;
    cursor = end + 3;
  }

  return (
    <div className="space-y-2 text-sm leading-relaxed break-words">
      {parts.map((part, idx) => {
        if (part.type === 'file') {
          return (
            <DownloadableFileCard
              key={idx}
              fileName={part.fileName || 'file.txt'}
              content={part.content}
              streaming={Boolean(part.incomplete && streaming)}
              onPreview={onPreviewFile}
              onOpenInEditor={onOpenInEditor}
            />
          );
        }
        if (part.type === 'code') {
          return <CodeBlock key={idx} lang={part.lang || ''} code={part.content} />;
        }

        const lines = part.content.split('\n');
        const nodes: React.ReactNode[] = [];
        let listItems: React.ReactNode[] = [];
        let listOrdered = false;
        let tableRows: string[][] = [];

        const flushList = (key: string) => {
          if (listItems.length === 0) return;
          if (listOrdered) {
            nodes.push(
              <ol key={key} className="list-decimal pr-5 space-y-1">
                {listItems}
              </ol>
            );
          } else {
            nodes.push(
              <ul key={key} className="list-disc pr-5 space-y-1">
                {listItems}
              </ul>
            );
          }
          listItems = [];
        };

        const flushTable = (key: string) => {
          if (tableRows.length === 0) return;
          const head = tableRows[0];
          const body = tableRows.slice(1).filter((r) => !r.every((c) => /^[-:\s]+$/.test(c)));
          nodes.push(
            <div key={key} className="overflow-x-auto my-1.5 rounded-lg border border-[var(--sat-line)]">
              <table className="w-full text-xs">
                <thead className="bg-black/5 dark:bg-white/5">
                  <tr>
                    {head.map((cell, ci) => (
                      <th key={ci} className="px-2.5 py-1.5 font-extrabold text-right whitespace-nowrap">
                        {renderInlineMarkdown(cell)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {body.map((row, ri) => (
                    <tr key={ri} className="border-t border-[var(--sat-line)]">
                      {row.map((cell, ci) => (
                        <td key={ci} className="px-2.5 py-1.5 text-right">
                          {renderInlineMarkdown(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
          tableRows = [];
        };

        lines.forEach((rawLine, li) => {
          const line = rawLine.trim();
          if (!line) {
            flushList(`l-${idx}-${li}`);
            flushTable(`t-${idx}-${li}`);
            return;
          }
          if (line.startsWith('|') && line.endsWith('|')) {
            flushList(`l-${idx}-${li}`);
            const cells = line.slice(1, -1).split('|').map((c) => c.trim());
            tableRows.push(cells);
            return;
          }
          flushTable(`t-${idx}-${li}`);

          const heading = line.match(/^(#{1,3})\s+(.+)$/);
          if (heading) {
            flushList(`l-${idx}-${li}`);
            nodes.push(
              <div key={`h-${idx}-${li}`} className="font-extrabold text-[15px] pt-1">
                {renderInlineMarkdown(heading[2])}
              </div>
            );
            return;
          }
          const bullet = line.match(/^[-*•]\s+(.+)$/);
          if (bullet) {
            if (listItems.length > 0 && listOrdered) flushList(`l-${idx}-${li}`);
            listOrdered = false;
            listItems.push(<li key={li}>{renderInlineMarkdown(bullet[1])}</li>);
            return;
          }
          const ordered = line.match(/^\d+[.)]\s+(.+)$/);
          if (ordered) {
            if (listItems.length > 0 && !listOrdered) flushList(`l-${idx}-${li}`);
            listOrdered = true;
            listItems.push(<li key={li}>{renderInlineMarkdown(ordered[1])}</li>);
            return;
          }
          flushList(`l-${idx}-${li}`);
          nodes.push(<p key={`p-${idx}-${li}`}>{renderInlineMarkdown(rawLine)}</p>);
        });
        flushList(`l-${idx}-end`);
        flushTable(`t-${idx}-end`);
        return <React.Fragment key={idx}>{nodes}</React.Fragment>;
      })}
    </div>
  );
};

function fileToBase64(file: File): Promise<{ data: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      resolve({ data: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl, dataUrl });
    };
    reader.onerror = () => reject(new Error('تعذّرت قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

function decodeTextSmart(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1256', { fatal: false }).decode(bytes);
  }
}

export const AiAssistantChat: React.FC<AiAssistantChatProps> = ({
  activeDataset,
  activeSatellites,
  activeChannels,
  notify,
  compact = false,
}) => {
  const [threads, setThreads] = useState<ChatThread[]>(() => loadChatState().threads);
  const [activeId, setActiveId] = useState<string>(() => loadChatState().activeId);
  const [showHistory, setShowHistory] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [mode, setMode] = useState<'fast' | 'smart'>('fast');
function detectInlineVoicePref(text: string): { lang?: 'ar-eg' | 'ar-msa' | 'en'; voice?: 'male' | 'female' } {
  const t = text.trim();
  if (!t) return {};
  const out: { lang?: 'ar-eg' | 'ar-msa' | 'en'; voice?: 'male' | 'female' } = {};
  const wantsVoiceSwitch =
    /(صوت|تكلم|اتكلم|احكي|رد|غير|خلّي|خلي|switch|speak|voice|change|talk|accent|لهج|لغ)/i.test(t) ||
    t.length <= 28;
  if (wantsVoiceSwitch) {
    if (/(راجل|رجل|شاب|شب|ولد|ذكر|رجالي|رجولي|صوت\s*أب|صوت\s*ولد|male|man|guy|boy|masculine)/i.test(t)) {
      out.voice = 'male';
    } else if (/(بنت|ست|أنثى|انثى|امرأة|امراه|سيدة|سيده|نسائي|حريمي|female|woman|girl|lady|feminine)/i.test(t)) {
      out.voice = 'female';
    }
    if (/(إنجليزي|انجليزي|انقلش|انجلش|english|\ben\b)/i.test(t)) {
      out.lang = 'en';
    } else if (/(فصحى|فصحي|العربية\s*الفصحى|لغة\s*عربية\s*فصحى|fusha|msa|formal\s*arabic)/i.test(t)) {
      out.lang = 'ar-msa';
    } else if (/(مصري|المصري|مصريه|مصرية|عامي|عامية|عاميه|بالبلدي|egyptian|masri)/i.test(t)) {
      out.lang = 'ar-eg';
    }
  }
  return out;
}

const SET_TAG_RE = /\[\[SET:(\{[\s\S]*?\})\]\]/gi;
const PARTIAL_SET_TAG_RE = /\[\[SET:[^\]]*$/i;

function extractAndStripSettings(rawText: string): {
  cleanText: string;
  lang?: 'ar-eg' | 'ar-msa' | 'en';
  voice?: 'male' | 'female';
} {
  let lang: 'ar-eg' | 'ar-msa' | 'en' | undefined;
  let voice: 'male' | 'female' | undefined;
  const cleanText = rawText
    .replace(SET_TAG_RE, (_m, jsonStr) => {
      try {
        const parsed = JSON.parse(String(jsonStr)) as { lang?: string; voice?: string };
        if (parsed.lang === 'ar-eg' || parsed.lang === 'ar-msa' || parsed.lang === 'en') {
          lang = parsed.lang;
        }
        if (parsed.voice === 'male' || parsed.voice === 'female') {
          voice = parsed.voice;
        }
      } catch {
        // ignore malformed control tag
      }
      return '';
    })
    .replace(PARTIAL_SET_TAG_RE, '')
    .trimEnd();
  return { cleanText, lang, voice };
}

  const [replyLang, setReplyLang] = useState<'ar-eg' | 'ar-msa' | 'en'>(() => {
    try {
      const saved = localStorage.getItem('editsat_ai_reply_lang_v1');
      if (saved === 'ar-msa' || saved === 'en' || saved === 'ar-eg') return saved;
    } catch {
      // ignore storage errors
    }
    return 'ar-eg';
  });
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>(() => {
    try {
      const saved = localStorage.getItem('editsat_ai_voice_gender_v1');
      if (saved === 'male' || saved === 'female') return saved;
    } catch {
      // ignore storage errors
    }
    return 'female';
  });
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [previewFile, setPreviewFile] = useState<PreviewFileState | null>(null);

  const changeReplyLang = (next: 'ar-eg' | 'ar-msa' | 'en') => {
    setReplyLang(next);
    try {
      localStorage.setItem('editsat_ai_reply_lang_v1', next);
    } catch {
      // ignore storage errors
    }
  };

  const changeVoiceGender = (next: 'female' | 'male') => {
    setVoiceGender(next);
    try {
      localStorage.setItem('editsat_ai_voice_gender_v1', next);
    } catch {
      // ignore storage errors
    }
  };

  // Voice Note Recording + Natural TTS Playback + Hands-Free Voice Conversation State
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const [ttsLoadingIdx, setTtsLoadingIdx] = useState<number | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [voicePhase, setVoicePhase] = useState<'listening' | 'thinking' | 'speaking' | 'idle'>('idle');
  const [voiceCaption, setVoiceCaption] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordCancelRef = useRef(false);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const speechRecRef = useRef<any>(null);
  const voiceCallActiveRef = useRef(false);
  const voiceCallSendFnRef = useRef<((text: string, audioAtt?: ChatAttachment) => void) | null>(null);
  const speechGenRef = useRef(0);
  const isSendingRef = useRef(false);
  const voiceRestartTimerRef = useRef<number | null>(null);
  const voiceSilenceTimerRef = useRef<number | null>(null);
  const voicePhaseRef = useRef<'listening' | 'thinking' | 'speaking' | 'idle'>('idle');
  voicePhaseRef.current = voicePhase;
  const [voiceFallbackRec, setVoiceFallbackRec] = useState(false);

  const openGeneratedFileInEditor = (fileName: string, content: string) => {
    try {
      const encoder = new TextEncoder();
      const bytes = encoder.encode(content);
      const parsed = parseReceiverBytes(fileName, bytes, {
        profile: 'auto',
        encoding: 'utf-8',
        developerName: 'EditSat',
        developerChannelName: '',
        autoAddDevChannel: false,
        preserveOriginalStrictly: true,
      });
      if (parsed.channels.length === 0) {
        notify('لم يتم العثور على قنوات صالحة داخل هذا الملف.', 'error');
        return;
      }
      window.dispatchEvent(new CustomEvent('editsat:load-dataset', { detail: parsed }));
    } catch {
      notify('تعذّر تحويل الملف إلى المحرر.', 'error');
    }
  };

  const activeThread = threads.find((t) => t.id === activeId) || threads[0];
  const messages = activeThread?.messages || [];

  // Keep synced across AI Tab <-> Floating Messenger Bubble <-> Browser tabs
  useEffect(() => {
    const sync = () => {
      const next = loadChatState();
      setThreads(next.threads);
      setActiveId(next.activeId);
    };
    return subscribeChatState(sync);
  }, []);

  useEffect(() => {
    if (scrollBoxRef.current) {
      scrollBoxRef.current.scrollTop = scrollBoxRef.current.scrollHeight;
    }
  }, [messages.length, chatLoading]);

  const updateMessagesPersisted = (threadId: string, nextMessages: ChatMessage[], persist = true) => {
    saveThreadMessages(threadId, nextMessages, { persist });
  };

  const ingestFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const added: ChatAttachment[] = [];
    for (const file of incoming) {
      if (attachments.length + added.length >= 6) {
        notify('الحد الأقصى 6 مرفقات في الرسالة الواحدة.', 'info');
        break;
      }
      if (file.size > 15 * 1024 * 1024) {
        notify(`حجم "${file.name}" أكبر من 15 ميجابايت.`, 'error');
        continue;
      }

      const lower = file.name.toLowerCase();
      const id = `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lower)) {
        try {
          const { data, dataUrl } = await fileToBase64(file);
          added.push({
            id,
            kind: 'image',
            name: file.name || 'image.png',
            mimeType: file.type || 'image/jpeg',
            size: file.size,
            data,
            previewUrl: dataUrl,
          });
        } catch {
          notify(`تعذرت قراءة الصورة: ${file.name}`, 'error');
        }
        continue;
      }

      if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
        try {
          const { data } = await fileToBase64(file);
          added.push({
            id,
            kind: 'document',
            name: file.name,
            mimeType: 'application/pdf',
            size: file.size,
            data,
          });
        } catch {
          notify(`تعذرت قراءة ملف PDF: ${file.name}`, 'error');
        }
        continue;
      }

      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        const isBinaryExt = /\.(bin|db|abs|service|svc|chl|chlist|rom|img|udf|scm|tll)$/i.test(lower);
        let textContent = '';

        if (isBinaryExt) {
          const crc = computeCrc32(buf);
          const headHex = Array.from(buf.subarray(0, 48))
            .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
            .join(' ');
          const parsed = parseReceiverBytes(file.name, buf, {
            profile: 'auto',
            encoding: 'auto',
            developerName: 'EditSat',
            developerChannelName: '',
            autoAddDevChannel: false,
            preserveOriginalStrictly: true,
          });
          const satSample = parsed.satellites.slice(0, 25).map((s) => `${s.name}${s.position ? ` (${s.position})` : ''}`).join('، ');
          const chSample = parsed.channels
            .slice(0, 120)
            .map((c) => `${c.order}. ${c.name} [${c.satelliteName}] ${c.frequency > 0 ? `${c.frequency}/${c.polar}/${c.symbolRate}` : ''}`)
            .join('\n');
          textContent = [
            `نوع الملف: ${parsed.detectedFormat}`,
            `الحجم: ${buf.length.toLocaleString()} بايت`,
            `الترميز المكتشف: ${parsed.encodingUsed}`,
            `CRC32: ${crc}`,
            `Header Hex: ${headHex}`,
            `الأقمار المكتشفة (${parsed.satellites.length}): ${satSample || 'غير محدد'}`,
            `القنوات المكتشفة (${parsed.channels.length}):`,
            chSample || '(لم يتم استخراج جدول قنوات نصي واضح)',
          ].join('\n');
        } else {
          textContent = decodeTextSmart(buf).slice(0, 32000);
        }

        added.push({
          id,
          kind: 'text',
          name: file.name,
          mimeType: file.type || 'text/plain',
          size: file.size,
          text: textContent,
        });
      } catch {
        notify(`تعذرت قراءة الملف: ${file.name}`, 'error');
      }
    }

    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added].slice(0, 6));
      notify(`تم إرفاق ${added.length} ملف.`, 'success');
    }
  };

  const pauseSpeechRec = () => {
    if (voiceRestartTimerRef.current !== null) {
      window.clearTimeout(voiceRestartTimerRef.current);
      voiceRestartTimerRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.onstart = null;
        speechRecRef.current.onresult = null;
        speechRecRef.current.onerror = null;
        speechRecRef.current.onend = null;
        speechRecRef.current.abort?.();
        speechRecRef.current.stop?.();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
  };

  const stopAllSpeech = () => {
    // Bump generation token so any in-flight TTS fetch or play() promise cancels immediately
    speechGenRef.current += 1;
    if (audioPlayerRef.current) {
      try {
        audioPlayerRef.current.onended = null;
        audioPlayerRef.current.onerror = null;
        audioPlayerRef.current.pause();
        audioPlayerRef.current.src = '';
      } catch {
        // ignore
      }
      audioPlayerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setSpeakingIdx(null);
    setTtsLoadingIdx(null);
  };

  const speakWithBrowserFallback = (
    text: string,
    myGen: number,
    onEnd?: () => void,
    overrideLang?: 'ar-eg' | 'ar-msa' | 'en',
    overrideGender?: 'female' | 'male'
  ) => {
    if (myGen !== speechGenRef.current) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      return;
    }
    const effLang = overrideLang || replyLang;
    const effGender = overrideGender || voiceGender;
    let finished = false;
    const doneOnce = () => {
      if (finished || myGen !== speechGenRef.current) return;
      finished = true;
      setSpeakingIdx(null);
      onEnd?.();
    };
    try {
      window.speechSynthesis.cancel();
      const cleaned = text
        .replace(/\[\[SET:\{[\s\S]*?\}\]\]/gi, '')
        .replace(/```[\s\S]*?```/g, ' تم تجهيز الملف للتحميل. ')
        .replace(/[#*_`>|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) {
        doneOnce();
        return;
      }
      const utter = new SpeechSynthesisUtterance(cleaned);
      const targetLang = effLang === 'en' ? 'en-US' : effLang === 'ar-msa' ? 'ar-SA' : 'ar-EG';
      utter.lang = targetLang;
      utter.rate = effLang === 'en' ? 1.0 : 1.03;
      utter.pitch = effGender === 'male' ? 0.84 : 1.08;
      const voices = window.speechSynthesis.getVoices();
      const maleRe = /(male|man|daniel|david|mark|george|tarik|majed|omar|hamed|maged|shakir|ahmed|hamdan|bassel|naayf|rami|fahed|zayed|moaz|yousef|karim|charon|fenrir|puck)/i;
      const femaleRe = /(female|woman|zira|samantha|victoria|karen|salma|laila|mariam|fatima|noura|rana|amira|sana|zariyah|hoda|amina|dalia|kore|zephyr)/i;
      const genderRe = effGender === 'male' ? maleRe : femaleRe;
      const langPool =
        effLang === 'en'
          ? voices.filter((v) => /^en/i.test(v.lang))
          : voices.filter((v) => /^ar/i.test(v.lang));
      const matchedVoice =
        (effLang === 'ar-eg'
          ? langPool.find((v) => /ar-EG/i.test(v.lang) && genderRe.test(v.name)) ||
            langPool.find((v) => genderRe.test(v.name)) ||
            langPool.find((v) => /ar-EG/i.test(v.lang)) ||
            langPool.find((v) => /ar-SA/i.test(v.lang))
          : effLang === 'ar-msa'
          ? langPool.find((v) => /ar-SA/i.test(v.lang) && genderRe.test(v.name)) ||
            langPool.find((v) => genderRe.test(v.name)) ||
            langPool.find((v) => /ar-SA/i.test(v.lang))
          : langPool.find((v) => /en-US/i.test(v.lang) && genderRe.test(v.name)) ||
            langPool.find((v) => genderRe.test(v.name)) ||
            langPool.find((v) => /en-US/i.test(v.lang))) || langPool[0];
      if (matchedVoice) utter.voice = matchedVoice;
      utter.onend = doneOnce;
      utter.onerror = doneOnce;
      window.speechSynthesis.speak(utter);
    } catch {
      doneOnce();
    }
  };

  const speakText = async (
    text: string,
    msgIdx: number | null = null,
    onEnd?: () => void,
    overrideLang?: 'ar-eg' | 'ar-msa' | 'en',
    overrideGender?: 'female' | 'male'
  ) => {
    // Pause live mic strictly BEFORE speaking so AI never hears its own voice and replies twice
    pauseSpeechRec();
    stopAllSpeech();
    const myGen = speechGenRef.current;
    const effLang = overrideLang || replyLang;
    const effGender = overrideGender || voiceGender;
    const cleanSpeechText = extractAndStripSettings(text).cleanText;

    let finished = false;
    const finishOnce = () => {
      if (finished || myGen !== speechGenRef.current) return;
      finished = true;
      if (audioPlayerRef.current) {
        audioPlayerRef.current.onended = null;
        audioPlayerRef.current.onerror = null;
        audioPlayerRef.current = null;
      }
      setSpeakingIdx(null);
      setTtsLoadingIdx(null);
      onEnd?.();
    };

    const isFastCall = voiceCallActiveRef.current;
    if (msgIdx !== null) setTtsLoadingIdx(msgIdx);
    const ttsAbort = new AbortController();
    const ttsTimer = isFastCall
      ? window.setTimeout(() => ttsAbort.abort(), 3400)
      : null;

    try {
      const res = await fetch('/api/ai/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ttsAbort.signal,
        body: JSON.stringify({
          text: cleanSpeechText,
          gender: effGender,
          fast: isFastCall,
          lang: effLang,
        }),
      });
      if (ttsTimer !== null) window.clearTimeout(ttsTimer);
      if (myGen !== speechGenRef.current) return;
      if (!res.ok) throw new Error('tts_unavailable');
      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (myGen !== speechGenRef.current) return;
      if (!data.audioBase64) throw new Error('tts_empty');
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioPlayerRef.current = audio;
      if (msgIdx !== null) {
        setTtsLoadingIdx(null);
        setSpeakingIdx(msgIdx);
      }
      audio.onended = finishOnce;
      audio.onerror = () => {
        if (myGen !== speechGenRef.current) return;
        if (audioPlayerRef.current === audio) audioPlayerRef.current = null;
        speakWithBrowserFallback(cleanSpeechText, myGen, finishOnce, effLang, effGender);
      };
      await audio.play();
    } catch {
      if (ttsTimer !== null) window.clearTimeout(ttsTimer);
      if (myGen !== speechGenRef.current) return;
      if (msgIdx !== null) {
        setTtsLoadingIdx(null);
        setSpeakingIdx(msgIdx);
      }
      // Instant zero-latency speech fallback matched to dialect & gender
      speakWithBrowserFallback(cleanSpeechText, myGen, finishOnce, effLang, effGender);
    }
  };

  const cleanupMediaRecorder = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    setIsRecording(false);
    setRecordSeconds(0);
  };

  const startVoiceRecording = async () => {
    if (isRecording || chatLoading) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      notify('المتصفح لا يدعم تسجيل الصوت على هذا الجهاز.', 'error');
      return;
    }
    stopAllSpeech();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recordChunksRef.current = [];
      recordCancelRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const canceled = recordCancelRef.current;
        const mimeType = recorder.mimeType || preferredMime || 'audio/webm';
        const chunks = [...recordChunksRef.current];
        cleanupMediaRecorder();
        if (canceled || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
        if (blob.size < 400) return;
        const dataUrl = await new Promise<string>((resolve) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result || ''));
          r.readAsDataURL(blob);
        });
        const comma = dataUrl.indexOf(',');
        const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
        const audioAtt: ChatAttachment = {
          id: `aud_${Date.now()}`,
          kind: 'audio',
          name: `تسجيل صوتي (${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })})`,
          mimeType: mimeType.split(';')[0],
          size: blob.size,
          data: base64,
          previewUrl: URL.createObjectURL(blob),
        };
        if (voiceCallActiveRef.current) {
          voiceCallSendFnRef.current?.('', audioAtt);
        } else {
          runChat('', [audioAtt], messages);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      cleanupMediaRecorder();
      notify('اسمح بالوصول للميكروفون لتسجيل الرسالة الصوتية.', 'error');
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    recordCancelRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      cleanupMediaRecorder();
    }
  };

  const clearVoiceTimers = () => {
    if (voiceRestartTimerRef.current !== null) {
      window.clearTimeout(voiceRestartTimerRef.current);
      voiceRestartTimerRef.current = null;
    }
    if (voiceSilenceTimerRef.current !== null) {
      window.clearTimeout(voiceSilenceTimerRef.current);
      voiceSilenceTimerRef.current = null;
    }
  };

  const stopVoiceCall = () => {
    voiceCallActiveRef.current = false;
    setVoiceCallOpen(false);
    setVoiceFallbackRec(false);
    setVoicePhase('idle');
    setVoiceCaption('');
    clearVoiceTimers();
    pauseSpeechRec();
    if (isRecording) stopVoiceRecording(true);
    stopAllSpeech();
  };

  const scheduleNextListeningTurn = (delayMs = 320) => {
    if (!voiceCallActiveRef.current) return;
    if (voiceRestartTimerRef.current !== null) window.clearTimeout(voiceRestartTimerRef.current);
    voiceRestartTimerRef.current = window.setTimeout(() => {
      voiceRestartTimerRef.current = null;
      if (
        voiceCallActiveRef.current &&
        !isSendingRef.current &&
        voicePhaseRef.current !== 'thinking' &&
        voicePhaseRef.current !== 'speaking'
      ) {
        startListeningTurn();
      }
    }, delayMs);
  };

  const startListeningTurn = () => {
    if (!voiceCallActiveRef.current || isSendingRef.current) return;
    clearVoiceTimers();
    pauseSpeechRec();
    stopAllSpeech();
    const SpeechRec =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRec) {
      setVoiceFallbackRec(true);
      setVoicePhase('idle');
      setVoiceCaption('اضغط الدائرة وتحدث وسأرد عليك فوراً بالصوت');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = replyLang === 'en' ? 'en-US' : replyLang === 'ar-msa' ? 'ar-SA' : 'ar-EG';
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      let finalTranscript = '';
      let latestTranscript = '';
      let fatalError = false;
      let submitted = false;

      const submitSpoken = (raw: string) => {
        const spoken = raw.trim();
        if (submitted || spoken.length < 2 || isSendingRef.current || !voiceCallActiveRef.current) return;
        submitted = true;
        clearVoiceTimers();
        try {
          rec.onend = null;
          rec.stop();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
        setVoicePhase('thinking');
        voiceCallSendFnRef.current?.(spoken);
      };

      rec.onstart = () => {
        if (!voiceCallActiveRef.current || speechRecRef.current !== rec) return;
        setVoiceFallbackRec(false);
        setVoicePhase('listening');
        setVoiceCaption('أسمعك... تكلّم مباشرة');
      };
      rec.onresult = (event: any) => {
        if (!voiceCallActiveRef.current || speechRecRef.current !== rec) return;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalTranscript += ' ' + piece;
          else interim += piece;
        }
        const shown = (finalTranscript + ' ' + interim).trim();
        if (shown) {
          latestTranscript = shown;
          setVoiceCaption(shown);
          // Auto-send after 1.1s of natural pause for fast live voice replies!
          if (voiceSilenceTimerRef.current !== null) window.clearTimeout(voiceSilenceTimerRef.current);
          voiceSilenceTimerRef.current = window.setTimeout(() => {
            submitSpoken(finalTranscript.trim() || latestTranscript);
          }, 1100);
        }
      };
      rec.onerror = (ev: any) => {
        if (!voiceCallActiveRef.current || speechRecRef.current !== rec) return;
        const code = String(ev?.error || '');
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture' || code === 'network') {
          fatalError = true;
          clearVoiceTimers();
          setVoiceFallbackRec(true);
          setVoicePhase('idle');
          setVoiceCaption('اضغط الدائرة لتسجيل صوتك وسأرد عليك فوراً');
        }
      };
      rec.onend = () => {
        if (!voiceCallActiveRef.current || speechRecRef.current !== rec) return;
        speechRecRef.current = null;
        clearVoiceTimers();
        if (fatalError) return;
        // CRITICAL FIX: fall back to interim latestTranscript so Chrome mobile never drops Arabic speech!
        const spoken = (finalTranscript.trim() || latestTranscript.trim());
        if (!submitted && spoken.length >= 2 && !isSendingRef.current) {
          submitSpoken(spoken);
        } else if (!isSendingRef.current) {
          scheduleNextListeningTurn(280);
        }
      };
      speechRecRef.current = rec;
      rec.start();
    } catch {
      setVoiceFallbackRec(true);
      setVoicePhase('idle');
      setVoiceCaption('اضغط الدائرة لتسجيل صوتك وسأرد عليك فوراً');
    }
  };

  const startVoiceCall = () => {
    stopAllSpeech();
    // Unlock browser audio playback inside the direct user tap gesture (needed on Android/iOS Chrome)
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.resume?.();
        const empty = new SpeechSynthesisUtterance('');
        empty.volume = 0;
        window.speechSynthesis.speak(empty);
      }
      const silentAudio = new Audio('data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA');
      silentAudio.play().catch(() => {});
    } catch {
      // ignore unlock errors
    }
    voiceCallActiveRef.current = true;
    setVoiceCallOpen(true);
    setVoiceFallbackRec(false);
    setVoicePhase('listening');
    setVoiceCaption('أسمعك... تكلّم مباشرة');
    startListeningTurn();
  };

  useEffect(() => {
    return () => {
      voiceCallActiveRef.current = false;
      pauseSpeechRec();
      cleanupMediaRecorder();
      stopAllSpeech();
    };
  }, []);

  const stopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    isSendingRef.current = false;
    setChatLoading(false);
  };

  const runChat = async (
    questionText: string,
    atts: ChatAttachment[],
    baseMessages: ChatMessage[],
    forceVoiceMode = false
  ) => {
    const q = questionText.trim();
    if (!q && atts.length === 0) return;

    // Single-flight guard: cancel any previous in-flight request/audio so AI never replies or speaks twice!
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    stopAllSpeech();
    pauseSpeechRec();
    isSendingRef.current = true;

    const targetThreadId = activeThread?.id || startNewChatThread().id;
    const isVoiceReply = forceVoiceMode || voiceCallActiveRef.current || autoSpeak || atts.some((a) => a.kind === 'audio');

    // Immediately detect dialect / voice gender requests typed or spoken by the user
    const inlinePref = detectInlineVoicePref(q);
    let effectiveLang: 'ar-eg' | 'ar-msa' | 'en' = inlinePref.lang || replyLang;
    let effectiveGender: 'female' | 'male' = inlinePref.voice || voiceGender;
    if (inlinePref.lang && inlinePref.lang !== replyLang) changeReplyLang(inlinePref.lang);
    if (inlinePref.voice && inlinePref.voice !== voiceGender) changeVoiceGender(inlinePref.voice);

    const userMsg: ChatMessage = {
      role: 'user',
      text: q || (atts.some((a) => a.kind === 'audio') ? '🎤 رسالة صوتية' : atts.length === 1 ? `مرفق: ${atts[0].name}` : `تم إرفاق ${atts.length} ملفات`),
      attachments: atts.map((a) => ({ kind: a.kind, name: a.name, previewUrl: a.previewUrl })),
      createdAt: Date.now(),
    };

    const nextHist: ChatMessage[] = [...baseMessages, userMsg];
    const assistantIndex = nextHist.length;
    const withPlaceholder: ChatMessage[] = [...nextHist, { role: 'assistant', text: '', createdAt: Date.now() }];
    updateMessagesPersisted(targetThreadId, withPlaceholder);
    setChatLoading(true);
    if (voiceCallActiveRef.current) {
      setVoicePhase('thinking');
      setVoiceCaption('جاري تحضير الرد...');
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let finalAssistantText = '';

    try {
      const ctx = activeDataset
        ? `${activeDataset.fileName} (${activeChannels.length} قناة · ${activeSatellites.length} قمر)`
        : '';

      const res = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          question: q,
          mode,
          replyLang: effectiveLang,
          voiceGender: effectiveGender,
          voiceMode: Boolean(voiceCallActiveRef.current),
          history: nextHist.slice(voiceCallActiveRef.current ? -4 : -6).map((m) => ({
            role: m.role,
            text: m.text.slice(0, voiceCallActiveRef.current ? 450 : 950),
          })),
          context: ctx,
          stream: true,
          attachments: atts.map((a) => ({
            kind: a.kind,
            name: a.name,
            mimeType: a.mimeType,
            data: a.data,
            text: a.text,
          })),
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'تعذر الرد حالياً.');
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const data = await res.json();
        const parsed = extractAndStripSettings(String(data.reply || ''));
        if (parsed.lang) {
          effectiveLang = parsed.lang;
          changeReplyLang(parsed.lang);
        }
        if (parsed.voice) {
          effectiveGender = parsed.voice;
          changeVoiceGender(parsed.voice);
        }
        finalAssistantText = parsed.cleanText;
        const finalMsgs = withPlaceholder.map((m, i) =>
          i === assistantIndex ? { ...m, text: finalAssistantText } : m
        );
        updateMessagesPersisted(targetThreadId, finalMsgs, true);
      } else {
        const decoder = new TextDecoder();
        let buffer = '';
        let fullText = '';
        let lastFlush = 0;

        const consumeLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) return;
          const raw = trimmed.slice(5).trim();
          if (!raw) return;
          try {
            const payload = JSON.parse(raw) as { delta?: string; error?: string; done?: boolean };
            if (payload.error && !fullText) {
              fullText = payload.error;
            } else if (payload.delta) {
              fullText += payload.delta;
            }
          } catch {
            // incomplete JSON chunk; ignored until next line
          }
        };

        const flushText = (persist = false) => {
          const now = Date.now();
          if (!persist && now - lastFlush < 60) return;
          lastFlush = now;
          const parsed = extractAndStripSettings(fullText);
          if (persist) {
            if (parsed.lang) {
              effectiveLang = parsed.lang;
              changeReplyLang(parsed.lang);
            }
            if (parsed.voice) {
              effectiveGender = parsed.voice;
              changeVoiceGender(parsed.voice);
            }
          }
          const updated = withPlaceholder.map((m, i) =>
            i === assistantIndex ? { ...m, text: parsed.cleanText } : m
          );
          updateMessagesPersisted(targetThreadId, updated, persist);
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            consumeLine(line);
          }
          flushText(false);
        }
        // Always flush trailing UTF-8 bytes & final SSE line and persist ONCE cleanly!
        buffer += decoder.decode();
        if (buffer.trim()) {
          for (const line of buffer.split('\n')) {
            consumeLine(line);
          }
        }
        flushText(true);
        const parsedFinal = extractAndStripSettings(fullText);
        if (parsedFinal.lang) {
          effectiveLang = parsedFinal.lang;
          changeReplyLang(parsedFinal.lang);
        }
        if (parsedFinal.voice) {
          effectiveGender = parsedFinal.voice;
          changeVoiceGender(parsedFinal.voice);
        }
        finalAssistantText = parsedFinal.cleanText;
      }

      if (finalAssistantText && isVoiceReply && abortRef.current === ctrl) {
        if (voiceCallActiveRef.current) {
          setVoicePhase('speaking');
          setVoiceCaption(finalAssistantText.slice(0, 140) + (finalAssistantText.length > 140 ? '…' : ''));
          speakText(
            finalAssistantText,
            assistantIndex,
            () => {
              if (voiceCallActiveRef.current) {
                scheduleNextListeningTurn(320);
              }
            },
            effectiveLang,
            effectiveGender
          );
        } else {
          speakText(finalAssistantText, assistantIndex, undefined, effectiveLang, effectiveGender);
        }
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'تعذر الاتصال بالمساعد.';
      const errMsgs = withPlaceholder.map((m, i) =>
        i === assistantIndex ? { ...m, text: m.text || msg } : m
      );
      updateMessagesPersisted(targetThreadId, errMsgs);
      if (voiceCallActiveRef.current) {
        setVoiceCaption(msg);
        scheduleNextListeningTurn(1400);
      }
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        isSendingRef.current = false;
        setChatLoading(false);
      }
    }
  };

  voiceCallSendFnRef.current = (text: string, audioAtt?: ChatAttachment) => {
    const latest = loadChatState();
    const t = latest.threads.find((x) => x.id === latest.activeId) || latest.threads[0];
    runChat(text, audioAtt ? [audioAtt] : [], t?.messages || [], true);
  };

  const handleSend = () => {
    if (chatLoading) return;
    if (!chatInput.trim() && attachments.length === 0) return;
    const q = chatInput;
    const atts = attachments;
    setChatInput('');
    setAttachments([]);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    runChat(q, atts, messages);
  };

  const handleRegenerate = () => {
    if (chatLoading || messages.length < 2) return;
    const lastUserIdx = [...messages].map((m) => m.role).lastIndexOf('user');
    if (lastUserIdx < 0) return;
    const lastUserText = messages[lastUserIdx].text;
    const prior = messages.slice(0, lastUserIdx);
    runChat(lastUserText, [], prior);
  };

  const containerHeight = compact
    ? 'h-[62dvh] max-h-[520px] min-h-[340px]'
    : 'h-[calc(100dvh-232px)] sm:h-[calc(100dvh-202px)] min-h-[410px] max-h-[760px]';

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files?.length) ingestFiles(e.dataTransfer.files);
      }}
      className={`relative ${compact ? '' : 'rounded-2xl border'} bg-[var(--sat-surface)] overflow-hidden flex flex-col ${containerHeight} transition ${
        dragging ? 'border-[var(--sat-primary)] ring-2 ring-[var(--sat-primary)]/30' : 'border-[var(--sat-line)]'
      }`}
    >
      {/* Slim Single-Line Top Bar (never wraps labels onto 2 lines!) */}
      <div className="px-2 py-1.5 border-b border-[var(--sat-line)] bg-[var(--sat-surface-2)] flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 bg-[var(--sat-surface)] p-0.5 rounded-xl border border-[var(--sat-line)] shrink-0">
            <button
              type="button"
              onClick={() => setMode('fast')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                mode === 'fast'
                  ? 'bg-[var(--sat-primary)] text-white'
                  : 'text-[var(--sat-ink-muted)] hover:text-[var(--sat-ink)]'
              }`}
            >
              <Zap className="w-3 h-3 shrink-0" />
              <span>سريع</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('smart')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                mode === 'smart'
                  ? 'bg-[var(--sat-primary)] text-white'
                  : 'text-[var(--sat-ink-muted)] hover:text-[var(--sat-ink)]'
              }`}
            >
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>متعمق</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
              showHistory
                ? 'bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                : 'text-[var(--sat-ink-muted)] hover:bg-[var(--sat-surface)]'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">السجل ({threads.filter((t) => t.messages.length > 0).length})</span>
          </button>
          <button
            type="button"
            title="محادثة جديدة"
            aria-label="محادثة جديدة"
            onClick={() => {
              stopGeneration();
              stopAllSpeech();
              startNewChatThread();
              setAttachments([]);
              setShowHistory(false);
            }}
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-[var(--sat-ink-muted)] hover:bg-[var(--sat-surface)] hover:text-[var(--sat-ink)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            {!compact && <span className="hidden sm:inline">جديدة</span>}
          </button>
        </div>
      </div>

      {/* Saved Conversations Drawer */}
      {showHistory && (
        <div className="border-b border-[var(--sat-line)] bg-[var(--sat-surface-2)] max-h-52 overflow-y-auto p-2 space-y-1">
          {threads.map((t) => {
            const active = t.id === activeId;
            return (
              <div
                key={t.id}
                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition ${
                  active
                    ? 'bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] font-bold'
                    : 'hover:bg-[var(--sat-surface)] text-[var(--sat-ink)]'
                }`}
                onClick={() => {
                  stopGeneration();
                  setActiveChatThread(t.id);
                  setShowHistory(false);
                }}
              >
                <span className="truncate flex-1">{t.title || 'محادثة جديدة'}</span>
                <span className="text-[10px] opacity-60 tabular-nums shrink-0">{t.messages.length}</span>
                <button
                  type="button"
                  aria-label="حذف المحادثة"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteChatThread(t.id);
                  }}
                  className="p-1 rounded hover:bg-red-500/15 text-red-500 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Messages Area */}
      <div ref={scrollBoxRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-center px-4 opacity-80">
            <div className="w-12 h-12 rounded-2xl bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] flex items-center justify-center">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="text-sm font-extrabold text-[var(--sat-ink)]">EditSat</div>
          </div>
        )}

        {messages.map((m, i) => {
          const isLastAssistant = i === messages.length - 1 && m.role === 'assistant';
          return (
            <div
              key={i}
              className={`flex flex-col ${m.role === 'user' ? 'items-start' : 'items-end'}`}
            >
              <div
                className={`max-w-[92%] sm:max-w-[86%] rounded-2xl px-3.5 py-2.5 ${
                  m.role === 'user'
                    ? 'bg-[var(--sat-primary)] text-white text-sm leading-relaxed'
                    : 'bg-[var(--sat-surface-2)] text-[var(--sat-ink)] border border-[var(--sat-line)]'
                }`}
              >
                {m.attachments && m.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {m.attachments.map((att, ai) =>
                      att.kind === 'image' && att.previewUrl ? (
                        <img
                          key={ai}
                          src={att.previewUrl}
                          alt={att.name}
                          className="w-20 h-20 rounded-lg object-cover border border-white/25"
                        />
                      ) : att.kind === 'audio' && att.previewUrl ? (
                        <audio key={ai} src={att.previewUrl} controls className="h-8 max-w-[210px]" />
                      ) : (
                        <span
                          key={ai}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 text-[11px] font-semibold max-w-[180px] truncate"
                        >
                          <FileText className="w-3 h-3 shrink-0" />
                          <span className="truncate">{att.name}</span>
                        </span>
                      )
                    )}
                  </div>
                )}

                {m.role === 'user' ? (
                  <div className="whitespace-pre-wrap">{m.text}</div>
                ) : m.text ? (
                  <MarkdownContent
                    text={m.text}
                    streaming={Boolean(chatLoading && isLastAssistant)}
                    onPreviewFile={setPreviewFile}
                    onOpenInEditor={openGeneratedFileInEditor}
                  />
                ) : (
                  <div className="flex items-center gap-1.5 py-1 text-xs text-[var(--sat-ink-muted)]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>•••</span>
                  </div>
                )}
              </div>

              {m.role === 'assistant' && m.text && (
                <div className="flex items-center gap-2.5 mt-1 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (speakingIdx === i) {
                        stopAllSpeech();
                      } else {
                        speakText(m.text, i);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--sat-ink-muted)] hover:text-[var(--sat-primary)] cursor-pointer"
                  >
                    {ttsLoadingIdx === i ? (
                      <Loader2 className="w-3 h-3 animate-spin text-[var(--sat-primary)]" />
                    ) : speakingIdx === i ? (
                      <Square className="w-3 h-3 fill-current text-emerald-500" />
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                    <span>{speakingIdx === i ? 'إيقاف الصوت' : 'استمع'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(m.text).catch(() => {});
                      setCopiedIdx(i);
                      window.setTimeout(() => setCopiedIdx(null), 1400);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--sat-ink-muted)] hover:text-[var(--sat-primary)] cursor-pointer"
                  >
                    {copiedIdx === i ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedIdx === i ? 'تم النسخ' : 'نسخ'}</span>
                  </button>
                  {isLastAssistant && !chatLoading && (
                    <button
                      type="button"
                      onClick={handleRegenerate}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--sat-ink-muted)] hover:text-[var(--sat-primary)] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>إعادة</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Attachment Previews */}
      {attachments.length > 0 && (
        <div className="px-3 py-2 border-t border-[var(--sat-line)] bg-[var(--sat-surface-2)] flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="relative flex items-center gap-1.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-1.5 pr-2 max-w-[200px]"
            >
              {att.kind === 'image' && att.previewUrl ? (
                <img src={att.previewUrl} alt={att.name} className="w-9 h-9 rounded-lg object-cover shrink-0" />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
              )}
              <span className="text-[11px] font-semibold truncate">{att.name}</span>
              <button
                type="button"
                aria-label="إزالة"
                onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                className="w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Inline Hands-Free Live Call Strip (stays inside the chat — zero blocking popup!) */}
      {voiceCallOpen && (
        <div className="px-3 py-2 border-t border-emerald-500/35 bg-emerald-500/10 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              if (isRecording) {
                stopVoiceRecording(false);
              } else if (voicePhase === 'speaking') {
                stopAllSpeech();
                startListeningTurn();
              } else if (voiceFallbackRec) {
                startVoiceRecording();
              } else if (voicePhase === 'idle') {
                startListeningTurn();
              }
            }}
            className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-white shadow cursor-pointer transition ${
              isRecording
                ? 'bg-red-500 animate-pulse'
                : voicePhase === 'listening'
                ? 'bg-emerald-600 animate-pulse'
                : voicePhase === 'speaking'
                ? 'bg-[var(--sat-primary)] animate-pulse'
                : voicePhase === 'thinking'
                ? 'bg-amber-500'
                : 'bg-emerald-600'
            }`}
            aria-label="حالة الاتصال الصوتي"
          >
            {voicePhase === 'thinking' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : voicePhase === 'speaking' ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </button>
          <div className="flex-1 min-w-0">
            <div className="text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300 leading-tight">
              {isRecording
                ? `جارٍ التسجيل (${recordSeconds}ث) — اضغط الدائرة للإرسال`
                : voicePhase === 'listening'
                ? 'مكالمة مباشرة — أسمعك الآن'
                : voicePhase === 'thinking'
                ? 'جاري تجهيز الرد السريع...'
                : voicePhase === 'speaking'
                ? 'يتحدث إليك (اضغط الدائرة للمقاطعة)'
                : voiceFallbackRec
                ? 'اضغط الدائرة وتحدث'
                : 'مكالمة صوتية نشطة'}
            </div>
            {voiceCaption && !isRecording && (
              <div className="text-[11px] text-[var(--sat-ink-muted)] truncate leading-tight mt-0.5">
                {voiceCaption}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={stopVoiceCall}
            className="px-3 h-8 rounded-full bg-red-600 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>إنهاء</span>
          </button>
        </div>
      )}

      {/* Composer / Live Voice Recording Bar (ALL tools unified right here!) */}
      {isRecording ? (
        <div className="p-2 border-t border-red-500/35 bg-red-500/10 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => stopVoiceRecording(true)}
            aria-label="إلغاء التسجيل"
            className="w-9 h-9 rounded-xl bg-[var(--sat-surface)] border border-[var(--sat-line)] flex items-center justify-center text-red-500 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 text-xs font-extrabold text-red-600 dark:text-red-400 tabular-nums">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
            <span>
              {String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:
              {String(recordSeconds % 60).padStart(2, '0')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => stopVoiceRecording(false)}
            className="px-4 h-9 rounded-xl bg-red-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>إرسال الصوت</span>
          </button>
        </div>
      ) : (
        <div className="border-t border-[var(--sat-line)] bg-[var(--sat-surface-2)] p-2 space-y-1.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) ingestFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) ingestFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {/* Main Input + Send Row */}
          <div className="flex items-end gap-1.5">
            <textarea
              ref={textareaRef}
              rows={1}
              value={chatInput}
              onChange={(e) => {
                setChatInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 108)}px`;
              }}
              onPaste={(e) => {
                const files = e.clipboardData?.files;
                if (files && files.length > 0) ingestFiles(files);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="اكتب طلبك أو استخدم الأزرار بالأسفل..."
              className="flex-1 px-3 py-2 min-h-[40px] max-h-[108px] resize-none rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]/25"
            />

            {chatLoading ? (
              <button
                type="button"
                onClick={stopGeneration}
                aria-label="إيقاف"
                className="w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-xl bg-red-600 text-white cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSend}
                disabled={!chatInput.trim() && attachments.length === 0}
                aria-label="إرسال"
                className="w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-xl bg-[var(--sat-primary)] text-white disabled:opacity-45 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Compact Icon-Only Action Bar: File · Image · Voice · Live Call · Auto-Speak */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="إرفاق ملف"
                aria-label="إرفاق ملف"
                className="w-8 h-8 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)] hover:text-[var(--sat-primary)] hover:border-[var(--sat-primary)]/40 inline-flex items-center justify-center shrink-0 cursor-pointer transition"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                title="إرفاق صورة"
                aria-label="إرفاق صورة"
                className="w-8 h-8 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)] hover:text-[var(--sat-primary)] hover:border-[var(--sat-primary)]/40 inline-flex items-center justify-center shrink-0 cursor-pointer transition"
              >
                <ImageIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={startVoiceRecording}
                title="تسجيل رسالة صوتية"
                aria-label="تسجيل رسالة صوتية"
                className="w-8 h-8 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)] hover:text-[var(--sat-primary)] hover:border-[var(--sat-primary)]/40 inline-flex items-center justify-center shrink-0 cursor-pointer transition"
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => (voiceCallOpen ? stopVoiceCall() : startVoiceCall())}
                title={voiceCallOpen ? 'إنهاء المكالمة المباشرة' : 'اتصال صوتي مباشر'}
                aria-label={voiceCallOpen ? 'إنهاء المكالمة المباشرة' : 'اتصال صوتي مباشر'}
                className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer transition ${
                  voiceCallOpen
                    ? 'bg-red-600 text-white'
                    : 'bg-emerald-600 text-white hover:brightness-95'
                }`}
              >
                {voiceCallOpen ? <PhoneOff className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              title={autoSpeak ? 'إيقاف القراءة التلقائية' : 'قراءة الردود تلقائياً بالصوت'}
              aria-label={autoSpeak ? 'إيقاف القراءة التلقائية' : 'قراءة الردود تلقائياً بالصوت'}
              onClick={() => {
                setAutoSpeak((v) => {
                  if (v) stopAllSpeech();
                  return !v;
                });
              }}
              className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center shrink-0 cursor-pointer transition ${
                autoSpeak
                  ? 'border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                  : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)] hover:text-[var(--sat-primary)]'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-0 bg-[var(--sat-primary)]/10 backdrop-blur-[1px] flex items-center justify-center">
          <div className="px-4 py-2.5 rounded-2xl bg-[var(--sat-surface)] border-2 border-dashed border-[var(--sat-primary)] text-xs font-extrabold text-[var(--sat-primary)]">
            أفلت الصورة أو الملف هنا
          </div>
        </div>
      )}

      {/* Sandboxed File Preview & Print-to-PDF Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-4xl h-[86vh] rounded-2xl bg-[var(--sat-surface)] border border-[var(--sat-line)] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--sat-line)] flex items-center justify-between gap-2 bg-[var(--sat-surface-2)]">
              <div dir="ltr" className="text-xs sm:text-sm font-extrabold truncate text-[var(--sat-ink)]">
                {previewFile.name}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => downloadGeneratedFile(previewFile.name, previewFile.content)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--sat-primary)] text-white text-xs font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل</span>
                </button>
                {previewFile.ext !== 'svg' && (
                  <button
                    type="button"
                    onClick={() => iframeRef.current?.contentWindow?.print()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--sat-line)] bg-[var(--sat-surface)] text-xs font-bold text-[var(--sat-ink)] cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة / PDF</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  aria-label="إغلاق"
                  className="w-8 h-8 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-white overflow-auto">
              {previewFile.ext === 'svg' ? (
                <div className="w-full h-full flex items-center justify-center p-6">
                  <img
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewFile.content)}`}
                    alt={previewFile.name}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
              ) : (
                <iframe
                  ref={iframeRef}
                  title={previewFile.name}
                  sandbox="allow-modals"
                  srcDoc={previewFile.content}
                  className="w-full h-full border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
