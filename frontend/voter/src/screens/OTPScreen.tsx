// HiShot Tally — OTP Verification Screen

import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@shared/components';
import { Button, OTPInput } from '@shared/components';
import { useRequestOtp, useVerifyOtp, useElection } from '@shared/hooks/useApi';
import { formatMobileForDisplay, toPersianDigits } from '@shared/utils';
import { AlertCircle, Clock, Loader2 } from 'lucide-react';
import {
  clearOtpSession,
  readDevOtpCode,
  readOtpPhone,
  saveDevOtpCode,
  saveOtpPhone,
} from '../lib/otpSession';
import { getApiErrorMessage } from '../lib/apiError';

export function OTPScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const { showToast } = useToast();
  const { data: election, isLoading } = useElection(electionSlug!);
  const verifyOtp = useVerifyOtp(electionSlug!);
  const requestOtp = useRequestOtp(electionSlug!);

  // Get phone from navigation state, falling back to sessionStorage (survives
  // a reload so "resend" still knows the number).
  const locationState = location.state as { phone?: string; resendCooldown?: number } | null;
  const phone = locationState?.phone || readOtpPhone() || '';

  const [code, setCode] = useState('');
  // The login request already started the server-side resend cooldown; show
  // the countdown immediately so the first resend click is not rejected.
  const [resendCooldown, setResendCooldown] = useState(() => {
    const initial = locationState?.resendCooldown;
    return typeof initial === 'number' && initial > 0 ? initial : 0;
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(() =>
    import.meta.env.DEV ? readDevOtpCode() : null
  );
  // Guards against duplicate verify requests (typing completion + button click).
  const verifyingRef = useRef(false);

  // Countdown timer
  useEffect(() => {
    if (resendCooldown > 0) {
      const timer = setInterval(() => {
        setResendCooldown((prev) => Math.max(0, prev - 1));
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [resendCooldown]);

  const handleVerify = async (submittedCode?: string) => {
    const value = (submittedCode ?? code).trim();
    if (value.length !== 6 || verifyingRef.current) return;

    verifyingRef.current = true;
    setIsSubmitting(true);
    try {
      const result = await verifyOtp.mutateAsync({ code: value });
      // The code has been consumed; never show the dev hint again for this step.
      clearOtpSession();
      setDevCode(null);
      // The voter now has a session: refresh participation/status so the
      // layout and protected screens see the authenticated state immediately.
      void queryClient.invalidateQueries({ queryKey: ['election-status', electionSlug] });
      void queryClient.invalidateQueries({ queryKey: ['election', electionSlug] });
      void queryClient.invalidateQueries({ queryKey: ['voter-dashboard', electionSlug] });
      void queryClient.invalidateQueries({ queryKey: ['draft', electionSlug] });
      if (result.already_voted) {
        navigate(`/${electionSlug}/success`, { state: { already_voted: true } });
      } else {
        navigate(`/${electionSlug}/candidates`);
      }
    } catch {
      // Inline OTP error below + shared mutation toast handle this.
    } finally {
      verifyingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown > 0 || requestOtp.isPending || isSubmitting) return;

    const phoneToUse = phone || readOtpPhone() || '';
    if (!phoneToUse) {
      showToast({
        type: 'error',
        title: 'شماره موبایل در دسترس نیست',
        message: 'لطفاً به صفحه ورود بازگردید و شماره موبایل را دوباره وارد کنید.',
      });
      return;
    }

    try {
      const result = await requestOtp.mutateAsync({ phone: phoneToUse });
      const newDevCode = import.meta.env.DEV ? (result.dev_code ?? null) : null;
      saveOtpPhone(phoneToUse);
      saveDevOtpCode(newDevCode);
      setDevCode(newDevCode);
      // The previous code may no longer be the one we want the voter to use.
      setCode('');
      verifyOtp.reset();
      const cooldown =
        typeof result.resend_cooldown === 'number' && result.resend_cooldown > 0
          ? result.resend_cooldown
          : 60;
      setResendCooldown(cooldown);
      showToast({
        type: 'success',
        title: 'کد مجدداً ارسال شد',
      });
    } catch {
      // The shared mutation hook shows the backend's Persian error message
      // (including rate-limit/cooldown errors).
    }
  };

  // Only update the code; auto-submit is driven by OTPInput's onComplete so we
  // never verify the previous (stale) value or fire two requests at once.
  const handleCodeChange = (value: string) => {
    setCode(value);
    if (verifyOtp.isError) verifyOtp.reset();
  };

  // Election state handling
  if (isLoading) {
    return <div className="flex-1 flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-[var(--color-primary)]" /></div>;
  }

  if (!election) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 text-center">
        <AlertCircle className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" />
        <h2 className="text-xl font-semibold">انتخاب یافت نشد</h2>
      </div>
    );
  }

  const verifyErrorMessage = verifyOtp.isError
    ? getApiErrorMessage(verifyOtp.error, 'کد وارد شده نادرست است')
    : undefined;

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-[var(--color-primary)]/10 flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-[var(--color-primary)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-[var(--color-text)]">تایید کد یک‌بار مصرف</h1>
          <p className="mt-2 text-[var(--color-text-muted)]">
            {phone ? (
              <>
                کد ۶ رقمی به شماره <span className="font-mono persian-digits">{formatMobileForDisplay(phone)}</span> ارسال شد
              </>
            ) : (
              'کد ۶ رقمی به شماره موبایل شما ارسال شد'
            )}
          </p>
        </div>

        {/* Dev-only OTP hint (backend only returns dev_code in development + mock SMS) */}
        {import.meta.env.DEV && devCode && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-[var(--color-info)]/30 bg-[var(--color-info)]/10 p-4 text-center"
          >
            <p className="text-sm text-[var(--color-text-muted)]">کد تایید آزمایشی</p>
            <p
              dir="ltr"
              className="mt-1 font-mono text-2xl font-bold tracking-[0.35em] text-[var(--color-info)] select-all"
            >
              {devCode}
            </p>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              این کد فقط در محیط توسعه نمایش داده می‌شود
            </p>
          </div>
        )}

        {/* OTP Input */}
        <form onSubmit={(e) => { e.preventDefault(); void handleVerify(); }} className="space-y-6">
          <OTPInput
            length={6}
            value={code}
            onChange={handleCodeChange}
            onComplete={(value) => { void handleVerify(value); }}
            disabled={isSubmitting}
            autoFocus
            error={isSubmitting ? undefined : verifyErrorMessage}
            aria-label="کد تایید"
          />

          {/* Resend Timer */}
          <div className="text-center">
            {resendCooldown > 0 ? (
              <div className="flex items-center justify-center gap-2 text-[var(--color-text-muted)]">
                <Clock className="h-4 w-4" />
                <span>ارسال مجدد در </span>
                <span className="font-mono persian-digits">{toPersianDigits(resendCooldown)}</span>
                <span> ثانیه</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleResend}
                className="text-[var(--color-primary)] hover:underline text-sm font-medium"
                disabled={isSubmitting || requestOtp.isPending}
              >
                {requestOtp.isPending ? 'در حال ارسال…' : 'کد را دریافت نکردید؟ ارسال مجدد'}
              </button>
            )}
          </div>

          <Button
            type="submit"
            fullWidth
            loading={isSubmitting}
            size="lg"
            className="py-3"
            disabled={code.length !== 6 || isSubmitting}
          >
            تأیید و ورود
          </Button>
        </form>

        {/* Help */}
        <div className="mt-8 pt-6 border-t border-[var(--color-border)] text-center space-y-2">
          <p className="text-sm text-[var(--color-text-muted)]">
            کد منقضی شده است؟{' '}
            <button
              type="button"
              onClick={handleResend}
              disabled={resendCooldown > 0 || requestOtp.isPending}
              className="text-[var(--color-primary)] hover:underline disabled:opacity-50 disabled:no-underline"
            >
              مجدداً ارسال کنید
            </button>
          </p>
          <p className="text-sm text-[var(--color-text-muted)]">
            شماره موبایل اشتباه است؟{' '}
            <Link to={`/${electionSlug}/login`} className="text-[var(--color-primary)] hover:underline">
              تغییر شماره موبایل
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
