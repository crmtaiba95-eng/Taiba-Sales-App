import React from 'react';
import { User } from 'firebase/auth';
import { LockKeyhole, LogIn, LogOut, ShieldAlert } from 'lucide-react';
import { BOOTSTRAPPED_SUPERVISOR_EMAIL } from '../data/taibaDefaults';

interface SalesAuthGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  authError: string | null;
  unauthorizedEmail: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  title: string;
  subtitle: string;
}

export const SalesAuthGate: React.FC<SalesAuthGateProps> = ({
  firebaseUser,
  authLoading,
  authError,
  unauthorizedEmail,
  onSignIn,
  onSignOut,
  title,
  subtitle,
}) => {
  return (
    <section className="bg-white border border-[#DDE5E1] rounded-2xl p-8 md:p-12 max-w-2xl mx-auto text-center space-y-5">
      <div className="w-14 h-14 rounded-2xl bg-[#154035]/10 text-[#154035] flex items-center justify-center mx-auto">
        {unauthorizedEmail ? (
          <ShieldAlert className="w-7 h-7 text-[#B45309]" />
        ) : (
          <LockKeyhole className="w-7 h-7" />
        )}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-[#154035]">
          بوابة الموظفين المعتمدة · شركة طيبة للمحروقات
        </p>
        <h2 className="font-display font-bold text-2xl text-[#1A2421]">{title}</h2>
        <p className="text-sm text-[#4B5B55] leading-relaxed max-w-lg mx-auto">
          {subtitle}
        </p>
      </div>

      {authError && (
        <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#DC2626]/30 text-xs text-[#991B1B] text-right">
          {authError}
        </div>
      )}

      {unauthorizedEmail ? (
        <div className="bg-[#FFFBEB] border border-[#F59E0B]/40 rounded-xl p-4 text-right space-y-2 text-xs text-[#78350F]">
          <p className="font-bold">
            الحساب الحالي ({unauthorizedEmail}) غير مضاف بعد إلى قائمة فريق المبيعات.
          </p>
          <p>
            يرجى تسجيل الدخول بحساب مشرف التشغيل ({BOOTSTRAPPED_SUPERVISOR_EMAIL}) أو طلب إضافة بريدك الإلكتروني من قسم «حسابات فريق المبيعات» داخل لوحة أسعار التشغيل.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={onSignOut}
              className="px-4 py-2 text-xs font-semibold text-[#1A2421] bg-white border border-[#DDE5E1] hover:bg-[#FAFBFB] rounded-lg inline-flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل الخروج والتبديل لحساب آخر</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 pt-1">
          <button
            type="button"
            disabled={authLoading}
            onClick={onSignIn}
            className="px-6 py-3 text-sm font-semibold text-white bg-[#154035] hover:bg-[#0F2F27] disabled:opacity-60 rounded-xl inline-flex items-center gap-2.5 transition-colors"
          >
            <LogIn className="w-4 h-4" />
            <span>
              {authLoading
                ? 'جاري التحقق من الحساب...'
                : firebaseUser
                ? 'تحديث التحقق من الصلاحيات'
                : 'تسجيل الدخول بحساب فريق المبيعات (Google)'}
            </span>
          </button>
          <p className="text-[11px] text-[#5D6B67]">
            حساب مشرف التشغيل الافتراضي المعتمد: <span className="font-mono-code" dir="ltr">{BOOTSTRAPPED_SUPERVISOR_EMAIL}</span>
          </p>
        </div>
      )}
    </section>
  );
};
