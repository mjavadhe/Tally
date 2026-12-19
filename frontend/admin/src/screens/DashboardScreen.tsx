// HiShot Tally — Admin Dashboard Screen

import { Link } from 'react-router-dom';
import { cn, formatNumber, toPersianDigits } from '@shared/utils';
import {
  Vote,
  Users,
  TrendingUp,
  Clock,
  CheckCircle,
  Plus,
  FileSpreadsheet,
  ListChecks,
  UserPlus,
  ArrowLeft,
} from 'lucide-react';
import { Button } from '@shared/components';
import { normalizeApiError, useDashboard } from '../api';
import {
  EmptyState,
  ErrorState,
  InlineLoader,
  PageHeader,
  StateBadge,
  formatJalaliDateTimeSafe,
} from '../components/ui';

function safeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function participationPercent(voted: number, voters: number): number {
  if (voters <= 0) return 0;
  return Math.min(100, Math.max(0, (voted / voters) * 100));
}

export function DashboardScreen() {
  const dashboardQuery = useDashboard();
  const data = dashboardQuery.data;

  const stats = data
    ? [
        {
          name: 'کل انتخابات',
          value: formatNumber(safeNumber(data.elections_total)),
          icon: Vote,
          color: 'text-[var(--color-primary)]',
          bg: 'bg-[var(--color-primary)]/10',
        },
        {
          name: 'انتخابات باز',
          value: formatNumber(safeNumber(data.active_elections)),
          icon: CheckCircle,
          color: 'text-[var(--color-success)]',
          bg: 'bg-[var(--color-success)]/10',
        },
        {
          name: 'زمان‌بندی شده',
          value: formatNumber(safeNumber(data.scheduled_elections)),
          icon: Clock,
          color: 'text-[var(--color-info)]',
          bg: 'bg-[var(--color-info)]/10',
        },
        {
          name: 'نهایی شده',
          value: formatNumber(safeNumber(data.finalized_elections)),
          icon: ListChecks,
          color: 'text-[var(--color-primary)]',
          bg: 'bg-[var(--color-primary)]/10',
        },
        {
          name: 'رأی‌دهندگان کل',
          value: formatNumber(safeNumber(data.voters_total)),
          icon: Users,
          color: 'text-[var(--color-success)]',
          bg: 'bg-[var(--color-success)]/10',
        },
        {
          name: 'آرای ثبت‌شده',
          value: formatNumber(safeNumber(data.votes_total)),
          icon: Vote,
          color: 'text-[var(--color-info)]',
          bg: 'bg-[var(--color-info)]/10',
        },
        {
          name: 'نرخ مشارکت',
          value: `${safeNumber(data.participation_rate).toLocaleString('fa-IR', { maximumFractionDigits: 1 })}٪`,
          icon: TrendingUp,
          color: 'text-[var(--color-warning)]',
          bg: 'bg-[var(--color-warning)]/10',
        },
      ]
    : [];

  const recentElections = data?.recent_elections ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="داشبورد مدیریت"
        subtitle="نمای کلی وضعیت انتخابات و مشارکت"
        actions={
          <Link to="/admin/elections/new">
            <Button iconLeft={<Plus className="h-4 w-4" />}>انتخاب جدید</Button>
          </Link>
        }
      />

      {dashboardQuery.isLoading && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <InlineLoader label="در حال دریافت آمار داشبورد..." />
        </div>
      )}

      {dashboardQuery.isError && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <ErrorState
            title="دریافت آمار داشبورد ناموفق بود"
            message={normalizeApiError(dashboardQuery.error).message}
            onRetry={() => dashboardQuery.refetch()}
          />
        </div>
      )}

      {data && (
        <>
          {/* Stats Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {stats.map((stat) => (
              <div
                key={stat.name}
                className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-[var(--color-text-muted)]">{stat.name}</p>
                    <p className="text-3xl font-bold text-[var(--color-text)] persian-digits mt-1">{stat.value}</p>
                  </div>
                  <div className={cn('p-3 rounded-xl flex-shrink-0', stat.bg)}>
                    <stat.icon className={cn('h-6 w-6', stat.color)} aria-hidden="true" />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Recent Elections */}
          <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden">
            <div className="flex items-center justify-between gap-3 p-5 border-b border-[var(--color-border)]">
              <div>
                <h2 className="font-semibold text-[var(--color-text)]">انتخابات اخیر</h2>
                <p className="text-sm text-[var(--color-text-muted)]">آخرین انتخابات‌های سازمان</p>
              </div>
              <Link
                to="/admin/elections"
                className="flex items-center gap-1 text-sm font-medium text-[var(--color-primary)] hover:underline"
              >
                مشاهده همه
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            {recentElections.length === 0 ? (
              <EmptyState
                icon={Vote}
                title="هنوز انتخاباتی ثبت نشده است"
                description="برای شروع، اولین انتخاب را ایجاد کنید."
                action={
                  <Link to="/admin/elections/new">
                    <Button size="sm" iconLeft={<Plus className="h-4 w-4" />}>
                      انتخاب جدید
                    </Button>
                  </Link>
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-right text-[var(--color-text-muted)] border-b border-[var(--color-border)]">
                      <th className="px-5 py-3 font-medium">عنوان</th>
                      <th className="px-5 py-3 font-medium">وضعیت</th>
                      <th className="px-5 py-3 font-medium">مشارکت</th>
                      <th className="px-5 py-3 font-medium hidden md:table-cell">زمان آغاز</th>
                      <th className="px-5 py-3 font-medium">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentElections.map((election) => {
                      const voters = safeNumber(election.voters_count);
                      const voted = safeNumber(election.total_voted);
                      const percent = participationPercent(voted, voters);
                      return (
                        <tr
                          key={election.id}
                          className="border-b border-[var(--color-border)] last:border-b-0 hover:bg-[var(--color-bg)]/60"
                        >
                          <td className="px-5 py-3">
                            <Link
                              to={`/admin/elections/${election.id}`}
                              className="font-medium text-[var(--color-text)] hover:text-[var(--color-primary)]"
                            >
                              {election.title}
                            </Link>
                            <div className="text-xs text-[var(--color-text-muted)] mt-0.5" dir="ltr">
                              {election.slug}
                            </div>
                          </td>
                          <td className="px-5 py-3">
                            <StateBadge state={election.state} />
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-2">
                              <div className="w-24 h-1.5 rounded-full bg-[var(--color-bg)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--color-primary)]"
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                              <span className="text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                                {toPersianDigits(voted)} از {toPersianDigits(voters)}
                              </span>
                            </div>
                          </td>
                          <td className="px-5 py-3 text-[var(--color-text-muted)] whitespace-nowrap hidden md:table-cell">
                            {formatJalaliDateTimeSafe(election.scheduled_open_at)}
                          </td>
                          <td className="px-5 py-3">
                            <Link
                              to={`/admin/elections/${election.id}`}
                              className="text-[var(--color-primary)] font-medium hover:underline whitespace-nowrap"
                            >
                              مدیریت
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Link to="/admin/elections/new">
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-5 hover:border-[var(--color-primary)]/50 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-[var(--color-primary)]/10 rounded-xl">
                    <Plus className="h-6 w-6 text-[var(--color-primary)]" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[var(--color-text)]">ایجاد انتخاب جدید</h3>
                    <p className="text-sm text-[var(--color-text-muted)]">تعریف عنوان، زمان‌بندی و قوانین رأی‌دهی</p>
                  </div>
                </div>
              </div>
            </Link>

            <Link to="/admin/voters">
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-5 hover:border-[var(--color-primary)]/50 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-[var(--color-success)]/10 rounded-xl">
                    <UserPlus className="h-6 w-6 text-[var(--color-success)]" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[var(--color-text)]">مدیریت رأی‌دهندگان</h3>
                    <p className="text-sm text-[var(--color-text-muted)]">افزودن، ویرایش و واردات اکسل رأی‌دهندگان</p>
                  </div>
                </div>
              </div>
            </Link>

            <Link to="/admin/exports">
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-5 hover:border-[var(--color-primary)]/50 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-[var(--color-warning)]/10 rounded-xl">
                    <FileSpreadsheet className="h-6 w-6 text-[var(--color-warning)]" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[var(--color-text)]">صادرات نتایج</h3>
                    <p className="text-sm text-[var(--color-text-muted)]">دریافت گزارش‌های اکسل نتایج، مشارکت و حسابرسی</p>
                  </div>
                </div>
              </div>
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
