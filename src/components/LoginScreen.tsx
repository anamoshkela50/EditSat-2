import { signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, Timestamp, updateDoc } from 'firebase/firestore';
import { Eye, EyeOff, Fingerprint, KeyRound, Loader2, Moon, ShieldCheck, Sun } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  authenticateWithPhoneBiometric,
  computePhoneIdentity,
  isBiometricSupported,
  loadLocalPasskeyMeta,
  loginOwnerWithPasskey,
  registerPhoneBiometric,
  restoreLocalPasskeyMeta,
  type LocalPasskeyMeta,
} from '../lib/deviceAuth';
import { isNativeApiConfigured } from '../lib/apiBridge';
import { auth, db, googleProvider, isOwnerEmail } from '../lib/firebase';
import { maskAccessCode, normalizeAccessCode, sha256Hex } from '../lib/utils';
import type { AppConfig, AuthSession } from '../types';
import { ContactFooter } from './ContactFooter';

interface LoginScreenProps {
  config: AppConfig;
  isDark: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (session: AuthSession, ownerToken?: string) => void;
}

interface FirestoreCodeDoc {
  active?: boolean;
  expiresAt?: Timestamp | null;
  deviceId?: string;
  deviceFingerprint?: string;
  deviceLabel?: string;
  passkeyCredId?: string;
  label?: string;
  mask?: string;
  durationDays?: number | null;
  receiverType?: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  config,
  isDark,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [bioLoading, setBioLoading] = useState(false);
  const [error, setError] = useState('');
  const [bioSupported, setBioSupported] = useState(false);
  const [passkeyMeta, setPasskeyMeta] = useState<LocalPasskeyMeta | null>(() => loadLocalPasskeyMeta());

  // Hidden owner password login (3 rapid taps on lock/brand, Ctrl+Shift+O, or ?owner=1)
  const [showOwnerAccess, setShowOwnerAccess] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('owner') === '1';
    } catch {
      return false;
    }
  });
  const [ownerStatus, setOwnerStatus] = useState<'loading' | 'ready' | 'unset'>('loading');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [showOwnerPw, setShowOwnerPw] = useState(false);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const [ownerGoogleLoading, setOwnerGoogleLoading] = useState(false);
  const [ownerPasskeyRegistered, setOwnerPasskeyRegistered] = useState(false);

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
    isBiometricSupported().then(setBioSupported).catch(() => setBioSupported(false));
    restoreLocalPasskeyMeta()
      .then((m) => {
        if (m) setPasskeyMeta(m);
      })
      .catch(() => {});
    fetch('/api/owner/passkey-status', { credentials: 'include' })
      .then((r) => r.json())
      .then((d: { registered?: boolean }) => {
        setOwnerPasskeyRegistered(Boolean(d?.registered));
      })
      .catch(() => {});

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

  useEffect(() => {
    if (!showOwnerAccess) return;
    let cancelled = false;
    setOwnerStatus('loading');
    fetch('/api/owner/status', { credentials: 'include' })
      .then((r) => r.json())
      .then((data: { configured?: boolean; source?: string }) => {
        if (cancelled) return;
        setOwnerStatus(data?.source === 'unset' || data?.configured === false ? 'unset' : 'ready');
      })
      .catch(() => {
        if (!cancelled) setOwnerStatus('ready');
      });
    return () => {
      cancelled = true;
    };
  }, [showOwnerAccess]);

  const verifyAndCompleteCodeLogin = async (
    codeHash: string,
    fallbackMask: string,
    options?: { verifiedPasskeyCredId?: string }
  ): Promise<boolean> => {
    // Bind strictly to the physical phone (hardware/OS fingerprint across browsers — NO IP check)
    const phone = await computePhoneIdentity();
    const localMeta = loadLocalPasskeyMeta();

    // 1) Check server-side owner codes vault first (no Google sync required)
    try {
      const vaultResp = await fetch('/api/codes/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codeHash,
          deviceId: phone.deviceId,
          deviceFingerprint: phone.deviceFingerprint,
          deviceLabel: phone.deviceLabel,
          verifiedPasskeyCredId: options?.verifiedPasskeyCredId || '',
        }),
      });
      const vaultData = (await vaultResp.json().catch(() => ({}))) as {
        found?: boolean;
        ok?: boolean;
        error?: string;
        record?: {
          codeHash: string;
          mask?: string;
          label?: string;
          expiresAt?: string | null;
          durationDays?: number | null;
          receiverType?: string;
          deviceLabel?: string;
          passkeyCredId?: string;
        };
      };
      if (vaultData.found) {
        if (!vaultData.ok || !vaultData.record) {
          setError(vaultData.error || 'كود الدخول غير صالح.');
          return false;
        }
        const rec = vaultData.record;
        let passkeyActive = Boolean(
          options?.verifiedPasskeyCredId ||
            (rec.passkeyCredId && localMeta?.codeHash === codeHash && localMeta.credId === rec.passkeyCredId)
        );
        if (!options?.verifiedPasskeyCredId && !rec.passkeyCredId) {
          try {
            const supported = bioSupported || (await isBiometricSupported());
            if (supported) {
              const bioRes = await registerPhoneBiometric({
                codeHash,
                userLabel: rec.label || 'مستخدم',
                appName: config.appName || 'EditSat',
              });
              if (bioRes.ok) {
                await fetch('/api/codes/passkey', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    codeHash,
                    deviceFingerprint: phone.deviceFingerprint,
                    passkeyCredId: bioRes.meta.credId,
                    passkeyLabel: bioRes.meta.label,
                  }),
                }).catch(() => {});
                setPasskeyMeta(bioRes.meta);
                passkeyActive = true;
              }
            }
          } catch {
            // Proceed into app even if user cancels or browser blocks WebAuthn
          }
        }
        onAuthenticated({
          mode: 'code',
          label: rec.label || 'مستخدم',
          codeHash,
          mask: rec.mask || fallbackMask,
          expiresAt: rec.expiresAt ?? null,
          durationDays: typeof rec.durationDays === 'number' ? rec.durationDays : null,
          receiverType: rec.receiverType || 'الكل',
          deviceLabel: phone.deviceLabel || rec.deviceLabel,
          passkeyEnabled: passkeyActive,
        });
        return true;
      }
    } catch {
      // Fall through to legacy Firestore lookup if vault endpoint is unreachable
    }

    // 2) Seamless fallback for older Firestore-stored codes
    const ref = doc(db, 'accessCodes', codeHash);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      setError('كود الدخول غير صحيح أو تم حذفه.');
      return false;
    }

    const data = snap.data() as FirestoreCodeDoc;

    if (!data.active) {
      setError('تم إيقاف هذا الكود من الإدارة.');
      return false;
    }

    if (data.expiresAt && data.expiresAt.toMillis() < Date.now()) {
      setError('انتهت صلاحية الكود.');
      return false;
    }

    // Bind strictly to the physical phone (hardware/OS fingerprint across browsers — NO IP check)
    const storedFp = (data.deviceFingerprint || '').trim();
    const storedDeviceId = (data.deviceId || '').trim();

    if (storedFp) {
      if (storedFp !== phone.deviceFingerprint) {
        setError('هذا الكود مرتبط بهاتف آخر ولا يمكن استخدامه على هذا الجهاز.');
        return false;
      }
    } else if (storedDeviceId && storedDeviceId !== phone.deviceId) {
      setError('هذا الكود مرتبط بهاتف آخر.');
      return false;
    }

    if (options?.verifiedPasskeyCredId && data.passkeyCredId && data.passkeyCredId !== options.verifiedPasskeyCredId) {
      setError('بصمة الهاتف غير مطابقة لهذا الكود. ادخل بالكود ثم أعد تفعيل البصمة.');
      return false;
    }

    const updatePayload: Record<string, unknown> = {
      deviceId: phone.deviceId,
      deviceFingerprint: storedFp || phone.deviceFingerprint,
      deviceLabel: phone.deviceLabel,
      lastUsedAt: serverTimestamp(),
    };

    await updateDoc(ref, updatePayload);

    let passkeyActive = Boolean(
      options?.verifiedPasskeyCredId ||
        (data.passkeyCredId && localMeta?.codeHash === codeHash && localMeta.credId === data.passkeyCredId)
    );

    // Auto-enroll phone biometric on the user's first login (never block login if canceled/unsupported)
    if (!options?.verifiedPasskeyCredId && !data.passkeyCredId) {
      try {
        const supported = bioSupported || (await isBiometricSupported());
        if (supported) {
          const bioRes = await registerPhoneBiometric({
            codeHash,
            userLabel: data.label || 'مستخدم',
            appName: config.appName || 'EditSat',
          });
          if (bioRes.ok) {
            await updateDoc(ref, {
              passkeyCredId: bioRes.meta.credId,
              passkeyLabel: bioRes.meta.label,
              lastUsedAt: serverTimestamp(),
            });
            setPasskeyMeta(bioRes.meta);
            passkeyActive = true;
          }
        }
      } catch {
        // Proceed into app even if user cancels or browser blocks WebAuthn
      }
    }

    onAuthenticated({
      mode: 'code',
      label: data.label || 'مستخدم',
      codeHash,
      mask: data.mask || fallbackMask,
      expiresAt: data.expiresAt ? data.expiresAt.toDate().toISOString() : null,
      durationDays: typeof data.durationDays === 'number' ? data.durationDays : null,
      receiverType: data.receiverType || 'الكل',
      deviceLabel: phone.deviceLabel,
      passkeyEnabled: passkeyActive,
    });
    return true;
  };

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
      await verifyAndCompleteCodeLogin(codeHash, maskAccessCode(normalized));
    } catch {
      setError('تعذّر التحقق الآن. تأكد من اتصالك بالإنترنت ثم حاول مجدداً.');
    } finally {
      setLoading(false);
    }
  };

  const handleOwnerBiometricLogin = async () => {
    setError('');
    if (!ownerPasskeyRegistered) {
      setError(
        bioSupported
          ? 'لم يتم تفعيل بصمة المالك بعد. ادخل بحساب Google أو الباسورد ثم فعّل البصمة من صفحة المالك.'
          : 'البصمة غير مدعومة في هذا المتصفح. ادخل بحساب Google أو الباسورد.'
      );
      return;
    }
    setBioLoading(true);
    try {
      const res = await loginOwnerWithPasskey();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onAuthenticated({ mode: 'owner', label: 'المالك' }, res.token);
    } catch {
      setError('تعذّر التحقق ببصمة المدير الآن.');
    } finally {
      setBioLoading(false);
    }
  };

  const handleOwnerGoogleLogin = async () => {
    setError('');
    setOwnerGoogleLoading(true);
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (!res.user.emailVerified || !isOwnerEmail(res.user.email)) {
        await signOut(auth).catch(() => {});
        setError('هذا الحساب غير مصرح له بالدخول كمالك.');
        return;
      }

      let ownerToken: string | undefined;
      try {
        const idToken = await res.user.getIdToken();
        const resp = await fetch('/api/owner/google-login', {
          method: 'POST',
          credentials: 'include',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
        });
        if (resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as { token?: string };
          if (data.token) ownerToken = data.token;
        }
      } catch {
        // Fallback smoothly: Firebase Auth verified owner still unlocks Owner Panel
      }

      onAuthenticated(
        {
          mode: 'owner',
          label: 'المالك',
          ownerEmail: res.user.email || '',
          ownerUid: res.user.uid,
        },
        ownerToken
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/popup-blocked|popup-closed-by-user/i.test(msg)) {
        setError('تم إغلاق نافذة Google أو حظرها. اسمح بالنوافذ المنبثقة وحاول مجدداً.');
      } else if (/unauthorized-domain/i.test(msg)) {
        setError('النطاق الحالي غير مضاف في إعدادات تسجيل دخول Google.');
      } else {
        setError('تعذّر تسجيل الدخول بحساب Google. حاول مرة أخرى.');
      }
    } finally {
      setOwnerGoogleLoading(false);
    }
  };

  const handleBiometricLogin = async () => {
    setError('');
    if (!passkeyMeta && ownerPasskeyRegistered) {
      await handleOwnerBiometricLogin();
      return;
    }
    if (!passkeyMeta) {
      setError('ادخل بالكود أولاً لتفعيل البصمة.');
      return;
    }
    if (!bioSupported) {
      setError('البصمة غير مدعومة في هذا المتصفح.');
      return;
    }
    setBioLoading(true);
    try {
      const authRes = await authenticateWithPhoneBiometric(passkeyMeta);
      if (!authRes.ok) {
        setError(authRes.error);
        return;
      }
      await verifyAndCompleteCodeLogin(passkeyMeta.codeHash, '••••', {
        verifiedPasskeyCredId: authRes.credId,
      });
    } catch {
      setError('تعذّر التحقق بالبصمة الآن. حاول الدخول بالكود.');
    } finally {
      setBioLoading(false);
    }
  };

  const handleOwnerPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const pw = ownerPassword.trim();
    if (!pw) {
      setError('أدخل باسورد المالك.');
      return;
    }
    if (ownerStatus === 'unset') {
      if (pw.length < 4 || pw.length > 64) {
        setError('يجب أن يكون الباسورد بين 4 و64 حرفاً أو رقماً.');
        return;
      }
      if (pw !== ownerConfirmPassword.trim()) {
        setError('كلمتا المرور غير متطابقتين.');
        return;
      }
    }

    if (!isNativeApiConfigured()) {
      setError(
        'لم يتم ضبط رابط الخادم المنشور (VITE_API_BASE_URL) في هذه النسخة. انشر الخادم أولاً ثم أعد بناء APK.'
      );
      return;
    }

    setOwnerLoading(true);
    try {
      const endpoint = ownerStatus === 'unset' ? '/api/owner/setup' : '/api/owner/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pw }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        error?: string;
        needsSetup?: boolean;
        code?: string;
      };
      if (data.needsSetup) {
        setOwnerStatus('unset');
        setError(data.error || 'لم يتم تعيين باسورد المالك بعد.');
        return;
      }
      if (!resp.ok || !data.token) {
        setError(
          data.error ||
            'تعذّر الاتصال بخادم التطبيق. تأكد من الإنترنت ومن نشر التطبيق.'
        );
        return;
      }
      setOwnerPassword('');
      setOwnerConfirmPassword('');
      onAuthenticated(
        {
          mode: 'owner',
          label: 'المالك',
        },
        data.token
      );
    } catch {
      setError('تعذّر الاتصال بخادم التطبيق. تأكد من الإنترنت ومن نشر التطبيق.');
    } finally {
      setOwnerLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-3 sm:p-6 bg-[var(--sat-canvas)]">
      {/* Main centered card */}
      <div className="w-full max-w-md mx-auto">
        <div className="relative sat-card rounded-3xl p-5 sm:p-6 shadow-sm">
          {/* Dark-mode toggle inside the card frame */}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="تبديل المظهر"
            className="absolute top-3.5 left-3.5 h-9 w-9 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] flex items-center justify-center hover:brightness-95 active:scale-95 transition cursor-pointer z-10"
          >
            {isDark ? <Sun className="w-4 h-4 sat-text-accent" /> : <Moon className="w-4 h-4 sat-text-primary" />}
          </button>

          <div className="flex flex-col items-center text-center mb-3.5 pt-1">
            <button
              type="button"
              onClick={registerSecretTap}
              aria-label={config.appName}
              className="rounded-2xl bg-white px-3 py-1.5 shadow-sm border border-slate-200/80 active:scale-95 transition select-none cursor-pointer"
            >
              <img
                src="/logo-editsat.png"
                alt={config.appName}
                className="h-14 sm:h-16 w-auto max-w-[190px] object-contain"
                draggable={false}
              />
            </button>
            <h1 className="sr-only">{config.appName}</h1>
          </div>

          <form onSubmit={handleCodeSubmit} className="space-y-3">
            <div>
              <label htmlFor="access-code-input" className="block text-xs font-bold mb-1">
                كود الدخول
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--sat-text-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="access-code-input"
                  type="text"
                  dir="ltr"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="SAT-XXXX-XXXX"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full min-h-[44px] pr-10 pl-4 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-sm sm:text-base font-semibold tracking-wider text-[var(--sat-text)] focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-[var(--sat-danger-soft)] border border-[var(--sat-danger)]/25 px-3 py-2 text-xs sm:text-sm font-medium sat-text-danger leading-snug break-words">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || bioLoading || ownerLoading || !codeInput.trim()}
              className="w-full min-h-[44px] rounded-xl sat-btn-primary text-sm font-bold flex items-center justify-center gap-2 transition disabled:opacity-60 active:scale-[0.99] cursor-pointer"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>دخول</span>
            </button>
          </form>

          <button
            type="button"
            onClick={handleBiometricLogin}
            disabled={bioLoading || loading || ownerLoading}
            className="w-full mt-2.5 min-h-[44px] rounded-xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)] sat-text-primary text-sm font-bold flex items-center justify-center gap-2 hover:brightness-95 transition disabled:opacity-60 active:scale-[0.99] cursor-pointer"
          >
            {bioLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Fingerprint className="w-4 h-4" />
            )}
            <span>الدخول بالبصمة</span>
          </button>

          {showOwnerAccess && (
            <form onSubmit={handleOwnerPasswordSubmit} className="mt-3.5 pt-3.5 border-t border-[var(--sat-border)] space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold sat-text-primary">
                <ShieldCheck className="w-4 h-4" />
                <span>{ownerStatus === 'unset' ? 'إعداد باسورد المالك' : 'دخول المالك'}</span>
              </div>

              {ownerStatus === 'loading' ? (
                <div className="min-h-[40px] flex items-center justify-center">
                  <Loader2 className="w-5 h-5 animate-spin sat-text-primary" />
                </div>
              ) : (
                <>
                  <div className="relative">
                    <input
                      type={showOwnerPw ? 'text' : 'password'}
                      dir="ltr"
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder={ownerStatus === 'unset' ? 'اختر باسورد جديد' : 'باسورد المالك'}
                      autoComplete="current-password"
                      className="w-full min-h-[42px] pl-10 pr-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOwnerPw((v) => !v)}
                      aria-label={showOwnerPw ? 'إخفاء' : 'إظهار'}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--sat-text-muted)] cursor-pointer"
                    >
                      {showOwnerPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {ownerStatus === 'unset' && (
                    <input
                      type={showOwnerPw ? 'text' : 'password'}
                      dir="ltr"
                      value={ownerConfirmPassword}
                      onChange={(e) => setOwnerConfirmPassword(e.target.value)}
                      placeholder="تأكيد الباسورد"
                      autoComplete="new-password"
                      className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
                    />
                  )}

                  <button
                    type="submit"
                    disabled={ownerLoading || ownerGoogleLoading || bioLoading || !ownerPassword.trim()}
                    className="w-full min-h-[42px] rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-bold flex items-center justify-center gap-2 hover:brightness-95 transition disabled:opacity-60 cursor-pointer"
                  >
                    {ownerLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 sat-text-primary" />
                    )}
                    <span>{ownerStatus === 'unset' ? 'حفظ والدخول' : 'دخول المالك'}</span>
                  </button>
                </>
              )}

              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={ownerGoogleLoading || ownerLoading || bioLoading}
                  onClick={handleOwnerGoogleLogin}
                  className="min-h-[40px] px-2.5 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface)] text-xs font-bold flex items-center justify-center gap-1.5 hover:brightness-95 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
                >
                  {ownerGoogleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin sat-text-primary" />
                  ) : (
                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                  )}
                  <span className="truncate">حساب جوجل</span>
                </button>
                <button
                  type="button"
                  disabled={bioLoading || ownerLoading || ownerGoogleLoading}
                  onClick={handleOwnerBiometricLogin}
                  className="min-h-[40px] px-2.5 rounded-xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)] sat-text-primary text-xs font-bold flex items-center justify-center gap-1.5 hover:brightness-95 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
                >
                  {bioLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4 shrink-0" />}
                  <span className="truncate">بصمة المالك</span>
                </button>
              </div>
            </form>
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
    </div>
  );
};
