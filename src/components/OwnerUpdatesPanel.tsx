import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { BellRing, CheckCircle2, Download, Loader2, Send, ShieldAlert, Sparkles } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  APP_VERSION,
  compareVersions,
  isSafeHttpUrl,
  isValidSemverLike,
  normalizeVersion,
} from '../lib/appVersion';
import { auth, db, isOwnerEmail } from '../lib/firebase';
import { isLocalApkToken, isStandaloneApkMode } from '../lib/localApkAuth';
import type { AppUpdateNotice } from '../types';

interface OwnerUpdatesPanelProps {
  ownerToken?: string | null;
  hasFirebaseOwnerAuth?: boolean;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const DEFAULT_NOTICE: AppUpdateNotice = {
  enabled: false,
  latestVersion: '1.1.0',
  title: 'يتوفر تحديث جديد لتطبيق EditSat',
  changelog: '',
  downloadUrl: '',
  required: false,
  publishedAt: '',
};

export const OwnerUpdatesPanel: React.FC<OwnerUpdatesPanelProps> = ({
  ownerToken = null,
  hasFirebaseOwnerAuth = false,
  onToast,
}) => {
  const [notice, setNotice] = useState<AppUpdateNotice>(DEFAULT_NOTICE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadCurrent = async () => {
      setLoading(true);
      let loaded: AppUpdateNotice | null = null;

      if (!isStandaloneApkMode()) {
        try {
          const resp = await fetch(`/api/app-update?t=${Date.now()}`, {
            cache: 'no-store',
          });
          if (resp.ok) {
            const ct = resp.headers.get('content-type') || '';
            if (ct.includes('application/json')) {
              const data = (await resp.json()) as Partial<AppUpdateNotice>;
              if (typeof data?.latestVersion === 'string' && data.latestVersion.trim()) {
                loaded = {
                  enabled: Boolean(data.enabled),
                  latestVersion: normalizeVersion(data.latestVersion),
                  title: data.title?.trim() || DEFAULT_NOTICE.title,
                  changelog: data.changelog || '',
                  downloadUrl: data.downloadUrl || '',
                  required: Boolean(data.required),
                  publishedAt: data.publishedAt || '',
                };
              }
            }
          }
        } catch {
          // Fallback to Firestore below
        }
      }

      if (!loaded) {
        try {
          const snap = await getDoc(doc(db, 'appUpdates', 'latest'));
          if (snap.exists()) {
            const data = snap.data() as Partial<AppUpdateNotice>;
            loaded = {
              enabled: Boolean(data.enabled),
              latestVersion: normalizeVersion(String(data.latestVersion || '1.0.0')),
              title: String(data.title || DEFAULT_NOTICE.title),
              changelog: String(data.changelog || ''),
              downloadUrl: String(data.downloadUrl || ''),
              required: Boolean(data.required),
              publishedAt: String(data.publishedAt || ''),
            };
          }
        } catch {
          // Keep defaults if offline
        }
      }

      if (!cancelled && loaded) {
        setNotice(loaded);
      }
      if (!cancelled) setLoading(false);
    };

    void loadCurrent();
    return () => {
      cancelled = true;
    };
  }, []);

  const versionIsValid = isValidSemverLike(notice.latestVersion);
  const urlIsValid = !notice.downloadUrl.trim() || isSafeHttpUrl(notice.downloadUrl);
  const isNewerThanCurrent =
    versionIsValid && compareVersions(notice.latestVersion, APP_VERSION) > 0;

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedVersion = normalizeVersion(notice.latestVersion);
    if (!isValidSemverLike(cleanedVersion)) {
      onToast('أدخل رقم إصدار صحيح مثل 1.1.0', 'error');
      return;
    }
    const cleanedUrl = notice.downloadUrl.trim();
    if (cleanedUrl && !isSafeHttpUrl(cleanedUrl)) {
      onToast('رابط التحميل يجب أن يبدأ بـ https:// أو http://', 'error');
      return;
    }

    const payload: AppUpdateNotice = {
      enabled: notice.enabled,
      latestVersion: cleanedVersion,
      title: notice.title.trim() || DEFAULT_NOTICE.title,
      changelog: notice.changelog.trim().slice(0, 1200),
      downloadUrl: cleanedUrl,
      required: notice.required,
      publishedAt: new Date().toISOString(),
    };

    setSaving(true);
    let serverOk = false;
    let firestoreOk = false;
    let lastError = '';

    // 1) Save to live backend server when configured (for /api/app-update)
    if (!isStandaloneApkMode() && !isLocalApkToken(ownerToken)) {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (ownerToken) {
          headers.Authorization = `Bearer ${ownerToken}`;
        } else if (auth.currentUser) {
          const idToken = await auth.currentUser.getIdToken();
          headers.Authorization = `Bearer ${idToken}`;
        }

        const resp = await fetch('/api/owner/app-update', {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify(payload),
        });
        if (resp.ok) {
          serverOk = true;
        } else {
          const errData = (await resp.json().catch(() => ({}))) as { error?: string };
          lastError = errData.error || 'تعذّر الحفظ على الخادم.';
        }
      } catch {
        lastError = 'تعذّر الوصول إلى الخادم حالياً.';
      }
    } else {
      lastError = 'إرسال إشعارات التحديث لجميع الهواتف يتطلب ربط التطبيق بخادم أو فتح لوحة المالك من المتصفح بحساب Google.';
    }

    // 2) Save to Firestore appUpdates/latest (instant real-time push to all installed APKs & web users)
    const currentUser = auth.currentUser;
    const canWriteFirestore = Boolean(
      hasFirebaseOwnerAuth && currentUser && currentUser.emailVerified && isOwnerEmail(currentUser.email)
    );
    if (canWriteFirestore && currentUser) {
      try {
        await setDoc(doc(db, 'appUpdates', 'latest'), {
          enabled: payload.enabled,
          latestVersion: payload.latestVersion,
          title: payload.title,
          changelog: payload.changelog,
          downloadUrl: payload.downloadUrl,
          required: payload.required,
          publishedAt: payload.publishedAt,
          updatedAt: serverTimestamp(),
          updatedBy: currentUser.uid,
        });
        firestoreOk = true;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'تعذّر الحفظ في Firestore.';
      }
    }

    setSaving(false);

    if (serverOk || firestoreOk) {
      setNotice(payload);
      const channels = [serverOk ? 'الخادم' : '', firestoreOk ? 'المزامنة الفورية' : '']
        .filter(Boolean)
        .join(' و ');
      onToast(
        payload.enabled
          ? `تم نشر إشعار الإصدار v${payload.latestVersion} لجميع المستخدمين عبر ${channels}.`
          : `تم إيقاف إشعار التحديث بنجاح عبر ${channels}.`,
        'success'
      );
      return;
    }

    onToast(lastError || 'سجّل الدخول بحساب Google المالك أو تحقق من اتصال الخادم.', 'error');
  };

  if (loading) {
    return (
      <div className="sat-card rounded-2xl p-8 flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin sat-text-primary" />
      </div>
    );
  }

  return (
    <form onSubmit={handlePublish} className="sat-card rounded-2xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sat-border)] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl sat-btn-primary flex items-center justify-center shrink-0">
            <BellRing className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold">إشعارات التحديث لجميع المستخدمين</h3>
            <p className="text-xs text-[var(--sat-text-muted)]">
              أرسل إشعار تحديث إجباري أو اختياري يصل فوراً للويب ونسخة APK المثبتة.
            </p>
          </div>
        </div>
        <div className="rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] px-3 py-1.5 text-xs font-bold">
          الإصدار الحالي: <span dir="ltr" className="font-mono-data sat-text-primary">v{APP_VERSION}</span>
        </div>
      </div>

      {/* Enable Toggle */}
      <label className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] p-3.5 cursor-pointer">
        <div>
          <div className="text-sm font-extrabold">تفعيل إشعار التحديث</div>
          <div className="text-xs text-[var(--sat-text-muted)]">
            عند التفعيل سيظهر التنبيه تلقائياً لكل من يملك إصداراً أقدم من الرقم المحدد.
          </div>
        </div>
        <input
          type="checkbox"
          checked={notice.enabled}
          onChange={(e) => setNotice((prev) => ({ ...prev, enabled: e.target.checked }))}
          className="h-5 w-5 accent-[#0B57D0] cursor-pointer shrink-0"
        />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-bold mb-1.5">رقم الإصدار الجديد</label>
          <input
            type="text"
            dir="ltr"
            value={notice.latestVersion}
            onChange={(e) => setNotice((prev) => ({ ...prev, latestVersion: e.target.value }))}
            placeholder="1.1.0"
            className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] font-mono-data text-sm font-bold focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
          />
          {!versionIsValid && (
            <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-400">
              صيغة غير صحيحة — استخدم مثلاً 1.1.0
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold mb-1.5">نوع التحديث</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setNotice((prev) => ({ ...prev, required: false }))}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                !notice.required
                  ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] sat-text-primary'
                  : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>اختياري</span>
            </button>
            <button
              type="button"
              onClick={() => setNotice((prev) => ({ ...prev, required: true }))}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                notice.required
                  ? 'border-red-500 bg-red-500/15 text-red-600 dark:text-red-400'
                  : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)]'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>إجباري</span>
            </button>
          </div>
        </div>
      </div>

      <div>
        <label className="block text-xs font-bold mb-1.5">عنوان الإشعار</label>
        <input
          type="text"
          maxLength={120}
          value={notice.title}
          onChange={(e) => setNotice((prev) => ({ ...prev, title: e.target.value }))}
          placeholder="يتوفر تحديث جديد لتطبيق EditSat"
          className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
        />
      </div>

      <div>
        <label className="block text-xs font-bold mb-1.5">رابط تحميل النسخة الجديدة (APK)</label>
        <div className="relative">
          <Download className="w-4 h-4 text-[var(--sat-text-muted)] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="url"
            dir="ltr"
            maxLength={500}
            value={notice.downloadUrl}
            onChange={(e) => setNotice((prev) => ({ ...prev, downloadUrl: e.target.value }))}
            placeholder="https://github.com/.../app-debug.apk"
            className="w-full min-h-[44px] pr-10 pl-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] font-mono-data text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
          />
        </div>
        {!urlIsValid && (
          <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-400">
            يجب أن يبدأ الرابط بـ https:// أو http://
          </p>
        )}
      </div>

      <div>
        <label className="block text-xs font-bold mb-1.5">أهم التعديلات (سطر لكل ميزة)</label>
        <textarea
          rows={4}
          maxLength={1200}
          value={notice.changelog}
          onChange={(e) => setNotice((prev) => ({ ...prev, changelog: e.target.value }))}
          placeholder={'تحسين سرعة الاتصال بالخادم\nإضافة دخول المالك بحساب Google\nإصلاحات وتحسينات في الأداء'}
          className="w-full p-3 rounded-xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--sat-primary)]"
        />
      </div>

      {/* Live behavior indicator */}
      <div
        className={`rounded-2xl border p-3 text-xs font-semibold flex items-start gap-2 ${
          notice.enabled && isNewerThanCurrent
            ? notice.required
              ? 'border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300'
              : 'border-[var(--sat-primary)]/35 bg-[var(--sat-primary-soft)] sat-text-primary'
            : 'border-[var(--sat-border)] bg-[var(--sat-surface-muted)] text-[var(--sat-text-muted)]'
        }`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          {!notice.enabled
            ? 'إشعار التحديث متوقف حالياً ولن يظهر للمستخدمين.'
            : !isNewerThanCurrent
            ? `الإصدار المدخل (v${normalizeVersion(notice.latestVersion || '0')}) ليس أعلى من الإصدار الحالي (v${APP_VERSION})، لذا لن يظهر للمستخدمين على هذا الإصدار.`
            : notice.required
            ? `سيظهر تنبيه إجباري لجميع مستخدمي الإصدارات الأقدم من v${normalizeVersion(notice.latestVersion)} ويمنع الاستخدام حتى التحديث.`
            : `سيظهر تنبيه اختياري مع زر «لاحقاً» لجميع مستخدمي الإصدارات الأقدم من v${normalizeVersion(notice.latestVersion)}.`}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        {notice.publishedAt && (
          <span className="text-[11px] text-[var(--sat-text-muted)]">
            آخر نشر: {new Date(notice.publishedAt).toLocaleString('ar-EG')}
          </span>
        )}
        <button
          type="submit"
          disabled={saving || !versionIsValid || !urlIsValid}
          className="min-h-[44px] px-6 rounded-xl sat-btn-primary text-sm font-extrabold inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer mr-auto"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>{notice.enabled ? 'نشر إشعار التحديث للجميع' : 'حفظ الإيقاف'}</span>
        </button>
      </div>
    </form>
  );
};
