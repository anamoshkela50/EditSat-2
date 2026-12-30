export interface SavedAttachmentMeta {
  kind: 'image' | 'document' | 'text' | 'audio';
  name: string;
  previewUrl?: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  attachments?: SavedAttachmentMeta[];
  createdAt?: number;
}

export interface ChatThread {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

const THREADS_KEY = 'editsat_ai_threads_v1';
const ACTIVE_THREAD_KEY = 'editsat_ai_active_thread_v1';
const SYNC_EVENT = 'editsat-ai-chat-updated';
const MAX_THREADS = 40;
const MAX_MESSAGES_PER_THREAD = 120;

let didArchiveOnPageLoad = false;

export function makeThreadId(): string {
  return `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptyThread(): ChatThread {
  return {
    id: makeThreadId(),
    title: 'محادثة جديدة',
    updatedAt: Date.now(),
    messages: [],
  };
}

function safeWriteStorage(threads: ChatThread[], activeId: string): void {
  try {
    // Strip ephemeral blob:/audio URLs before serializing to localStorage
    const clean = threads.map((t) => ({
      ...t,
      messages: t.messages.map((m) => ({
        ...m,
        attachments: m.attachments?.map((a) =>
          a.kind === 'audio' ? { kind: a.kind, name: a.name } : a
        ),
      })),
    }));
    localStorage.setItem(THREADS_KEY, JSON.stringify(clean));
    localStorage.setItem(ACTIVE_THREAD_KEY, activeId);
  } catch {
    try {
      const slim = threads.slice(0, 25).map((t) => ({
        ...t,
        messages: t.messages.slice(-60).map((m) => ({
          ...m,
          attachments: m.attachments?.map((a) => ({ kind: a.kind, name: a.name })),
        })),
      }));
      localStorage.setItem(THREADS_KEY, JSON.stringify(slim));
      localStorage.setItem(ACTIVE_THREAD_KEY, activeId);
    } catch {
      // Ignore storage failures in restricted browsing modes
    }
  }
}

/**
 * Only on a FULL browser page refresh/reload:
 * Archive the previous active conversation into History (السجل) and start a clean fresh thread.
 * During normal in-app tab navigation, the current active chat messages stay right on screen!
 */
function ensureFreshOnReload(): void {
  if (didArchiveOnPageLoad || typeof window === 'undefined') return;
  didArchiveOnPageLoad = true;
  try {
    const raw = localStorage.getItem(THREADS_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as ChatThread[];
    if (!Array.isArray(parsed) || parsed.length === 0) return;
    const valid = parsed.filter(
      (t) => t && typeof t.id === 'string' && Array.isArray(t.messages) && t.messages.length > 0
    );
    if (valid.length === 0) return;
    const fresh = createEmptyThread();
    const next = [fresh, ...valid].slice(0, MAX_THREADS);
    safeWriteStorage(next, fresh.id);
  } catch {
    // ignore corrupt storage
  }
}

let memCache: { threads: ChatThread[]; activeId: string } | null = null;

export function loadChatState(): { threads: ChatThread[]; activeId: string } {
  ensureFreshOnReload();
  if (memCache) return memCache;
  try {
    const raw = localStorage.getItem(THREADS_KEY);
    const savedActive = localStorage.getItem(ACTIVE_THREAD_KEY) || '';
    const parsed = raw ? (JSON.parse(raw) as ChatThread[]) : [];
    if (Array.isArray(parsed) && parsed.length > 0) {
      const valid = parsed.filter(
        (t) => t && typeof t.id === 'string' && Array.isArray(t.messages)
      );
      if (valid.length > 0) {
        const activeId = valid.some((t) => t.id === savedActive) ? savedActive : valid[0].id;
        memCache = { threads: valid, activeId };
        return memCache;
      }
    }
  } catch {
    // Fall through to default thread
  }
  const initial = createEmptyThread();
  memCache = { threads: [initial], activeId: initial.id };
  return memCache;
}

function emitSync(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SYNC_EVENT));
  }
}

export function subscribeChatState(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onLocal = () => cb();
  const onStorage = (e: StorageEvent) => {
    if (e.key === THREADS_KEY || e.key === ACTIVE_THREAD_KEY) {
      memCache = null;
      cb();
    }
  };
  window.addEventListener(SYNC_EVENT, onLocal);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SYNC_EVENT, onLocal);
    window.removeEventListener('storage', onStorage);
  };
}

export function saveThreadMessages(
  threadId: string,
  messages: ChatMessage[],
  options?: { persist?: boolean }
): void {
  const persist = options?.persist !== false;
  const { threads } = loadChatState();
  const trimmed = messages.slice(-MAX_MESSAGES_PER_THREAD);
  const firstUser = trimmed.find((m) => m.role === 'user')?.text?.trim() || '';
  const autoTitle = firstUser ? firstUser.slice(0, 42) + (firstUser.length > 42 ? '…' : '') : 'محادثة جديدة';

  const exists = threads.some((t) => t.id === threadId);
  const nextThreads = exists
    ? threads.map((t) =>
        t.id === threadId
          ? {
              ...t,
              title: t.title === 'محادثة جديدة' && firstUser ? autoTitle : t.title,
              updatedAt: Date.now(),
              messages: trimmed,
            }
          : t
      )
    : [{ id: threadId, title: autoTitle, updatedAt: Date.now(), messages: trimmed }, ...threads];

  const sorted = [...nextThreads]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_THREADS);

  memCache = { threads: sorted, activeId: threadId };
  if (persist) {
    safeWriteStorage(sorted, threadId);
  }
  emitSync();
}

export function setActiveChatThread(threadId: string): void {
  const { threads } = loadChatState();
  if (!threads.some((t) => t.id === threadId)) return;
  memCache = { threads, activeId: threadId };
  safeWriteStorage(threads, threadId);
  emitSync();
}

export function startNewChatThread(): ChatThread {
  const { threads } = loadChatState();
  const existingEmpty = threads.find((t) => t.messages.length === 0);
  if (existingEmpty) {
    memCache = { threads, activeId: existingEmpty.id };
    safeWriteStorage(threads, existingEmpty.id);
    emitSync();
    return existingEmpty;
  }
  const fresh = createEmptyThread();
  const next = [fresh, ...threads].slice(0, MAX_THREADS);
  memCache = { threads: next, activeId: fresh.id };
  safeWriteStorage(next, fresh.id);
  emitSync();
  return fresh;
}

export function deleteChatThread(threadId: string): ChatThread {
  const { threads, activeId } = loadChatState();
  const remaining = threads.filter((t) => t.id !== threadId);
  if (remaining.length === 0) {
    const fresh = createEmptyThread();
    memCache = { threads: [fresh], activeId: fresh.id };
    safeWriteStorage([fresh], fresh.id);
    emitSync();
    return fresh;
  }
  const nextActiveId = activeId === threadId ? remaining[0].id : activeId;
  memCache = { threads: remaining, activeId: nextActiveId };
  safeWriteStorage(remaining, nextActiveId);
  emitSync();
  return remaining.find((t) => t.id === nextActiveId) || remaining[0];
}
