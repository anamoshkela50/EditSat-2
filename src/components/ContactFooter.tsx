import { RefreshCw } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { APP_VERSION } from '../lib/appVersion';
import {
  getAppUpdateStatus,
  requestCheckForUpdates,
  requestOpenUpdateModal,
  subscribeAppUpdateStatus,
  type AppUpdateStatusSnapshot,
} from '../lib/updateStatusStore';
import { normalizeTelegramUrl, normalizeWhatsAppUrl } from '../lib/utils';

interface ContactFooterProps {
  title: string;
  whatsappLink: string;
  telegramLink: string;
  developerName?: string;
  compact?: boolean;
}

export const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 32 32" fill="currentColor" className={className} aria-hidden="true">
    <path d="M16.004 2.667C8.64 2.667 2.667 8.64 2.667 16c0 2.353.615 4.648 1.784 6.67L2.667 29.333l6.822-1.789A13.28 13.28 0 0 0 16.004 29.333C23.368 29.333 29.333 23.36 29.333 16S23.368 2.667 16.004 2.667Zm0 24.22a10.86 10.86 0 0 1-5.543-1.518l-.397-.236-4.048 1.061 1.08-3.946-.258-.41A10.86 10.86 0 0 1 5.112 16c0-6.005 4.887-10.89 10.892-10.89 6.004 0 10.884 4.885 10.884 10.89 0 6.005-4.88 10.887-10.884 10.887Zm5.973-8.152c-.327-.164-1.938-.957-2.238-1.066-.3-.11-.519-.164-.737.164-.219.328-.846 1.066-1.038 1.285-.19.219-.382.246-.71.082-.327-.164-1.382-.51-2.633-1.624-.973-.868-1.63-1.941-1.82-2.269-.192-.328-.02-.505.143-.668.148-.147.328-.382.492-.574.164-.191.219-.328.328-.547.11-.218.055-.41-.027-.574-.082-.163-.737-1.776-1.01-2.432-.266-.638-.536-.552-.737-.562-.19-.01-.41-.012-.628-.012s-.574.082-.874.41c-.3.328-1.147 1.12-1.147 2.732 0 1.612 1.174 3.17 1.338 3.389.164.218 2.31 3.527 5.596 4.946.781.337 1.391.539 1.867.69.784.249 1.498.214 2.062.13.629-.094 1.938-.793 2.211-1.558.273-.765.273-1.421.191-1.558-.081-.136-.3-.218-.628-.382Z" />
  </svg>
);

export const TelegramIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 32 32" fill="currentColor" className={className} aria-hidden="true">
    <path d="M27.648 5.242a1.75 1.75 0 0 0-1.805-.26L4.38 13.733a1.55 1.55 0 0 0 .142 2.917l5.363 1.72 2.073 6.663a1.3 1.3 0 0 0 2.135.57l3.01-2.765 5.41 3.987a1.65 1.65 0 0 0 2.587-.972l3.185-18.88a1.75 1.75 0 0 0-.637-1.731ZM12.39 17.638l9.818-6.197c.316-.199.64.228.368.477l-7.95 7.285-.313 3.438-1.923-5.003Z" />
  </svg>
);

export const ContactFooter: React.FC<ContactFooterProps> = ({
  title,
  whatsappLink,
  telegramLink,
  developerName,
  compact = false,
}) => {
  const waUrl = normalizeWhatsAppUrl(whatsappLink);
  const tgUrl = normalizeTelegramUrl(telegramLink);
  const hasLinks = Boolean(waUrl || tgUrl);
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatusSnapshot>(() =>
    getAppUpdateStatus()
  );

  useEffect(() => {
    return subscribeAppUpdateStatus(setUpdateStatus);
  }, []);

  const handleUpdateClick = () => {
    if (updateStatus.hasUpdate) {
      requestOpenUpdateModal();
      return;
    }
    requestCheckForUpdates();
  };

  return (
    <div className={compact ? 'pt-3 text-center' : 'mt-8 pt-6 pb-4 border-t border-[var(--sat-border)] text-center'}>
      {hasLinks && (
        <div className={compact ? 'flex flex-col items-center gap-2 mb-2.5' : 'flex flex-col items-center gap-3 mb-4'}>
          <p className={compact ? 'text-xs font-bold text-[var(--sat-text)]' : 'text-sm font-bold text-[var(--sat-text)]'}>{title}</p>
          <div className={compact ? 'flex flex-wrap items-center justify-center gap-2.5' : 'flex flex-wrap items-center justify-center gap-3.5'}>
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="واتساب"
                title="واتساب"
                className={
                  compact
                    ? 'group inline-flex items-center gap-2 min-h-[40px] px-5 py-2 rounded-xl bg-[#1DA851] text-white font-extrabold text-sm shadow-sm hover:brightness-95 active:scale-[0.98] transition'
                    : 'group inline-flex items-center gap-2.5 min-h-[48px] px-6 py-3 rounded-2xl bg-[#1DA851] text-white font-extrabold text-[15px] shadow-sm hover:brightness-95 active:scale-[0.98] transition'
                }
              >
                <WhatsAppIcon className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'} />
                <span>واتساب</span>
              </a>
            )}
            {tgUrl && (
              <a
                href={tgUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="تليجرام"
                title="تليجرام"
                className={
                  compact
                    ? 'group inline-flex items-center gap-2 min-h-[40px] px-5 py-2 rounded-xl bg-[#1E88C7] text-white font-extrabold text-sm shadow-sm hover:brightness-95 active:scale-[0.98] transition'
                    : 'group inline-flex items-center gap-2.5 min-h-[48px] px-6 py-3 rounded-2xl bg-[#1E88C7] text-white font-extrabold text-[15px] shadow-sm hover:brightness-95 active:scale-[0.98] transition'
                }
              >
                <TelegramIcon className={compact ? 'w-5 h-5 shrink-0' : 'w-6 h-6 shrink-0'} />
                <span>تليجرام</span>
              </a>
            )}
          </div>
        </div>
      )}
      {developerName && (
        <p dir="ltr" className="text-[13px] font-extrabold text-[#1E2B7B] dark:text-[#93B8FF] tracking-tight">
          Developed by {developerName}
        </p>
      )}
      <div className="mt-2.5 flex items-center justify-center gap-2">
        <span
          dir="ltr"
          className="inline-flex items-center justify-center min-h-[34px] px-3.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface)] text-[12px] font-mono-data font-bold text-[#334155] dark:text-slate-200 shadow-[0_1px_2px_rgba(15,29,50,0.04)]"
        >
          v{APP_VERSION}
        </span>
        <button
          type="button"
          onClick={handleUpdateClick}
          disabled={updateStatus.checking}
          aria-label="البحث عن تحديث"
          className={`relative inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3.5 rounded-xl border text-[12px] font-extrabold shadow-[0_1px_2px_rgba(15,29,50,0.04)] transition active:scale-[0.97] disabled:opacity-70 cursor-pointer ${
            updateStatus.hasUpdate
              ? 'border-[#1E2B7B] bg-[#1E2B7B] text-white hover:brightness-110'
              : 'border-[var(--sat-border)] bg-[var(--sat-surface)] text-[#1E2B7B] dark:text-[#93B8FF] hover:border-[#1E2B7B]/50'
          }`}
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 ${updateStatus.checking ? 'animate-spin' : ''}`}
            strokeWidth={2.3}
          />
          <span>
            {updateStatus.checking
              ? 'جارٍ الفحص'
              : updateStatus.hasUpdate && updateStatus.latestVersion
              ? `تحديث v${updateStatus.latestVersion}`
              : 'تحديث'}
          </span>
          {updateStatus.hasUpdate && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -left-1 w-2.5 h-2.5 rounded-full bg-amber-400 border-2 border-[var(--sat-surface)]"
            />
          )}
        </button>
      </div>
      {!updateStatus.hasUpdate && !updateStatus.checking && updateStatus.lastCheckResult === 'up_to_date' && (
        <p className="mt-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
          أنت على أحدث إصدار
        </p>
      )}
      {!updateStatus.hasUpdate && !updateStatus.checking && updateStatus.lastCheckResult === 'error' && (
        <p className="mt-1.5 text-[11px] font-bold sat-text-danger">
          تعذّر الفحص الآن، تحقق من الإنترنت
        </p>
      )}
    </div>
  );
};
