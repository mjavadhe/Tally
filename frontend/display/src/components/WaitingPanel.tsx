// HiShot Tally — Hall Display Waiting Panel
//
// Shared waiting UI for states in which live numbers must not be shown yet
// (scheduled / draft / configured / paused) or when the admin disabled live
// results while voting is open. It polls the public election status for the
// schedule/countdown and candidate/voter counts; the caller polls the live
// endpoint so the panel disappears automatically once results become visible.

import { useEffect, useState, memo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Lock, Loader2, RotateCcw, Shield, Vote } from 'lucide-react';
import { formatJalaliDateTime, toPersianDigits } from '@shared/utils';
import {
  DISPLAY_POLL_INTERVAL_MS,
  electionStateLabel,
  fetchElectionStatus,
  type DisplayElectionStatus,
} from '../api';

/** Public election status polled every 5s (shared cache with the waiting screen). */
export function useDisplayElectionStatus(slug: string) {
  return useQuery<DisplayElectionStatus>({
    queryKey: ['display-election-status', slug],
    queryFn: () => fetchElectionStatus(slug),
    enabled: !!slug,
    refetchInterval: DISPLAY_POLL_INTERVAL_MS,
    refetchIntervalInBackground: true,
    staleTime: 2_000,
    structuralSharing: true,
    retry: 1,
  });
}

export interface WaitingPanelProps {
  slug: string;
  title: string;
  state: string;
  /** State is `open` but the admin disabled live results: hide all numbers. */
  resultsHidden?: boolean;
  /** Last live poll failed; we are still showing the previous state. */
  stale?: boolean;
  onRetry?: () => void;
  /** Extra content rendered below the auto-refresh note (e.g. back-to-entry link). */
  footer?: React.ReactNode;
}

function StateIcon({ state, className }: { state: string; className?: string }) {
  switch (state) {
    case 'scheduled':
    case 'paused':
      return <Clock className={className} aria-hidden="true" />;
    case 'open':
      return <Vote className={className} aria-hidden="true" />;
    case 'closed':
    case 'finalized':
      return <Shield className={className} aria-hidden="true" />;
    default:
      return <Shield className={className} aria-hidden="true" />;
  }
}

export function WaitingPanel({ slug, title, state, resultsHidden = false, stale = false, onRetry, footer }: WaitingPanelProps) {
  const { data: status } = useDisplayElectionStatus(slug);
  const displayTitle = status?.title || title;
  const stateLabel = electionStateLabel(state);

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl mx-auto text-center">
        {/* Election header */}
        <div className="mb-8">
          <div className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--color-primary)]/10 text-[var(--color-primary)] rounded-full text-sm font-medium mb-4">
            <StateIcon state={resultsHidden ? 'open' : state} className="h-4 w-4" />
            {stateLabel}
          </div>
          <h1 className="text-3xl lg:text-4xl font-bold text-[var(--color-text)] mb-3">{displayTitle}</h1>
          <p className="text-[var(--color-text-muted)] text-lg">نمایش زنده نتایج در سالن</p>
        </div>

        {/* Waiting / status card */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-8 mb-8">
          {resultsHidden ? (
            <div className="flex flex-col items-center gap-4">
              <div className="w-24 h-24 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center">
                <Lock className="h-12 w-12 text-[var(--color-primary)]" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-bold text-[var(--color-text)]">نتایج پس از پایان انتخابات</h2>
              <p className="text-[var(--color-text-muted)]">
                نمایش نتایج زنده برای این انتخاب غیرفعال است. نتایج بلافاصله پس از پایان رای‌دهی به‌صورت خودکار نمایش داده می‌شود.
              </p>
            </div>
          ) : state === 'scheduled' ? (
            status?.scheduled_open_at ? (
              <CountdownTimer targetIso={status.scheduled_open_at} />
            ) : (
              <div className="flex flex-col items-center gap-4">
                <div className="w-24 h-24 rounded-full bg-[var(--color-info)]/10 flex items-center justify-center">
                  <Clock className="h-12 w-12 text-[var(--color-info)]" aria-hidden="true" />
                </div>
                <h2 className="text-2xl font-bold text-[var(--color-text)]">رای‌دهی زمان‌بندی شده</h2>
                <p className="text-[var(--color-text-muted)]">زمان آغاز رای‌دهی به‌زودی اعلام می‌شود</p>
              </div>
            )
          ) : state === 'paused' ? (
            <div className="flex flex-col items-center gap-4">
              <div className="w-24 h-24 rounded-full bg-[var(--color-warning)]/10 flex items-center justify-center">
                <Clock className="h-12 w-12 text-[var(--color-warning)]" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-bold text-[var(--color-text)]">رای‌دهی موقتاً متوقف شده است</h2>
              <p className="text-[var(--color-text-muted)]">
                این صفحه به‌صورت خودکار به‌روزرسانی می‌شود و پس از ادامه یا پایان رای‌دهی، وضعیت جدید نمایش داده خواهد شد.
              </p>
            </div>
          ) : state === 'open' ? (
            <div className="flex flex-col items-center gap-4">
              <div className="w-24 h-24 rounded-full bg-[var(--color-success)]/10 flex items-center justify-center animate-pulse">
                <Vote className="h-12 w-12 text-[var(--color-success)]" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-bold text-[var(--color-text)]">رای‌دهی در حال برگزاری است</h2>
              <p className="text-[var(--color-text-muted)]">نتایج زنده به‌صورت خودکار نمایش داده خواهد شد</p>
            </div>
          ) : state === 'closed' || state === 'finalized' ? (
            <div className="flex flex-col items-center gap-4">
              <div className="w-24 h-24 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center">
                <Shield className="h-12 w-12 text-[var(--color-primary)]" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-bold text-[var(--color-text)]">
                {state === 'finalized' ? 'انتخاب نهایی شده است' : 'رای‌دهی به پایان رسیده است'}
              </h2>
              <p className="text-[var(--color-text-muted)]">نتایج نهایی آماده نمایش است</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4">
              <div className="w-24 h-24 rounded-full bg-[var(--color-text-muted)]/10 flex items-center justify-center">
                <Shield className="h-12 w-12 text-[var(--color-text-muted)]" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-bold text-[var(--color-text)]">انتخاب هنوز آماده نشده است</h2>
              <p className="text-[var(--color-text-muted)]">
                این انتخاب هنوز برای رای‌دهی باز نشده است. به‌محض آغاز رای‌دهی، نتایج به‌صورت خودکار نمایش داده می‌شود.
              </p>
            </div>
          )}
        </div>

        {/* Election info */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
          <InfoCard
            icon={<Vote className="h-5 w-5" />}
            label="کاندیداها"
            value={toPersianDigits(status?.candidates_count ?? '—')}
          />
          <InfoCard
            icon={<Shield className="h-5 w-5" />}
            label="رأی‌دهندگان"
            value={toPersianDigits(status?.voters_count ?? '—')}
          />
          <InfoCard
            icon={<Clock className="h-5 w-5" />}
            label="حداکثر انتخاب"
            value={toPersianDigits(status?.max_selections ?? '—')}
          />
        </div>

        {/* Auto-refresh + connection note */}
        <div className="mt-8 text-xs text-[var(--color-text-muted)] flex flex-col items-center gap-3">
          <p className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--color-primary)]" aria-hidden="true" />
            <span>این صفحه هر چند ثانیه به‌صورت خودکار به‌روزرسانی می‌شود</span>
          </p>
          {stale && (
            <div className="flex items-center gap-2 text-[var(--color-danger)]" role="status">
              <span>ارتباط با سرور برقرار نیست؛ در حال تلاش برای اتصال مجدد…</span>
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex items-center gap-1 underline hover:no-underline"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  تلاش مجدد
                </button>
              )}
            </div>
          )}
        </div>
        {footer}
      </div>
    </div>
  );
}

function CountdownTimer({ targetIso }: { targetIso: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const targetMs = new Date(targetIso).getTime();
  if (Number.isNaN(targetMs)) {
    return <p className="text-[var(--color-text-muted)]">زمان آغاز رای‌دهی به‌زودی اعلام می‌شود</p>;
  }

  const timeLeft = Math.max(0, targetMs - now);
  const days = Math.floor(timeLeft / (1000 * 60 * 60 * 24));
  const hours = Math.floor((timeLeft % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((timeLeft % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((timeLeft % (1000 * 60)) / 1000);

  return (
    <div className="flex flex-col items-center gap-4">
      <h2 className="text-2xl font-bold text-[var(--color-text)]">
        {timeLeft > 0 ? 'شروع رای‌دهی در' : 'رای‌دهی به‌زودی آغاز می‌شود'}
      </h2>
      {timeLeft > 0 && (
        <div className="flex gap-2">
          {days > 0 && <TimeUnit value={days} label="روز" />}
          <TimeUnit value={hours} label="ساعت" />
          <TimeUnit value={minutes} label="دقیقه" />
          <TimeUnit value={seconds} label="ثانیه" />
        </div>
      )}
      <p className="text-[var(--color-text-muted)]">تاریخ آغاز: {formatJalaliDateTime(targetIso)}</p>
    </div>
  );
}

const TimeUnit = memo(function TimeUnit({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col items-center">
      <div className="w-16 h-16 bg-[var(--color-bg)] border border-[var(--color-border)] rounded-xl flex items-center justify-center">
        <span className="text-3xl font-bold text-[var(--color-text)]">
          {toPersianDigits(value.toString().padStart(2, '0'))}
        </span>
      </div>
      <span className="text-xs text-[var(--color-text-muted)] mt-1">{label}</span>
    </div>
  );
});

const InfoCard = memo(function InfoCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4">
      <div className="flex items-center justify-center gap-2 text-[var(--color-primary)] mb-2">
        {icon}
      </div>
      <p className="text-2xl font-bold text-[var(--color-text)]">{value}</p>
      <p className="text-xs text-[var(--color-text-muted)]">{label}</p>
    </div>
  );
});
