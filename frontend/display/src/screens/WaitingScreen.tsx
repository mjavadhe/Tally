// HiShot Tally — Display Waiting Screen
//
// Public waiting page: polls GET /elections/{slug}/status. When the token is
// present in the query string (…/display/waiting/{slug}?token=…) it hands over
// to the results screen as soon as the election is open/closed/finalized,
// preserving the token. Without a token it just shows the countdown/state and
// links back to the token entry page.

import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, Loader2, RotateCcw } from 'lucide-react';
import { WaitingPanel, useDisplayElectionStatus } from '../components/WaitingPanel';
import { isResultsReadyState } from '../api';

export function WaitingScreen() {
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const [searchParams] = useSearchParams();
  const slug = electionSlug ?? '';
  const token = searchParams.get('token')?.trim() ?? '';

  const { data: election, isLoading, error, refetch } = useDisplayElectionStatus(slug);

  if (isLoading && !election) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="text-center">
          <Loader2 className="h-12 w-12 text-[var(--color-primary)] animate-spin mx-auto mb-4" aria-hidden="true" />
          <p className="text-[var(--color-text-muted)]">در حال بارگذاری…</p>
        </div>
      </div>
    );
  }

  if (!election) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <AlertCircle className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2">انتخاب یافت نشد</h2>
          <p className="text-[var(--color-text-muted)] mb-6">
            {error
              ? 'اطلاعات این انتخاب در دسترس نیست. لطفاً اتصال خود را بررسی کرده و دوباره تلاش کنید.'
              : 'این انتخاب وجود ندارد یا لینک آن نامعتبر است.'}
          </p>
          <div className="flex items-center justify-center gap-3">
            {error && (
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface)] transition-colors"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                تلاش مجدد
              </button>
            )}
            <Link
              to="/display/"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--color-primary)] text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] transition-colors"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
              ورود به صفحه نمایش
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Results are available and we know which election the token belongs to:
  // hand over to the results screen (the token is kept in the URL).
  if (token && isResultsReadyState(election.state)) {
    return (
      <Navigate
        to={`/display/results/${encodeURIComponent(slug)}/${encodeURIComponent(token)}`}
        replace
      />
    );
  }

  return (
    <WaitingPanel
      slug={slug}
      title={election.title}
      state={election.state}
      stale={!!error}
      onRetry={() => refetch()}
      footer={
        <div className="mt-6 text-sm text-[var(--color-text-muted)]">
          {token ? (
            <p>پس از آغاز یا پایان رای‌دهی، به‌صورت خودکار به صفحه نتایج منتقل می‌شوید.</p>
          ) : (
            <p>
              برای مشاهده نتایج، توکن نمایش را وارد کنید.{' '}
              <Link to="/display/" className="text-[var(--color-primary)] hover:underline font-medium">
                ورود به صفحه نمایش
              </Link>
            </p>
          )}
        </div>
      }
    />
  );
}
