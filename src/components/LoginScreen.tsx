import { signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, Timestamp, updateDoc } from 'firebase/firestore';
import { KeyRound, Loader2, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { auth, db, googleProvider, isOwnerEmail } from '../lib/firebase';
import { getOrCreateDeviceId, normalizeAccessCode, sha256Hex } from '../lib/utils';
import type { AppConfig, AuthSession } from '../types';
import { ContactFooter } from './ContactFooter';
import { PWAInstallBanner, PWAInstallButton } from './PWAInstallButton';

interface LoginScreenProps {
  config: AppConfig;
  isDark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (session: AuthSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  config,
  isDark,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const [error, setError] = useState('');
  const [showOwnerAccess, setShowOwnerAccess] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('owner') === '1';
    } catch {
      return false;
    }
  });

  // 3 rapid taps on lock icon or brand name reveals hidden owner button on mobile
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const registerSecretTap = () => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    if (tapCountRef.current >= 3) {
      tapCountRef.current = 0;
      setShowOwnerAccess(true);
      setError('');
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 1500);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setShowOwnerAccess(true);
        setError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  const handleCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizeAccessCode(codeInput);
    if (normalized.length < 6) {
      setError('يرجى إدخال كود دخول صحيح.');
      return;
    }

    setLoading(true);
    try {
      const codeHash = await sha256Hex(normalized);
      const ref = doc(db, 'accessCodes', codeHash);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        setError('كود الدخول غير صحيح أو تم حذفه.');
        setLoading(false);
        return;
      }

      const data = snap.data() as {
        active?: boolean;
        expiresAt?: Timestamp | null;
        deviceId?: string;
        label?: string;
      };

      if (!data.active) {
        setError('تم إيقاف هذا الكود مؤقتاً. تواصل مع المالك.');
        setLoading(false);
        return;
      }

      if (data.expiresAt && data.expiresAt.toMillis() < Date.now()) {
        setError('انتهت صلاحية هذا الكود. تواصل معنا للتجديد.');
        setLoading(false);
        return;
      }

      const deviceId = getOrCreateDeviceId();
      if (data.deviceId && data.deviceId !== deviceId) {
        setError('هذا الكود مربوط بجهاز آخر ولا يمكن استخدامه هنا.');
        setLoading(false);
        return;
      }

      await updateDoc(ref, {
        deviceId,
        lastUsedAt: serverTimestamp(),
      });

      onAuthenticated({
        mode: 'code',
        label: data.label || 'مستخدم',
        codeHash,
      });
    } catch {
      setError('تعذّر التحقق من الكود الآن. تأكد من اتصالك بالإنترنت وحاول مجدداً.');
    } finally {
      setLoading(false);
    }
  };

  const handleOwnerLogin = async () => {
    setError('');
    setOwnerLoading(true);
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (!res.user.emailVerified || !isOwnerEmail(res.user.email)) {
        await signOut(auth);
        setError('هذا الحساب غير مصرح له بالدخول كمالك.');
        return;
      }
      onAuthenticated({
        mode: 'owner',
        label: 'المالك',
        ownerEmail: res.user.email || '',
        ownerUid: res.user.uid,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/popup-blocked|popup-closed/i.test(msg)) {
        setError('حجب المتصفح نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة ثم حاول مجدداً.');
      } else {
        setError('تعذّر تسجيل الدخول بحساب Google. حاول مرة أخرى.');
      }
    } finally {
      setOwnerLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between p-4 sm:p-6 bg-[var(--sat-canvas)]">
      {/* Minimal top actions */}
      <div className="flex items-center justify-end gap-2 max-w-md w-full mx-auto">
        <PWAInstallButton />
        <PWAInstallBanner />
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="تبديل المظهر"
          className="min-h-[40px] min-w-[40px] rounded-xl sat-card flex items-center justify-center hover:bg-[var(--sat-surface-muted)] transition"
        >
          {isDark ? <Sun className="w-5 h-5 sat-text-accent" /> : <Moon className="w-5 h-5 sat-text-primary" />}
        </button>
      </div>

      {/* Main centered card */}
      <div className="w-full max-w-md mx-auto my-auto">
        <div className="sat-card rounded-3xl p-6 sm:p-8 shadow-sm">
          <div className="flex flex-col items-center text-center mb-6">
            <button
              type="button"
              onClick={registerSecretTap}
              aria-label="شعار الأمان"
              className="w-16 h-16 rounded-2xl sat-btn-primary flex items-center justify-center shadow-sm mb-4 active:scale-95 transition select-none"
            >
              <Lock className="w-8 h-8" />
            </button>
            <h1
              onClick={registerSecretTap}
              className="text-2xl font-extrabold tracking-tight sat-text-primary select-none cursor-default"
            >
              {config.appName}
            </h1>
            <p className="text-xs font-semibold sat-text-accent mt-0.5">
              تطوير: {config.developerName}
            </p>
            <p className="text-sm text-[var(--sat-text-muted)] mt-2">
              {config.loginTitle || 'تسجيل الدخول إلى EditSat'}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold">
              <span className="px-2.5 py-1 rounded-lg bg-[var(--sat-primary-soft)] sat-text-primary">تعديل القنوات والأقمار</span>
              <span className="px-2.5 py-1 rounded-lg bg-[var(--sat-accent-soft)] sat-text-accent">تعريب ذكي</span>
              <span className="px-2.5 py-1 rounded-lg sat-surface-muted text-[var(--sat-text)]">سوفتات وشفرات BISS</span>
            </div>
          </div>

          <form onSubmit={handleCodeSubmit} className="space-y-4">
            <div>
              <label htmlFor="access-code-input" className="block text-sm font-semibold mb-1.5">
                كود الدخول
              </label>
              <div className="relative">
                <KeyRound className="w-5 h-5 text-[var(--sat-text-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="access-code-input"
                  type="text"
                  dir="ltr"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="SAT-XXXX-XXXX"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full min-h-[48px] pr-11 pl-4 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-base font-semibold tracking-wider text-[var(--sat-text)] focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-[var(--sat-danger-soft)] border border-[var(--sat-danger)]/25 px-3.5 py-2.5 text-sm font-medium sat-text-danger leading-relaxed break-words">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !codeInput.trim()}
              className="w-full min-h-[48px] rounded-xl sat-btn-primary text-sm font-bold flex items-center justify-center gap-2 transition disabled:opacity-60 active:scale-[0.99]"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>دخول</span>
            </button>
          </form>

          {showOwnerAccess && (
            <div className="mt-5 pt-5 border-t border-[var(--sat-border)]">
              <button
                type="button"
                onClick={handleOwnerLogin}
                disabled={ownerLoading}
                className="w-full min-h-[44px] rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-bold flex items-center justify-center gap-2 hover:brightness-95 transition disabled:opacity-60"
              >
                {ownerLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4 sat-text-primary" />
                )}
                <span>دخول المالك (Google)</span>
              </button>
            </div>
          )}

          <ContactFooter
            title={config.loginRequestText || 'لطلب كود الدخول'}
            whatsappLink={config.whatsappLink}
            telegramLink={config.telegramLink}
            developerName={config.developerName}
            compact
          />
        </div>
      </div>

      <div className="h-4" />
    </div>
  );
};
