import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import type { Channel, ParsedDataset, Satellite } from '../types';
import { AiAssistantChat } from './AiAssistantChat';

interface FloatingAiBubbleProps {
  activeDataset: ParsedDataset | null;
  activeSatellites: Satellite[];
  activeChannels: Channel[];
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  hidden?: boolean;
}

const POS_KEY = 'editsat_ai_bubble_pos_v1';
const BUBBLE_SIZE = 50;

function clampPos(x: number, y: number): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 16, y: 500 };
  const maxX = Math.max(8, window.innerWidth - BUBBLE_SIZE - 8);
  const maxY = Math.max(8, window.innerHeight - BUBBLE_SIZE - 8);
  return {
    x: Math.min(maxX, Math.max(8, Math.round(x))),
    y: Math.min(maxY, Math.max(8, Math.round(y))),
  };
}

function loadSavedPos(): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 16, y: 520 };
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof p.x === 'number' && typeof p.y === 'number') {
        return clampPos(p.x, p.y);
      }
    }
  } catch {
    // ignore
  }
  const bottomOffset = window.innerWidth < 1024 ? 142 : 80;
  return clampPos(16, window.innerHeight - bottomOffset);
}

export const FloatingAiBubble: React.FC<FloatingAiBubbleProps> = ({
  activeDataset,
  activeSatellites,
  activeChannels,
  notify,
  hidden = false,
}) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => loadSavedPos());
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const skipNextClickRef = useRef(false);

  useEffect(() => {
    const onResize = () => setPos((p) => clampPos(p.x, p.y));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (hidden) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragStateRef.current;
    if (!d.active) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.hypot(dx, dy) > 6) {
      d.moved = true;
    }
    if (d.moved) {
      setPos(clampPos(d.origX + dx, d.origY + dy));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragStateRef.current;
    if (!d.active) return;
    d.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (d.moved) {
      skipNextClickRef.current = true;
      const finalPos = clampPos(d.origX + (e.clientX - d.startX), d.origY + (e.clientY - d.startY));
      setPos(finalPos);
      try {
        localStorage.setItem(POS_KEY, JSON.stringify(finalPos));
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        skipNextClickRef.current = false;
      }, 60);
    }
  };

  // Compute smart viewport-safe dialog coordinates near the bubble
  const dialogWidth =
    typeof window !== 'undefined' ? Math.min(410, Math.max(290, window.innerWidth - 20)) : 380;
  const dialogLeft =
    typeof window !== 'undefined'
      ? Math.min(Math.max(10, pos.x), Math.max(10, window.innerWidth - dialogWidth - 10))
      : 16;
  const preferAbove = typeof window !== 'undefined' ? pos.y > window.innerHeight * 0.45 : true;
  const dialogStyle: React.CSSProperties = preferAbove
    ? {
        left: `${dialogLeft}px`,
        bottom: `${Math.max(12, (typeof window !== 'undefined' ? window.innerHeight : 700) - pos.y + 10)}px`,
        width: `${dialogWidth}px`,
      }
    : {
        left: `${dialogLeft}px`,
        top: `${Math.min((typeof window !== 'undefined' ? window.innerHeight : 700) - 360, pos.y + BUBBLE_SIZE + 10)}px`,
        width: `${dialogWidth}px`,
      };

  return (
    <>
      {/* Floating Messenger-style Chat Window */}
      {open && (
        <div
          style={dialogStyle}
          className="fixed z-50 rounded-2xl shadow-2xl border border-[var(--sat-border)] bg-[var(--sat-surface)] overflow-hidden"
          role="dialog"
          aria-label="مساعد EditSat السريع"
        >
          <div className="px-3.5 py-2.5 bg-[var(--sat-surface)] border-b border-[var(--sat-border)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] flex items-center justify-center shrink-0">
                <MessageCircle className="w-4 h-4" />
              </div>
              <div className="text-sm font-bold text-[var(--sat-ink)] truncate">المساعد الشخصي</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="إغلاق المحادثة"
              className="w-7 h-7 rounded-lg text-[var(--sat-ink-muted)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-ink)] flex items-center justify-center cursor-pointer transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-0">
            <AiAssistantChat
              activeDataset={activeDataset}
              activeSatellites={activeSatellites}
              activeChannels={activeChannels}
              notify={notify}
              compact
            />
          </div>
        </div>
      )}

      {/* Sleek Realistic Draggable Floating Chat Button */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={() => {
          if (skipNextClickRef.current) return;
          setOpen((v) => !v);
        }}
        style={{ left: `${pos.x}px`, top: `${pos.y}px`, touchAction: 'none' }}
        aria-label={open ? 'إغلاق المساعد' : 'فتح المساعد'}
        title="اسحب للتحريك أو اضغط للفتح"
        className={`fixed z-50 w-[50px] h-[50px] rounded-2xl flex items-center justify-center border shadow-[0_8px_24px_rgba(15,23,42,0.22)] hover:shadow-[0_10px_28px_rgba(15,23,42,0.28)] active:scale-95 transition-all cursor-grab active:cursor-grabbing select-none backdrop-blur-md ${
          open
            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-white/15'
            : 'bg-slate-900/95 dark:bg-slate-800/95 text-white border-white/15 dark:border-white/20 hover:bg-slate-800'
        }`}
      >
        {open ? (
          <X className="w-5 h-5 pointer-events-none" />
        ) : (
          <MessageCircle className="w-5 h-5 pointer-events-none" strokeWidth={2.2} />
        )}
      </button>
    </>
  );
};
