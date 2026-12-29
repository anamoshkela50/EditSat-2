import {
  ArrowLeft,
  Cpu,
  Download,
  FileUp,
  Globe2,
  KeyRound,
  Languages,
  Smartphone,
  X,
} from 'lucide-react';
import React from 'react';
import type { AppTab } from '../types';

interface GuideModalProps {
  open: boolean;
  appName: string;
  developerName: string;
  onClose: () => void;
  onNavigate: (tab: AppTab) => void;
}

const STEPS: Array<{
  num: string;
  title: string;
  desc: string;
  icon: React.ReactNode;
  tab?: AppTab;
  actionLabel?: string;
  accent?: boolean;
}> = [
  {
    num: '1',
    title: 'رفع ملف القنوات بنفس الترتيب الأصلي',
    desc: 'ارفع أي ملف (.bin / .xml / .rar / .zip / .scm / .tll / lamedb) مع الحفاظ التام على الترتيب واللغة والأقمار بدون تعديل تلقائي.',
    icon: <FileUp className="w-5 h-5" />,
    tab: 'editor',
    actionLabel: 'فتح المحرر',
  },
  {
    num: '2',
    title: 'الدمج والتحويل ونقل الأقمار',
    desc: 'ادمج أكثر من ملف معاً، انقل قمراً كاملاً من ملف لآخر، أو حوّل الصيغ المدعومة بصدق بما فيها شاشات Samsung وLG وSony.',
    icon: <Globe2 className="w-5 h-5" />,
    tab: 'satellites',
    actionLabel: 'الأقمار والترددات',
    accent: true,
  },
  {
    num: '3',
    title: 'موسوعة الأجهزة والسوفتات والشفرات',
    desc: 'استعرض أجهزة الرسيفر والشاشات والسات فيندر، ابحث عن السوفتات وملفات القنوات، وأدر الأكواد وطرق التشفير والقوائم السرية.',
    icon: <Cpu className="w-5 h-5" />,
    tab: 'firmware',
    actionLabel: 'السوفتات والملفات',
  },
  {
    num: '4',
    title: 'أدوات EditSat AI والتراجع الكامل',
    desc: 'افحص الملف قبل الحفظ، اضبط الطبق، حوّل شعار الإقلاع، واسترجع النسخة الأصلية أو تراجع عن أي خطوة من سجل التعديلات.',
    icon: <Download className="w-5 h-5" />,
    tab: 'ai',
    actionLabel: 'فتح أدوات AI',
  },
];

export const GuideModal: React.FC<GuideModalProps> = ({
  open,
  appName,
  developerName,
  onClose,
  onNavigate,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-3 sm:p-5 sat-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto sat-card rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold sat-text-primary">
              دليل استخدام {appName}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--sat-text-muted)] mt-1">
              شرح مبسّط وسريع للوصول إلى جميع مميزات تحرير القنوات والأقمار بسهولة.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الدليل"
            className="p-2 rounded-xl sat-surface-muted hover:brightness-95 transition shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {STEPS.map((step) => (
            <div
              key={step.num}
              className="rounded-2xl border border-[var(--sat-border)] bg-[var(--sat-surface-muted)]/60 p-4 flex flex-col justify-between gap-3 transition hover:border-[var(--sat-primary)]/40"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      step.accent ? 'sat-btn-soft-accent' : 'sat-btn-soft-primary'
                    }`}
                  >
                    {step.icon}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-extrabold text-[var(--sat-text-muted)]">
                      الخطوة {step.num}
                    </span>
                    <h3 className="text-sm font-extrabold text-[var(--sat-text)] leading-tight">
                      {step.title}
                    </h3>
                  </div>
                </div>
                <p className="text-xs text-[var(--sat-text-muted)] leading-relaxed">
                  {step.desc}
                </p>
              </div>
              {step.tab && step.actionLabel && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigate(step.tab!);
                    onClose();
                  }}
                  className="self-start inline-flex items-center gap-1.5 text-xs font-extrabold sat-text-primary hover:underline cursor-pointer"
                >
                  <span>{step.actionLabel}</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Helpful quick tips strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
          <div className="rounded-xl bg-[var(--sat-primary-soft)] px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold sat-text-primary">
            <Languages className="w-4 h-4 shrink-0" />
            <span>تعريب اختياري مع معاينة ورجوع للأصل</span>
          </div>
          <div className="rounded-xl bg-[var(--sat-accent-soft)] px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold sat-text-accent">
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>نسخ وتصدير SoftCam.Key فوراً</span>
          </div>
          <div className="rounded-xl bg-[var(--sat-surface-muted)] px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-[var(--sat-text)]">
            <Smartphone className="w-4 h-4 sat-text-primary shrink-0" />
            <span>يعمل بسلاسة على الكمبيوتر والموبايل</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--sat-border)]">
          <span className="text-xs font-bold sat-text-accent">
            تطوير: {developerName}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-6 rounded-xl sat-btn-primary text-sm font-extrabold cursor-pointer"
          >
            ابدأ الاستخدام
          </button>
        </div>
      </div>
    </div>
  );
};
