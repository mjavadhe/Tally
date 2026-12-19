// HiShot Tally — Voter Landing Screen
// Resolves which election the voter is visiting when the bare /voter/ URL is opened.

import { Link, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Loader2, Vote } from 'lucide-react';
import api from '@shared/hooks/useApi';

interface PublicElection {
  slug: string;
  title: string;
  state: string;
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
}

const STATE_LABELS: Record<string, string> = {
  draft: 'در حال پیکربندی',
  configured: 'پیکربندی‌شده',
  scheduled: 'زمان‌بندی‌شده',
  open: 'رای‌دهی باز',
  paused: 'متوقف',
  closed: 'بسته',
  finalized: 'نهایی‌شده',
};

// Show the elections a voter can interact with first.
const STATE_PRIORITY: Record<string, number> = {
  open: 0,
  scheduled: 1,
  configured: 2,
  paused: 3,
  draft: 4,
  closed: 5,
  finalized: 6,
};

export function ElectionLandingScreen() {
  const { data: elections, isLoading, isError } = useQuery({
    queryKey: ['public-elections'],
    queryFn: async () => (await api.get<PublicElection[]>('/elections')).data,
    staleTime: 30_000,
    retry: 1,
  });

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--color-primary)]" aria-label="در حال بارگذاری" />
      </div>
    );
  }

  if (isError || !elections || elections.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md text-center">
          <AlertCircle className="h-12 w-12 text-[var(--color-warning)] mx-auto mb-4" />
          <h1 className="text-xl font-semibold text-[var(--color-text)] mb-2">
            هنوز انتخاب فعالی وجود ندارد
          </h1>
          <p className="text-sm text-[var(--color-text-muted)]">
            لطفاً لینک اختصاصی رأی‌گیری را از برگزارکننده دریافت کنید.
          </p>
        </div>
      </div>
    );
  }

  // A single election is the common case: go straight to its login screen.
  if (elections.length === 1) {
    return <Navigate to={`/${elections[0].slug}/login`} replace />;
  }

  const sorted = [...elections].sort(
    (a, b) => (STATE_PRIORITY[a.state] ?? 99) - (STATE_PRIORITY[b.state] ?? 99)
  );

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-xl">
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-[var(--color-primary)]/10 flex items-center justify-center mx-auto mb-4">
            <Vote className="h-8 w-8 text-[var(--color-primary)]" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-[var(--color-text)]">
            انتخاب مورد نظر خود را انتخاب کنید
          </h1>
          <p className="mt-2 text-[var(--color-text-muted)]">
            برای ورود به رأی‌گیری، یکی از انتخاب‌های زیر را انتخاب کنید.
          </p>
        </div>

        <ul className="space-y-3">
          {sorted.map((election) => (
            <li key={election.slug}>
              <Link
                to={`/${election.slug}/login`}
                className="flex items-center justify-between gap-4 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 hover:border-[var(--color-primary)]/50 transition-colors"
              >
                <div className="min-w-0">
                  <h2 className="font-semibold text-[var(--color-text)] truncate">
                    {election.title}
                  </h2>
                  <p className="text-sm text-[var(--color-text-muted)]">
                    {STATE_LABELS[election.state] || election.state}
                  </p>
                </div>
                <ArrowLeft className="h-5 w-5 flex-shrink-0 text-[var(--color-primary)]" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
