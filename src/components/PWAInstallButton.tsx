import { Check, Copy, Download, ExternalLink, MoreVertical, Share, Smartphone, WifiOff, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { getStandaloneAppUrl } from '../lib/utils';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const BANNER_DISMISSED_KEY = 'editsat_install_banner_dismissed';

// Cache the event at module level so it survives login -> main app transitions
let cachedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let cachedInstalled = false;
const promptSubscribers = new Set<() => void>();
let globalListenersAttached = false;

function notifySubscribers() {
  promptSubscribers.forEach((cb) => cb());
}

function detectInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function attachGlobalPWAListeners() {
  if (globalListenersAttached || typeof window === 'undefined') return;
  globalListenersAttached = true;

  cachedInstalled =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    cachedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    cachedInstalled = true;
    cachedDeferredPrompt = null;
    notifySubscribers();
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    attachGlobalPWAListeners();
    return cachedDeferredPrompt;
  });
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    attachGlobalPWAListeners();
    return cachedInstalled;
  });
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    attachGlobalPWAListeners();

    const sync = () => {
      setDeferredPrompt(cachedDeferredPrompt);
      setIsInstalled(cachedInstalled);
    };

    sync();
    promptSubscribers.add(sync);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    setIsAndroid(/android/.test(ua));
    setIsInIframe(detectInIframe());

    return () => {
      promptSubscribers.delete(sync);
    };
  }, []);

  const install = async () => {
    const promptEvent = cachedDeferredPrompt || deferredPrompt;
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      cachedInstalled = true;
      cachedDeferredPrompt = null;
      notifySubscribers();
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isInIframe,
    install,
  };
}

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
  isIOS: boolean;
  isInIframe: boolean;
}

const PWAInstallGuideModal: React.FC<GuideModalProps> = ({ open, onClose, isIOS, isInIframe }) => {
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!open) return null;

  const standaloneUrl = getStandaloneAppUrl();

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(standaloneUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm max-h-[85dvh] overflow-y-auto rounded-3xl sat-card p-5 shadow-2xl space-y-3.5">
        <div className="flex items-center justify-between gap-2 sticky top-0 bg-[var(--sat-surface)] pb-1">
          <h3 className="text-base font-extrabold sat-text-primary">
            {isIOS ? 'تثبيت EditSat على آيفون' : 'تثبيت EditSat على أندرويد'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-[var(--sat-surface-muted)] cursor-pointer shrink-0"
            aria-label="إغلاق"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isInIframe && !isIOS && standaloneUrl && (
          <div className="rounded-2xl bg-[var(--sat-accent-soft)] border border-[var(--sat-accent)]/30 p-3 space-y-2">
            <p className="text-xs font-bold text-[var(--sat-text)] leading-relaxed">
              أنت داخل شاشة المعاينة، وChrome يمنع التثبيت من داخلها. افتح الرابط المستقل بالأسفل ليظهر زر التثبيت المباشر على هاتفك فوراً.
            </p>
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[42px] px-4 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center justify-center gap-2 transition"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>فتح التطبيق في Chrome للتثبيت</span>
            </a>
          </div>
        )}

        {isIOS ? (
          <ol className="text-sm text-[var(--sat-text)] space-y-2 leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="font-extrabold sat-text-primary">1.</span>
              <span>
                اضغط على زر المشاركة{' '}
                <Share className="w-4 h-4 sat-text-primary inline align-middle" /> في Safari.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-extrabold sat-text-primary">2.</span>
              <span>اختر <strong>«إضافة إلى الشاشة الرئيسية»</strong>.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-extrabold sat-text-primary">3.</span>
              <span>سيُفتح التطبيق بشاشة كاملة مطابقة للويب.</span>
            </li>
          </ol>
        ) : (
          <ol className="text-sm text-[var(--sat-text)] space-y-2 leading-relaxed">
            <li className="flex items-start gap-2">
              <span className="font-extrabold sat-text-primary">1.</span>
              <span>افتح الرابط المستقل للتطبيق في متصفح <strong>Chrome</strong>.</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-extrabold sat-text-primary">2.</span>
              <span>
                اضغط على القائمة{' '}
                <MoreVertical className="w-4 h-4 sat-text-primary inline align-middle" /> أعلى المتصفح.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span className="font-extrabold sat-text-primary">3.</span>
              <span>
                اختر <strong>«تثبيت التطبيق»</strong> ليُثبّت مباشرة كأيقونة مستقلة (WebAPK) بدون شريط متصفح.
              </span>
            </li>
          </ol>
        )}

        <div className="rounded-2xl bg-[var(--sat-primary-soft)] border border-[var(--sat-primary)]/15 px-3 py-2.5 text-[11px] text-[var(--sat-text-muted)] leading-relaxed space-y-1.5">
          <p>
            لا يمكن للمتصفح إنشاء أو تحميل ملف <strong>.apk</strong> تلقائياً من داخل الصفحة؛ لكن التثبيت عبر Chrome يضيف التطبيق تلقائياً كـ <strong>WebAPK</strong> أصلي على أندرويد.
          </p>
          <a
            href="https://www.pwabuilder.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-extrabold sat-text-primary hover:underline"
          >
            <span>لإنشاء ملف .apk خارجي: افتح PWABuilder</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
        </div>

        <button
          type="button"
          onClick={handleCopyUrl}
          className="w-full min-h-[42px] px-4 rounded-xl sat-btn-soft-primary text-xs font-extrabold inline-flex items-center justify-center gap-2 transition cursor-pointer"
        >
          {copiedUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          <span>{copiedUrl ? 'تم نسخ الرابط المستقل' : 'نسخ الرابط المستقل للتطبيق'}</span>
        </button>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[42px] rounded-xl sat-btn-primary text-sm font-extrabold cursor-pointer"
        >
          حسناً
        </button>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) setShowGuide(true);
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="تثبيت التطبيق على الهاتف أو الجهاز"
        aria-label="تثبيت التطبيق"
        className={`inline-flex items-center gap-1.5 min-h-[40px] px-2.5 sm:px-3 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 transition active:scale-[0.98] cursor-pointer ${
          isInstallable
            ? 'sat-btn-primary'
            : 'sat-btn-soft-primary border border-[var(--sat-primary)]/20'
        }`}
      >
        {isAndroid || isIOS ? (
          <Smartphone className="w-4 h-4 shrink-0" />
        ) : (
          <Download className="w-4 h-4 shrink-0" />
        )}
        <span className="hidden sm:inline">تثبيت التطبيق</span>
        <span className="sm:hidden">تثبيت</span>
      </button>

      <PWAInstallGuideModal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        isIOS={isIOS}
        isInIframe={isInIframe}
      />
    </>
  );
};

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (isInstalled || dismissed) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), 1200);
    return () => window.clearTimeout(timer);
  }, [isInstalled, dismissed]);

  const handleDismiss = () => {
    setVisible(false);
    setDismissed(true);
    try {
      sessionStorage.setItem(BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        handleDismiss();
      } else {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  if (isInstalled) return null;

  const standaloneUrl = getStandaloneAppUrl();
  const subtitle = isInIframe && !isIOS
    ? 'افتح الرابط المستقل في Chrome ليتم التثبيت المباشر كـ WebAPK على هاتفك'
    : isAndroid
    ? 'يثبّت تلقائياً كتطبيق أندرويد مستقل (WebAPK) بشاشة كاملة'
    : isIOS
    ? 'أضفه إلى الشاشة الرئيسية ليفتح كتطبيق مستقل'
    : 'ثبّته للوصول السريع بدون شريط المتصفح';

  return (
    <>
      {visible && !dismissed && (
        <div
          role="dialog"
          aria-label="تثبيت تطبيق EditSat"
          className="fixed top-16 sm:top-20 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-sm z-40 rounded-2xl sat-card border border-[var(--sat-primary)]/25 shadow-2xl p-3.5 sm:p-4 sat-fade-in"
        >
          <div className="flex items-start gap-3">
            <img
              src="/pwa-192x192.png"
              alt="EditSat"
              className="w-11 h-11 rounded-2xl border border-[var(--sat-border)] shadow-sm shrink-0 object-cover"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-extrabold text-[var(--sat-text)] leading-snug">
                  ثبّت تطبيق EditSat على موبايلك
                </h3>
                <button
                  type="button"
                  onClick={handleDismiss}
                  aria-label="إغلاق إشعار التثبيت"
                  className="p-1 -m-1 rounded-lg text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-muted)] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[var(--sat-text-muted)] leading-relaxed">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 mt-3">
            {isInIframe && !isInstallable && !isIOS && standaloneUrl ? (
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleDismiss}
                className="flex-1 min-h-[40px] px-3.5 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
              >
                <ExternalLink className="w-4 h-4 shrink-0" />
                <span>فتح للتثبيت</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={handleInstallClick}
                className="flex-1 min-h-[40px] px-3.5 rounded-xl sat-btn-primary text-xs font-extrabold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition cursor-pointer"
              >
                {isAndroid || isIOS ? (
                  <Smartphone className="w-4 h-4 shrink-0" />
                ) : (
                  <Download className="w-4 h-4 shrink-0" />
                )}
                <span>تثبيت الآن</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              className="min-h-[40px] px-3.5 rounded-xl sat-btn-soft-primary border border-[var(--sat-primary)]/15 text-xs font-bold hover:opacity-90 transition cursor-pointer"
            >
              لاحقاً
            </button>
          </div>
        </div>
      )}

      <PWAInstallGuideModal
        open={showGuide}
        onClose={() => setShowGuide(false)}
        isIOS={isIOS}
        isInIframe={isInIframe}
      />
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed bottom-32 lg:bottom-4 left-4 right-4 lg:right-auto z-50 flex items-center justify-center lg:justify-start gap-2 rounded-xl bg-[var(--sat-accent)] px-4 py-2.5 text-xs font-bold text-white shadow-lg">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>وضع عدم الاتصال — يتم استخدام البيانات المحفوظة محلياً</span>
    </div>
  );
};
