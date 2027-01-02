import { doc, getDoc, serverTimestamp, Timestamp, updateDoc } from 'firebase/firestore';
import { Delete, Eye, EyeOff, Fingerprint, KeyRound, Loader2, Moon, ShieldCheck, Sun } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import {
  isNativeApiConfigured,
  isNativeCapacitorRuntime,
} from '../lib/apiBridge';
import {
  hasLocalOwnerPassword,
  hydrateLocalOwnerAuth,
  isLocalOwnerBiometricEnabled,
  isNativeBiometricAvailable,
  isStandaloneApkMode,
  loginLocalOwnerWithBiometric,
  setupLocalOwnerPassword,
  updateLocalCode,
  verifyLocalCode,
  verifyLocalOwnerPassword,
} from '../lib/localApkAuth';
import { db } from '../lib/firebase';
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

  // Hidden owner login (5 rapid taps on logo, Ctrl+Shift+O, or ?owner=1)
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
  const [activeOwnerField, setActiveOwnerField] = useState<'password' | 'confirm'>('password');
  const [showOwnerPw, setShowOwnerPw] = useState(false);
  const [ownerLoading, setOwnerLoading] = useState(false);
  const [ownerPasskeyRegistered, setOwnerPasskeyRegistered] = useState(() =>
    isStandaloneApkMode() ? isLocalOwnerBiometricEnabled() : false
  );
  const apiReady = isNativeApiConfigured();
  const isNativeApk = isNativeCapacitorRuntime();
  const standaloneApk = isNativeApk && !apiReady;

  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const registerSecretTap = () => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      setShowOwnerAccess(true);
      setError('');
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 2500);
  };

  useEffect(() => {
    isBiometricSupported().then(setBioSupported).catch(() => setBioSupported(false));
    restoreLocalPasskeyMeta()
      .then((m) => {
        if (m) setPasskeyMeta(m);
      })
      .catch(() => {});
    if (isStandaloneApkMode()) {
      isNativeBiometricAvailable()
        .then((avail) => {
          if (avail) setBioSupported(true);
        })
        .catch(() => {});
      setOwnerPasskeyRegistered(isLocalOwnerBiometricEnabled());
      hydrateLocalOwnerAuth()
        .then(({ hasPassword, bioEnabled }) => {
          setOwnerPasskeyRegistered(bioEnabled);
          setOwnerStatus((prev) => (prev === 'loading' ? (hasPassword ? 'ready' : 'unset') : hasPassword ? 'ready' : prev));
        })
        .catch(() => {});
    } else {
      fetch('/api/owner/passkey-status', { credentials: 'include' })
        .then((r) => r.json())
        .then((d: { registered?: boolean }) => {
          setOwnerPasskeyRegistered(Boolean(d?.registered));
        })
        .catch(() => {});
    }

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
    if (standaloneApk) {
      setOwnerStatus(hasLocalOwnerPassword() ? 'ready' : 'unset');
      return;
    }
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
  }, [showOwnerAccess, standaloneApk]);

  const verifyAndCompleteCodeLogin = async (
    codeHash: string,
    fallbackMask: string,
    options?: { verifiedPasskeyCredId?: string }
  ): Promise<boolean> => {
    // Bind strictly to the physical phone (hardware/OS fingerprint across browsers — NO IP check)
    const phone = await computePhoneIdentity();
    const localMeta = loadLocalPasskeyMeta();

    // 1) In standalone APK mode (no external server), verify against local device vault first
    if (isStandaloneApkMode()) {
      const localRes = verifyLocalCode({
        codeHash,
        deviceId: phone.deviceId,
        deviceFingerprint: phone.deviceFingerprint,
        deviceLabel: phone.deviceLabel,
        verifiedPasskeyCredId: options?.verifiedPasskeyCredId,
      });
      if (localRes.found) {
        if (!localRes.ok) {
          setError(localRes.error);
          return false;
        }
        const rec = localRes.record;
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
                updateLocalCode(codeHash, {
                  passkeyCredId: bioRes.meta.credId,
                  passkeyLabel: bioRes.meta.label,
                });
                setPasskeyMeta(bioRes.meta);
                passkeyActive = true;
              }
            }
          } catch {
            // proceed even if biometric prompt canceled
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
    } else {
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
    if (standaloneApk) {
      if (!isLocalOwnerBiometricEnabled()) {
        setError('فعّل بصمة المدير من لوحة المالك أولاً.');
        return;
      }
      setBioLoading(true);
      try {
        const res = await loginLocalOwnerWithBiometric();
        if (!res.ok) {
          setError(res.error);
          return;
        }
        onAuthenticated({ mode: 'owner', label: 'المالك' }, res.token);
      } finally {
        setBioLoading(false);
      }
      return;
    }
    if (!ownerPasskeyRegistered) {
      setError(
        bioSupported
          ? 'لم يتم تفعيل بصمة المالك بعد. ادخل بالباسورد ثم فعّل البصمة من صفحة المالك.'
          : 'البصمة غير مدعومة في هذا المتصفح. ادخل بالباسورد.'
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

  const handleBiometricLogin = async () => {
    setError('');
    if (!passkeyMeta && ownerPasskeyRegistered) {
      await handleOwnerBiometricLogin();
      return;
    }
    if (!passkeyMeta) {
      setError('ادخل بالكود أو افتح دخول المالك لتفعيل البصمة أولاً.');
      return;
    }
    if (!bioSupported) {
      setError('أضف بصمة أو قفل شاشة في إعدادات الهاتف أولاً.');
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

    // Standalone APK mode: verify/set PBKDF2-salted owner password locally on device with zero server requests
    if (standaloneApk) {
      setOwnerLoading(true);
      try {
        const res =
          ownerStatus === 'unset'
            ? await setupLocalOwnerPassword(pw)
            : await verifyLocalOwnerPassword(pw);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setOwnerStatus('ready');
        setOwnerPassword('');
        setOwnerConfirmPassword('');
        onAuthenticated(
          {
            mode: 'owner',
            label: 'المالك',
          },
          res.token
        );
      } finally {
        setOwnerLoading(false);
      }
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

  const MAX_OWNER_PIN_LEN = 24;

  const appendOwnerDigit = useCallback(
    (digit: string) => {
      if (ownerLoading || bioLoading || ownerStatus === 'loading') return;
      setError('');
      if (ownerStatus === 'unset' && activeOwnerField === 'confirm') {
        setOwnerConfirmPassword((prev) => (prev.length < MAX_OWNER_PIN_LEN ? prev + digit : prev));
      } else {
        setOwnerPassword((prev) => (prev.length < MAX_OWNER_PIN_LEN ? prev + digit : prev));
      }
    },
    [activeOwnerField, bioLoading, ownerLoading, ownerStatus]
  );

  const backspaceOwnerDigit = useCallback(() => {
    if (ownerLoading || bioLoading || ownerStatus === 'loading') return;
    setError('');
    if (ownerStatus === 'unset' && activeOwnerField === 'confirm') {
      setOwnerConfirmPassword((prev) => prev.slice(0, -1));
    } else {
      setOwnerPassword((prev) => prev.slice(0, -1));
    }
  }, [activeOwnerField, bioLoading, ownerLoading, ownerStatus]);

  const clearOwnerDigits = useCallback(() => {
    if (ownerLoading || bioLoading || ownerStatus === 'loading') return;
    setError('');
    if (ownerStatus === 'unset' && activeOwnerField === 'confirm') {
      setOwnerConfirmPassword('');
    } else {
      setOwnerPassword('');
    }
  }, [activeOwnerField, bioLoading, ownerLoading, ownerStatus]);

  useEffect(() => {
    if (!showOwnerAccess || ownerStatus === 'loading') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.id === 'access-code-input') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendOwnerDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspaceOwnerDigit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clearOwnerDigits();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showOwnerAccess, ownerStatus, appendOwnerDigit, backspaceOwnerDigit, clearOwnerDigits]);

  const keypadDigits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-4 sm:p-6 bg-[var(--sat-canvas)]">
      {/* Main centered card */}
      <div className="w-full max-w-[460px] mx-auto">
        <div className="relative sat-card rounded-3xl p-7 sm:p-9 shadow-lg">
          {/* Dark-mode toggle inside the card frame */}
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="تبديل المظهر"
            className="absolute top-4 left-4 h-11 w-11 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] flex items-center justify-center hover:brightness-95 active:scale-95 transition cursor-pointer z-10"
          >
            {isDark ? <Sun className="w-5 h-5 sat-text-accent" /> : <Moon className="w-5 h-5 sat-text-primary" />}
          </button>

          <div className="flex flex-col items-center text-center mb-6 pt-2">
            <button
              type="button"
              onClick={registerSecretTap}
              aria-label={config.appName}
              className="rounded-2xl bg-white px-5 py-2.5 shadow-sm border border-slate-200/80 active:scale-95 transition select-none cursor-pointer"
            >
              <img
                src="/logo-editsat.png"
                alt={config.appName}
                className="h-[88px] sm:h-[96px] w-auto max-w-[260px] object-contain"
                draggable={false}
              />
            </button>
            <h1 className="sr-only">{config.appName}</h1>
          </div>

          <form onSubmit={handleCodeSubmit} className="space-y-4">
            <div>
              <label htmlFor="access-code-input" className="block text-[15px] font-bold mb-2">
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
                  className="w-full min-h-[52px] pr-11 pl-4 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-center font-mono-data text-base font-semibold tracking-wider text-[var(--sat-text)] focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl bg-[var(--sat-danger-soft)] border border-[var(--sat-danger)]/25 px-3.5 py-3 text-sm font-medium sat-text-danger leading-relaxed break-words">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || bioLoading || ownerLoading || !codeInput.trim()}
              className="w-full min-h-[52px] rounded-xl sat-btn-primary text-base font-bold flex items-center justify-center gap-2 transition disabled:opacity-60 active:scale-[0.99] cursor-pointer"
            >
              {loading && <Loader2 className="w-5 h-5 animate-spin" />}
              <span>دخول</span>
            </button>
          </form>

          <button
            type="button"
            onClick={handleBiometricLogin}
            disabled={bioLoading || loading || ownerLoading}
            className="w-full mt-3 min-h-[48px] rounded-xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)] sat-text-primary text-[15px] font-bold flex items-center justify-center gap-2 hover:brightness-95 transition disabled:opacity-60 active:scale-[0.99] cursor-pointer"
          >
            {bioLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Fingerprint className="w-5 h-5" />
            )}
            <span>الدخول بالبصمة</span>
          </button>

          {showOwnerAccess && (
            <form onSubmit={handleOwnerPasswordSubmit} className="mt-4 pt-4 border-t border-[var(--sat-border)] space-y-3 sat-fade-in">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold sat-text-primary">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>دخول المالك</span>
                </div>
                {ownerStatus !== 'loading' && (
                  <button
                    type="button"
                    onClick={() => setShowOwnerPw((v) => !v)}
                    aria-label={showOwnerPw ? 'إخفاء' : 'إظهار'}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-lg border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-[11px] font-bold text-[var(--sat-text-muted)] hover:text-[var(--sat-text)] cursor-pointer transition"
                  >
                    {showOwnerPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showOwnerPw ? 'إخفاء' : 'إظهار'}</span>
                  </button>
                )}
              </div>

              {ownerStatus === 'loading' ? (
                <div className="min-h-[44px] flex items-center justify-center">
                  <Loader2 className="w-5 h-5 animate-spin sat-text-primary" />
                </div>
              ) : (
                <>
                  <div className={ownerStatus === 'unset' ? 'grid grid-cols-1 gap-2' : ''}>
                    <div
                      onClick={() => setActiveOwnerField('password')}
                      className={`relative rounded-xl border transition cursor-pointer ${
                        activeOwnerField === 'password' || ownerStatus !== 'unset'
                          ? 'border-[var(--sat-primary)] ring-2 ring-[var(--sat-primary)]/20 bg-[var(--sat-surface-muted)]'
                          : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/70'
                      }`}
                    >
                      <input
                        type={showOwnerPw ? 'text' : 'password'}
                        dir="ltr"
                        readOnly
                        inputMode="none"
                        value={ownerPassword}
                        onFocus={() => setActiveOwnerField('password')}
                        placeholder={ownerStatus === 'unset' ? 'اختر باسورد جديد' : 'أدخل باسورد المالك'}
                        autoComplete="off"
                        className="w-full min-h-[48px] px-4 rounded-xl bg-transparent text-center font-mono-data text-xl font-bold tracking-[0.28em] text-[var(--sat-text)] placeholder:text-xs placeholder:font-sans placeholder:tracking-normal placeholder:text-[var(--sat-text-muted)] focus:outline-none cursor-pointer select-none"
                      />
                    </div>

                    {ownerStatus === 'unset' && (
                      <div
                        onClick={() => setActiveOwnerField('confirm')}
                        className={`relative rounded-xl border transition cursor-pointer ${
                          activeOwnerField === 'confirm'
                            ? 'border-[var(--sat-primary)] ring-2 ring-[var(--sat-primary)]/20 bg-[var(--sat-surface-muted)]'
                            : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/70'
                        }`}
                      >
                        <input
                          type={showOwnerPw ? 'text' : 'password'}
                          dir="ltr"
                          readOnly
                          inputMode="none"
                          value={ownerConfirmPassword}
                          onFocus={() => setActiveOwnerField('confirm')}
                          placeholder="تأكيد الباسورد"
                          autoComplete="off"
                          className="w-full min-h-[48px] px-4 rounded-xl bg-transparent text-center font-mono-data text-xl font-bold tracking-[0.28em] text-[var(--sat-text)] placeholder:text-xs placeholder:font-sans placeholder:tracking-normal placeholder:text-[var(--sat-text-muted)] focus:outline-none cursor-pointer select-none"
                        />
                      </div>
                    )}
                  </div>

                  {/* Built-in Numeric Keypad (prevents Android soft keyboard popup) */}
                  <div
                    dir="ltr"
                    role="group"
                    aria-label="لوحة الأرقام"
                    className="grid grid-cols-3 gap-2 pt-0.5 select-none"
                  >
                    {keypadDigits.map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => appendOwnerDigit(digit)}
                        disabled={ownerLoading || bioLoading}
                        className="sat-keypad-btn min-h-[50px] rounded-xl font-mono-data text-xl font-bold text-[var(--sat-text)] flex items-center justify-center disabled:opacity-50 cursor-pointer touch-manipulation"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={clearOwnerDigits}
                      disabled={ownerLoading || bioLoading}
                      aria-label="مسح الكل"
                      className="sat-keypad-btn min-h-[50px] rounded-xl text-xs font-extrabold sat-text-danger flex items-center justify-center disabled:opacity-50 cursor-pointer touch-manipulation"
                    >
                      مسح
                    </button>
                    <button
                      type="button"
                      onClick={() => appendOwnerDigit('0')}
                      disabled={ownerLoading || bioLoading}
                      className="sat-keypad-btn min-h-[50px] rounded-xl font-mono-data text-xl font-bold text-[var(--sat-text)] flex items-center justify-center disabled:opacity-50 cursor-pointer touch-manipulation"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      onClick={backspaceOwnerDigit}
                      disabled={ownerLoading || bioLoading}
                      aria-label="حذف رقم"
                      className="sat-keypad-btn min-h-[50px] rounded-xl sat-text-primary flex items-center justify-center disabled:opacity-50 cursor-pointer touch-manipulation"
                    >
                      <Delete className="w-5 h-5" />
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={
                      ownerLoading ||
                      bioLoading ||
                      !ownerPassword.trim() ||
                      (ownerStatus === 'unset' && !ownerConfirmPassword.trim())
                    }
                    className="w-full min-h-[50px] rounded-xl sat-btn-primary text-[15px] font-bold flex items-center justify-center gap-2 transition disabled:opacity-55 active:scale-[0.99] cursor-pointer"
                  >
                    {ownerLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                    <span>{ownerStatus === 'unset' ? 'حفظ والدخول' : 'دخول المالك'}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={bioLoading || ownerLoading}
                onClick={handleOwnerBiometricLogin}
                className="w-full min-h-[50px] px-4 rounded-xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)] sat-text-primary text-[15px] font-bold flex items-center justify-center gap-2 hover:brightness-95 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
              >
                {bioLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Fingerprint className="w-5 h-5 shrink-0" />}
                <span>بصمة المالك</span>
              </button>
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
