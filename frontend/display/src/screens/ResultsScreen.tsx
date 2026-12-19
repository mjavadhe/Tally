// HiShot Tally — Display Live Results Screen

import { Link, useParams } from 'react-router-dom';
import { useMemo, memo, useRef, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { cn, toPersianDigits, formatNumber } from '@shared/utils';
import {
  AlertCircle,
  ArrowRight,
  Loader2,
  RotateCcw,
  Shield,
  TrendingUp,
  Trophy,
  Vote,
  WifiOff,
} from 'lucide-react';
import {
  DISPLAY_POLL_INTERVAL_MS,
  electionStateLabel,
  fetchLiveResults,
  getApiErrorMessage,
  isInvalidDisplayTokenError,
  isPreResultState,
  type CandidateResult,
  type LiveResults,
} from '../api';
import { WaitingPanel } from '../components/WaitingPanel';

const COLORS = [
  'var(--color-chart-1)',
  'var(--color-chart-2)',
  'var(--color-chart-3)',
  'var(--color-chart-4)',
  'var(--color-chart-5)',
  'var(--color-chart-6)',
  'var(--color-chart-7)',
  'var(--color-chart-8)',
];

export function ResultsScreen() {
  const { electionSlug, displayToken } = useParams<{ electionSlug: string; displayToken?: string }>();
  const slug = electionSlug ?? '';
  const token = displayToken?.trim() ?? '';
  const hasTarget = !!slug && !!token;

  // Poll the real live-results endpoint every 5 seconds. The token is sent as
  // a query parameter; invalid tokens answer 404, in which case we stop
  // polling and show a friendly error instead of the shared 401 redirect.
  const { data, error, isPending, refetch } = useQuery<LiveResults, AxiosError>({
    queryKey: ['display-results', slug, token],
    queryFn: () => fetchLiveResults(slug, token),
    enabled: hasTarget,
    refetchInterval: (query) => {
      if (!hasTarget) return false;
      const status = query.state.error?.response?.status;
      // Invalid/revoked token: retrying will not help.
      if (status === 404 || status === 403) return false;
      return DISPLAY_POLL_INTERVAL_MS;
    },
    refetchIntervalInBackground: true,
    // Keep data fresh for 2s to avoid immediate refetch on mount/window focus,
    // but still allow the 5s polling interval to work.
    staleTime: 2_000,
    // Only trigger re-render when data actually changes (structural sharing).
    // This prevents flickering when the API returns identical data.
    structuralSharing: true,
    retry: (failureCount, err) => {
      const status = err?.response?.status;
      if (status === 404 || status === 403) return false;
      return failureCount < 1;
    },
  });

  // No token in the URL (e.g. someone opened /display/results/{slug} directly).
  if (!hasTarget) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <Shield className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2">توکن نمایش در لینک موجود نیست</h2>
          <p className="text-[var(--color-text-muted)] mb-6">
            برای مشاهده نتایج زنده، لینک کامل نمایش سالن (شامل توکن) را باز کنید یا توکن را در صفحه ورود وارد نمایید.
          </p>
          <Link
            to="/display/"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--color-primary)] text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] transition-colors"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            ورود به صفحه نمایش
          </Link>
        </div>
      </div>
    );
  }

  // Initial load.
  if (isPending && !data) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="text-center">
          <Loader2 className="h-12 w-12 text-[var(--color-primary)] animate-spin mx-auto mb-4" aria-hidden="true" />
          <p className="text-[var(--color-text-muted)]">در حال بارگذاری نتایج زنده…</p>
        </div>
      </div>
    );
  }

  // An invalid/revoked token (404) always shows the friendly error, even if we
  // still hold results from earlier in this session: the token is no longer
  // allowed to display them.
  if (error && isInvalidDisplayTokenError(error)) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <Shield className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2">توکن نمایش نامعتبر است</h2>
          <p className="text-[var(--color-text-muted)] mb-6">
            {getApiErrorMessage(error, 'توکن نمایش نامعتبر یا منقضی شده است.')}
          </p>
          <Link
            to="/display/"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--color-primary)] text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] transition-colors"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            ورود به صفحه نمایش
          </Link>
        </div>
      </div>
    );
  }

  // No data yet and the request failed: distinguish invalid token from a
  // network/backend error (errors with stale data keep the last results).
  if (!data && error) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="text-center max-w-md">
          <AlertCircle className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2">خطا در دریافت نتایج</h2>
          <p className="text-[var(--color-text-muted)] mb-6">
            {getApiErrorMessage(error, 'ارتباط با سرور برقرار نشد. لطفاً اتصال شبکه را بررسی کرده و دوباره تلاش کنید.')}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--color-primary)] text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] transition-colors"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            تلاش مجدد
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { election, results, totalVotes, totalVoters, participationRate, lastUpdated, showLiveResults } = data;
  const state = election.state;
  // A failed poll keeps the previous data on screen; the status badge and a
  // banner show that the connection is currently lost.
  const connectionLost = !!error;

  // Track when data actually changes (not on every poll) to avoid flickering.
  // React Query's dataUpdatedAt updates on every successful fetch, even with
  // structuralSharing. We use a ref to only update the display timestamp
  // when the data reference actually changes.
  const lastDataRef = useRef(data);
  const lastPollAtRef = useRef<Date>(new Date());

  useEffect(() => {
    // Only update timestamp when data reference changes (new data received)
    if (lastDataRef.current !== data) {
      lastDataRef.current = data;
      lastPollAtRef.current = new Date();
    }
  }, [data]);

  // Stable timestamp that only updates when data actually changes
  const lastPollAt = lastPollAtRef.current;

  // Before results may be shown (scheduled/draft/configured/paused) render the
  // waiting view in place. The live query keeps polling, so the results appear
  // automatically when the election opens/closes/finalizes.
  if (isPreResultState(state)) {
    return (
      <WaitingPanel
        slug={slug}
        title={election.title}
        state={state}
        stale={connectionLost}
        onRetry={() => refetch()}
      />
    );
  }

  // Voting is open but the organizer disabled live results: never reveal
  // numbers. Once the election is closed/finalized results show regardless.
  if (state === 'open' && showLiveResults === false) {
    return (
      <WaitingPanel
        slug={slug}
        title={election.title}
        state={state}
        resultsHidden
        stale={connectionLost}
        onRetry={() => refetch()}
      />
    );
  }

  // Memoize expensive computations to prevent recalculation on every render
  const sortedResults = useMemo<CandidateResult[]>(
    () => [...results].sort((a, b) => a.rank - b.rank),
    [results]
  );

  const winners = useMemo<CandidateResult[]>(
    () => sortedResults.filter((r: CandidateResult) => r.isWinner),
    [sortedResults]
  );

  const maxScore = useMemo<number>(
    () => Math.max(...sortedResults.map((r: CandidateResult) => r.score), 1),
    [sortedResults]
  );

  const totalScore = useMemo<number>(
    () => sortedResults.reduce((sum: number, r: CandidateResult) => sum + (Number.isFinite(r.score) ? r.score : 0), 0),
    [sortedResults]
  );

  // Memoize chart data to prevent Recharts from re-rendering on every parent render
  const chartData = useMemo<
    Array<{ name: string; score: number; votes: number; rank: number; isWinner: boolean; color: string }>
  >(
    () =>
      sortedResults.map((r: CandidateResult, i: number) => ({
        name: r.candidateName,
        score: r.score,
        votes: r.voteCount,
        rank: r.rank,
        isWinner: r.isWinner,
        color: r.isWinner ? 'var(--color-warning)' : COLORS[i % COLORS.length],
      })),
    [sortedResults]
  );

  const serverLastUpdated = useMemo(
    () => (lastUpdated ? new Date(lastUpdated) : null),
    [lastUpdated]
  );

  // Use server timestamp if valid, otherwise use last successful poll time
  const lastUpdatedDate = useMemo(() => {
    if (serverLastUpdated && !Number.isNaN(serverLastUpdated.getTime())) {
      return serverLastUpdated;
    }
    return lastPollAt;
  }, [serverLastUpdated]); // lastPollAt is now stable (ref.current)

  const participationLabel = useMemo(
    () =>
      toPersianDigits(
        Number(participationRate ?? 0).toLocaleString('fa-IR', { maximumFractionDigits: 1 })
      ),
    [participationRate]
  );

  return (
    <div className="flex-1 flex flex-col p-4 lg:p-6">
      {connectionLost && (
        <div
          role="status"
          className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger)]/10 px-4 py-3 text-sm text-[var(--color-danger)]"
        >
          <span className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            ارتباط با سرور قطع شده است؛ آخرین نتایج دریافت‌شده نمایش داده می‌شود و تلاش برای اتصال مجدد ادامه دارد.
          </span>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-1 font-medium underline hover:no-underline self-start sm:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            تلاش مجدد
          </button>
        </div>
      )}

      {/* Header Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          icon={<Vote className="h-5 w-5" />}
          label="مشارکت"
          value={`${participationLabel}٪`}
          subLabel={`${toPersianDigits(totalVoters)} رأی‌دهنده`}
          color="var(--color-info)"
        />
        <StatCard
          icon={<TrendingUp className="h-5 w-5" />}
          label="آرای ثبت‌شده"
          value={formatNumber(totalVotes)}
          subLabel={`${toPersianDigits(sortedResults.length)} کاندیدا`}
          color="var(--color-success)"
        />
        <StatCard
          icon={<Shield className="h-5 w-5" />}
          label="وضعیت انتخاب"
          value={electionStateLabel(state)}
          subLabel={`حداکثر ${toPersianDigits(election.maxSelections)} انتخاب`}
          color="var(--color-primary)"
        />
        <StatCard
          icon={<RotateCcw className="h-5 w-5" />}
          label="آخرین بروزرسانی"
          value={toPersianDigits(
            lastUpdatedDate.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          )}
          subLabel={connectionLost ? 'قطع شده' : 'زنده'}
          color={connectionLost ? 'var(--color-danger)' : 'var(--color-success)'}
        />
      </div>

      {/* Main Chart */}
      <div className="flex-1 flex flex-col bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl overflow-hidden">
        {/* Chart Header */}
        <div className="p-4 lg:p-6 border-b border-[var(--color-border)] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-xl lg:text-2xl font-bold text-[var(--color-text)]">{election.title}</h2>
            <p className="text-[var(--color-text-muted)]">
              {state === 'open' ? 'نمایش زنده امتیازهای کاندیداها' : 'نتایج نهایی امتیازهای کاندیداها'}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <ConnectionStatus connected={!connectionLost} lastUpdate={lastPollAt} />
            <button
              type="button"
              onClick={() => refetch()}
              className="p-2 text-[var(--color-text-muted)] hover:text-[var(--color-primary)] hover:bg-[var(--color-bg)] rounded-lg transition-colors"
              aria-label="بازسازی دستی"
            >
              <RotateCcw className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Chart */}
        <div className="flex-1 p-4 lg:p-6 min-h-[400px]">
          {sortedResults.length === 0 ? (
            <EmptyState state={state} />
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 20, right: 30, left: 10, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 12, fill: 'var(--color-text-muted)' }}
                  axisLine={{ stroke: 'var(--color-border)' }}
                  tickFormatter={(value) => toPersianDigits(formatNumber(value))}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={200}
                  tick={{ fontSize: 13, fill: 'var(--color-text)' }}
                  axisLine={{ stroke: 'var(--color-border)' }}
                />
                <Tooltip
                  content={<CustomTooltip />}
                  formatter={(value: number) => [toPersianDigits(formatNumber(value)), 'امتیاز']}
                  labelFormatter={(label: string) => label}
                />
                <Bar
                  dataKey="score"
                  radius={[0, 4, 4, 0]}
                  maxBarSize={40}
                >
                  {chartData.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Winners Podium */}
        {winners.length > 0 && (
          <WinnersPodium winners={winners} />
        )}

        {/* Results Table */}
        <ResultsTable
          results={sortedResults}
          maxScore={maxScore}
          totalScore={totalScore}
          totalVotes={totalVotes}
        />
      </div>
    </div>
  );
}

const StatCard = memo(function StatCard({ icon, label, value, subLabel, color }: { icon: React.ReactNode; label: string; value: string; subLabel: string; color: string }) {
  return (
    <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-[var(--color-text-muted)]">{label}</p>
          <p className="text-2xl font-bold text-[var(--color-text)] mt-1">{value}</p>
          <p className="text-xs text-[var(--color-text-muted)]">{subLabel}</p>
        </div>
        <div className="p-3 rounded-xl" style={{ backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)` }}>
          <span style={{ color }}>{icon}</span>
        </div>
      </div>
    </div>
  );
});

const CustomTooltip = memo(function CustomTooltip({ active, payload, label }: any) {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg p-3 shadow-lg">
        <p className="font-semibold text-[var(--color-text)]">{label}</p>
        <p className="text-sm text-[var(--color-text-muted)]">رتبه: {toPersianDigits(data.rank)}</p>
        <p className="text-sm text-[var(--color-text-muted)]">رأی‌ها: {toPersianDigits(data.votes?.toString() || '0')}</p>
        <p className="text-sm font-medium text-[var(--color-primary)]">امتیاز: {toPersianDigits(formatNumber(data.score))}</p>
        {data.isWinner && <p className="text-sm text-[var(--color-warning)] font-medium flex items-center gap-1"><Trophy className="h-3 w-3" /> برنده</p>}
      </div>
    );
  }
  return null;
});

const WinnersPodium = memo(function WinnersPodium({ winners }: { winners: CandidateResult[] }) {
  if (winners.length === 0) return null;

  return (
    <div className="px-4 lg:px-6 py-4 border-t border-[var(--color-border)]">
      <h3 className="text-lg font-semibold text-[var(--color-text)] mb-4 flex items-center gap-2">
        <Trophy className="h-5 w-5 text-[var(--color-warning)]" aria-hidden="true" />
        برندگان
      </h3>
      <div className="flex justify-center gap-6 flex-wrap">
        {winners.slice(0, 3).map((winner, index) => (
          <WinnerCard key={winner.candidateId} winner={winner} position={index + 1} />
        ))}
      </div>
    </div>
  );
});

const WinnerCard = memo(function WinnerCard({ winner, position }: { winner: CandidateResult; position: number }) {
  const medals = ['🥇', '🥈', '🥉'];
  const heights = ['h-48', 'h-40', 'h-32'];
  const borderColors = ['border-[var(--color-warning)]', 'border-gray-400', 'border-amber-700'];

  return (
    <div className={cn('flex flex-col items-center relative', heights[position - 1] || 'h-32')}>
      <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 text-4xl lg:text-5xl">
        {medals[position - 1] || '🏆'}
      </div>
      <div className={cn(
        'w-full max-w-xs bg-[var(--color-surface)] border-2 rounded-xl p-4 text-center mt-8 flex-1 flex flex-col justify-end',
        borderColors[position - 1] || 'border-[var(--color-border)]'
      )}>
        <p className="text-sm text-[var(--color-text-muted)] mb-1">رتبه {toPersianDigits(winner.rank)}</p>
        <p className="font-bold text-lg text-[var(--color-text)] truncate">{winner.candidateName}</p>
        <p className="text-[var(--color-primary)] font-bold">{toPersianDigits(formatNumber(winner.score))} امتیاز</p>
        <p className="text-xs text-[var(--color-text-muted)]">{toPersianDigits(winner.voteCount?.toString() || '0')} رأی</p>
      </div>
    </div>
  );
});

const ResultsTable = memo(function ResultsTable({
  results,
  maxScore,
  totalScore,
  totalVotes,
}: {
  results: CandidateResult[];
  maxScore: number;
  totalScore: number;
  totalVotes: number;
}) {
  return (
    <div className="px-4 lg:px-6 pb-4 lg:pb-6 border-t border-[var(--color-border)]">
      <h3 className="text-lg font-semibold text-[var(--color-text)] mb-4">جزئیات نتایج</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--color-border)] text-[var(--color-text-muted)]">
              <th className="p-3 text-right font-medium">رتبه</th>
              <th className="p-3 text-right font-medium">کاندیدا</th>
              <th className="p-3 text-center font-medium">امتیاز</th>
              <th className="p-3 text-center font-medium">تعداد رأی</th>
              <th className="p-3 text-center font-medium">سهم از امتیاز</th>
              <th className="p-3 text-left font-medium">نمودار</th>
            </tr>
          </thead>
          <tbody>
            {results.map((result) => {
              const percentage = totalScore > 0 ? ((result.score / totalScore) * 100).toFixed(1) : '0.0';
              const barWidth = maxScore > 0 ? (result.score / maxScore) * 100 : 0;
              return (
                <tr key={result.candidateId} className="border-b border-[var(--color-border)]/50 hover:bg-[var(--color-bg)]/50 transition-colors">
                  <td className="p-3 text-right font-bold text-[var(--color-text)]">
                    {toPersianDigits(result.rank)}
                    {result.isWinner && <Trophy className="h-4 w-4 inline ml-1 text-[var(--color-warning)]" aria-hidden="true" />}
                  </td>
                  <td className="p-3 text-right font-medium text-[var(--color-text)]">{result.candidateName}</td>
                  <td className="p-3 text-center font-mono text-[var(--color-text)]">{toPersianDigits(formatNumber(result.score))}</td>
                  <td className="p-3 text-center text-[var(--color-text-muted)]">{toPersianDigits(result.voteCount?.toString() || '0')}</td>
                  <td className="p-3 text-center text-[var(--color-text-muted)]">{toPersianDigits(percentage)}٪</td>
                  <td className="p-3 text-left">
                    <div className="h-3 bg-[var(--color-border)] rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.max(0, Math.min(100, barWidth))}%`,
                          backgroundColor: result.isWinner ? 'var(--color-warning)' : 'var(--color-primary)',
                        }}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-[var(--color-text-muted)]">
        مجموع آرای ثبت‌شده: {toPersianDigits(formatNumber(totalVotes))} رأی
      </p>
    </div>
  );
});

const EmptyState = memo(function EmptyState({ state }: { state: string }) {
  return (
    <div className="flex flex-col items-center justify-center h-full text-center">
      <Vote className="h-16 w-16 text-[var(--color-text-muted)] mb-4" aria-hidden="true" />
      <h3 className="text-lg font-medium text-[var(--color-text)] mb-2">
        {state === 'open' ? 'هنوز رأی‌ای ثبت نشده' : 'نتیجه‌ای برای نمایش وجود ندارد'}
      </h3>
      <p className="text-[var(--color-text-muted)]">
        {state === 'open'
          ? 'نتایج به‌صورت خودکار با اولین رأی نمایش داده می‌شود'
          : 'در این انتخاب هنوز رأی معتبری ثبت نشده است.'}
      </p>
    </div>
  );
});

const ConnectionStatus = memo(function ConnectionStatus({ connected, lastUpdate }: { connected: boolean; lastUpdate: Date }) {
  return (
    <div
      className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium"
      style={{
        backgroundColor: `color-mix(in srgb, ${connected ? 'var(--color-success)' : 'var(--color-danger)'} 12%, transparent)`,
      }}
    >
      <span className={cn('w-2 h-2 rounded-full', connected ? 'bg-[var(--color-success)]' : 'bg-[var(--color-danger)]')} />
      <span style={{ color: connected ? 'var(--color-success)' : 'var(--color-danger)' }}>
        {connected ? 'زنده' : 'قطع شده'}
      </span>
      <span className="text-[var(--color-text-muted)]">
        {toPersianDigits(lastUpdate.toLocaleTimeString('fa-IR'))}
      </span>
    </div>
  );
});
