// HiShot Tally — Success / Receipt Screen

import { useState } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@shared/components';
import { Button } from '@shared/components';
import { useElection } from '@shared/hooks/useApi';
import api from '@shared/hooks/useApi';
import { formatJalali } from '@shared/utils';
import { CheckCircle, Copy, Check, Search, ShieldCheck } from 'lucide-react';
import { clearOtpSession } from '../lib/otpSession';

interface SuccessLocationState {
  receipt_code?: string;
  submitted_date?: string;
  already_voted?: boolean;
  message?: string;
}

export function SuccessScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const location = useLocation();
  const { showToast } = useToast();
  const { data: election, isLoading } = useElection(electionSlug!);
  const locationState = (location.state as SuccessLocationState | null) ?? {};

  const [copied, setCopied] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const participation = election?.voter_participation;
  // The receipt code is only known when coming from a fresh finalize. An
  // idempotent retry ("already recorded") or the already-voted login path
  // returns no receipt, which is not a failure.
  const receiptCode = locationState.receipt_code ?? '';
  const alreadyVoted =
    locationState.already_voted === true || (!receiptCode && participation?.already_voted === true);
  const submittedDate = locationState.submitted_date || participation?.submitted_date || '';

  const copyReceipt = async () => {
    if (!receiptCode) return;
    try {
      await navigator.clipboard.writeText(receiptCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      showToast({ type: 'success', title: 'کد پیگیری کپی شد' });
    } catch {
      showToast({ type: 'error', title: 'خطا در کپی کردن' });
    }
  };

  const goToReceipt = () => {
    if (receiptCode) {
      navigate(`/${electionSlug}/receipt/${encodeURIComponent(receiptCode)}`);
    } else {
      navigate(`/${electionSlug}/receipt`);
    }
  };

  // Clear the voter session on the server (cookies are HttpOnly), then reset
  // cached voter data and return to the login screen.
  const handleDone = async () => {
    if (isLoggingOut || !electionSlug) return;
    setIsLoggingOut(true);
    try {
      await api.post(`/elections/${electionSlug}/auth/logout`);
    } catch {
      // Idempotent endpoint; even if the request fails finish the local logout.
    } finally {
      clearOtpSession();
      queryClient.clear();
      window.location.href = `${import.meta.env.BASE_URL}${electionSlug}/login`;
    }
  };

  if (isLoading) {
    return <div className="flex-1 flex items-center justify-center p-4"><div className="animate-spin h-8 w-8 border-2 border-[var(--color-primary)] border-t-transparent rounded-full" /></div>;
  }

  if (!election) {
    return <div className="flex-1 flex items-center justify-center p-4 text-center">انتخاب یافت نشد</div>;
  }

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Success Animation */}
        <div className="text-center mb-8">
          <div className="w-24 h-24 rounded-full bg-[var(--color-success)]/10 flex items-center justify-center mx-auto mb-6 animate-pulse">
            <CheckCircle className="h-12 w-12 text-[var(--color-success)]" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-[var(--color-text)] mb-2">
            {alreadyVoted && !receiptCode ? 'رأی شما پیش‌تر ثبت شده است' : 'رای شما ثبت شد'}
          </h1>
          <p className="text-[var(--color-text-muted)]">
            {alreadyVoted && !receiptCode
              ? 'رأی شما در این انتخاب ثبت شده و امکان ثبت مجدد وجود ندارد. ممنون از مشارکت شما.'
              : 'ممنون از مشارکت شما در انتخاب هیئت مدیره'}
          </p>
        </div>

        {/* Receipt Card */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6 mb-6">
          {receiptCode ? (
            <>
              <div className="text-center mb-6">
                <h3 className="font-semibold text-[var(--color-text)]">کد پیگیری</h3>
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">این کد برای تأیید ثبت رأی نگه دارید</p>
              </div>

              <div className="bg-[var(--color-bg)] rounded-xl p-4 mb-4 text-center relative">
                <code className="font-mono text-2xl font-bold text-[var(--color-text)] persian-digits tracking-widest select-all" dir="ltr">
                  {receiptCode}
                </code>
                <button
                  onClick={copyReceipt}
                  className="absolute top-2 left-2 p-1 text-[var(--color-text-muted)] hover:text-[var(--color-primary)] transition-colors rounded"
                  aria-label="کپی کد پیگیری"
                >
                  {copied ? (
                    <Check className="h-5 w-5 text-[var(--color-success)]" />
                  ) : (
                    <Copy className="h-5 w-5" />
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-start gap-3 mb-4 rounded-xl bg-[var(--color-bg)] p-4">
              <ShieldCheck className="h-5 w-5 text-[var(--color-success)] flex-shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-sm text-[var(--color-text-muted)]">
                {alreadyVoted
                  ? 'رأی شما قبلاً ثبت شده است. کد پیگیری فقط هنگام ثبت اولیه نمایش داده می‌شد؛ برای اطمینان از ثبت رأی می‌توانید از صفحه بررسی کد پیگیری استفاده کنید.'
                  : 'ثبت رأی شما انجام شد، اما کد پیگیری در دسترس نیست. برای اطمینان، وضعیت رأی خود را از صفحه بررسی کد پیگیری جویا شوید.'}
              </p>
            </div>
          )}

          <div className={submittedDate ? 'grid grid-cols-2 gap-4 text-sm' : 'text-sm'}>
            {submittedDate && (
              <div className="text-center p-3 bg-[var(--color-bg)] rounded-lg">
                <p className="text-[var(--color-text-muted)]">تاریخ</p>
                <p className="font-medium text-[var(--color-text)] persian-digits">
                  {formatJalali(submittedDate)}
                </p>
              </div>
            )}
            <div className="text-center p-3 bg-[var(--color-bg)] rounded-lg">
              <p className="text-[var(--color-text-muted)]">انتخاب</p>
              <p className="font-medium text-[var(--color-text)] text-sm truncate">
                {election.title}
              </p>
            </div>
          </div>
        </div>

        {/* Next Steps */}
        <div className="bg-[var(--color-info)]/10 border border-[var(--color-info)]/20 rounded-xl p-4 mb-6">
          <div className="flex items-start gap-3">
            <svg className="h-5 w-5 text-[var(--color-info)] flex-shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div>
              <h4 className="font-semibold text-[var(--color-text)]">چه کاری می‌توانید انجام دهید؟</h4>
              <ul className="mt-2 text-sm text-[var(--color-text-muted)] space-y-1">
                {receiptCode && <li>• کد پیگیری را در جای امنی نگه دارید</li>}
                <li>• می‌توانید از صفحه بررسی کد پیگیری، از ثبت رأی خود اطمینان حاصل کنید</li>
                <li>• این صفحه را می‌توانید ببندید</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="space-y-3">
          <Button variant="secondary" fullWidth onClick={goToReceipt} iconLeft={<Search className="h-4 w-4" />}>
            بررسی کد پیگیری
          </Button>
          {receiptCode && (
            <Button variant="secondary" fullWidth onClick={copyReceipt} iconLeft={<Copy className="h-4 w-4" />}>
              {copied ? 'کپی شد ✓' : 'کپی کد پیگیری'}
            </Button>
          )}
          <Button fullWidth onClick={handleDone} loading={isLoggingOut}>
            خروج
          </Button>
        </div>

        <p className="mt-6 text-center text-sm text-[var(--color-text-muted)]">
          می‌توانید این صفحه را ببندید. رای شما با موفقیت ثبت شده است.
        </p>
      </div>
    </div>
  );
}
