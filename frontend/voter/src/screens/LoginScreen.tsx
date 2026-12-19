// HiShot Tally — Login Screen

import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useToast } from '@shared/components';
import { Button, Input } from '@shared/components';
import { useRequestOtp, useElection } from '@shared/hooks/useApi';
import { normalizeIranianMobile, formatMobileForDisplay } from '@shared/utils';
import { Phone, AlertCircle, Search } from 'lucide-react';
import { saveDevOtpCode, saveOtpPhone } from '../lib/otpSession';

export function LoginScreen() {
  const navigate = useNavigate();
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const { showToast } = useToast();
  const { data: election, isLoading } = useElection(electionSlug!);
  const requestOtp = useRequestOtp(electionSlug!);

  const [phone, setPhone] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Handle phone input with Persian digit support
  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setPhone(value);

    // Live normalization preview
    const normalized = normalizeIranianMobile(value);
    setNormalizedPhone(normalized);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!normalizedPhone) {
      showToast({
        type: 'error',
        title: 'شماره موبایل نامعتبر',
        message: 'لطفاً شماره موبایل معتبر وارد کنید',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await requestOtp.mutateAsync({ phone: normalizedPhone });
      const devCode = result.dev_code;
      // Keep the phone for the OTP step (resend after a reload). The dev OTP
      // code is only stored/shown in development; the backend only sends it
      // for the mock SMS provider.
      saveOtpPhone(normalizedPhone);
      saveDevOtpCode(import.meta.env.DEV ? devCode : null);
      navigate(`/${electionSlug}/otp`, {
        state: { phone: normalizedPhone, resendCooldown: result.resend_cooldown },
      });
    } catch {
      // The shared mutation hook shows the backend's Persian error message.
    } finally {
      setIsSubmitting(false);
    }
  };

  // Election not ready states
  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="animate-spin h-8 w-8 border-2 border-[var(--color-primary)] border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!election) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="text-center">
          <AlertCircle className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2">انتخاب یافت نشد</h2>
          <p className="text-[var(--color-text-muted)]">لینک رای‌دهی معتبر نیست</p>
        </div>
      </div>
    );
  }

  // Election state handling
  const isVotable = election.state === 'open';
  const stateMessages: Record<string, { icon: React.ReactNode; title: string; message: string }> = {
    draft: { icon: <div className="w-12 h-12 text-[var(--color-warning)]">⚙️</div>, title: 'انتخاب در حال پیکربندی', message: 'انتخاب هنوز برای رای‌دهی باز نشده است' },
    configured: { icon: <div className="w-12 h-12 text-[var(--color-info)]">🔧</div>, title: 'انتخاب پیکربندی شده', message: 'رای‌دهی به زودی آغاز می‌شود' },
    scheduled: { icon: <div className="w-12 h-12 text-[var(--color-info)]">📅</div>, title: 'رای‌دهی زمان‌بندی شده', message: `رای‌دهی در ${election.scheduled_open_at ? new Date(election.scheduled_open_at).toLocaleString('fa-IR') : 'زمان مشخصی'} آغاز می‌شود` },
    paused: { icon: <AlertCircle className="h-12 w-12 text-[var(--color-warning)]" />, title: 'رای‌دهی متوقف', message: 'رای‌دهی موقتاً متوقف شده است. لطفاً صبر کنید' },
    closed: { icon: <AlertCircle className="h-12 w-12 text-[var(--color-danger)]" />, title: 'رای‌دهی بسته شده', message: 'دوره رای‌دهی به پایان رسیده است' },
    finalized: { icon: <div className="w-12 h-12 text-[var(--color-success)]">✅</div>, title: 'انتخاب نهایی‌سازی شده', message: 'نتایج نهایی منتشر شده است' },
  };

  const stateInfo = stateMessages[election.state];

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Election Logo/Title */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-[var(--color-primary)]/10 flex items-center justify-center mx-auto mb-4">
            {stateInfo?.icon || (
              <svg className="w-8 h-8 text-[var(--color-primary)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            )}
          </div>
          <h1 className="text-2xl font-bold text-[var(--color-text)]">
            {stateInfo?.title || election.title}
          </h1>
          {stateInfo?.message && (
            <p className="mt-2 text-[var(--color-text-muted)]">{stateInfo.message}</p>
          )}
        </div>

        {/* Login Form - only show if election is votable */}
        {isVotable && (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label className="sr-only">شماره موبایل</label>
              <Input
                type="tel"
                value={phone}
                onChange={handlePhoneChange}
                placeholder="۰۹۱۲۳۴۵۶۷۸۹"
                label="شماره موبایل"
                hint="شماره موبایل خود را وارد کنید. فرمت‌های قابل قبول: ۰۹۱۲۳۴۵۶۷۸۹، +۹۸۹۱۲۳۴۵۶۷۸۹، ۹۱۲۳۴۵۶۷۸۹"
                iconLeft={<Phone className="h-5 w-5" />}
                autoComplete="tel"
                inputMode="tel"
                disabled={isSubmitting}
                autoFocus
                error={normalizedPhone === null && phone.length > 0 ? 'فرمت شماره موبایل صحیح نیست' : undefined}
              />
              {normalizedPhone && (
                <p className="mt-2 text-sm text-[var(--color-success)] flex items-center justify-center gap-1">
                  <span className="w-4 h-4">✓</span>
                  <span>شماره شناسایی شده: {formatMobileForDisplay(normalizedPhone)}</span>
                </p>
              )}
            </div>

            <Button
              type="submit"
              fullWidth
              loading={isSubmitting}
              size="lg"
              className="py-3"
            >
              ورود با کد یک‌بار مصرف
            </Button>
          </form>
        )}

        {/* Help Text */}
        <div className="mt-8 pt-6 border-t border-[var(--color-border)] text-center">
          <p className="text-sm text-[var(--color-text-muted)]">
            در صورت مشکل در دریافت کد:
          </p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            تماس با پشتیبانی: ۰۲۱-۸۸۸۸۸۸۸۸
          </p>
          {electionSlug && (
            <Link
              to={`/${electionSlug}/receipt`}
              className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-primary)] hover:underline"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              کد پیگیری دارید؟ صحت ثبت رأی خود را بررسی کنید
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}