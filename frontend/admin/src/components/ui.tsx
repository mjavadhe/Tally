// HiShot Tally — Admin UI primitives
//
// Small presentational helpers shared by the admin screens (state badges,
// loading/error/empty states, styled selects, alerts and safe Jalali date
// formatting). Kept inside the admin app so frontend/shared stays untouched.

import { forwardRef, type ReactNode, type SelectHTMLAttributes } from 'react';
import { AlertTriangle, ChevronDown, Loader2, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { Button } from '@shared/components';
import { formatJalali, formatJalaliDateTime } from '@shared/utils';
import type { ElectionState } from '../api';

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('h-6 w-6 animate-spin text-[var(--color-primary)]', className)} aria-hidden="true" />;
}

export function FullPageLoader({ label = 'در حال بارگذاری...' }: { label?: string }) {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--color-bg)]"
      role="status"
      aria-live="polite"
    >
      <Spinner className="h-8 w-8" />
      <p className="text-sm text-[var(--color-text-muted)]">{label}</p>
    </div>
  );
}

export function InlineLoader({ label = 'در حال بارگذاری...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12" role="status" aria-live="polite">
      <Spinner />
      <p className="text-sm text-[var(--color-text-muted)]">{label}</p>
    </div>
  );
}

export function ErrorState({
  title = 'خطا در دریافت اطلاعات',
  message,
  onRetry,
  retryLabel = 'تلاش مجدد',
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10 px-4 text-center" role="alert">
      <div className="p-3 rounded-full bg-[var(--color-danger)]/10">
        <AlertTriangle className="h-6 w-6 text-[var(--color-danger)]" aria-hidden="true" />
      </div>
      <div>
        <h3 className="font-semibold text-[var(--color-text)]">{title}</h3>
        {message && <p className="mt-1 text-sm text-[var(--color-text-muted)]">{message}</p>}
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 text-center">
      {Icon && <Icon className="h-12 w-12 text-[var(--color-text-muted)]" aria-hidden="true" />}
      <div>
        <h3 className="text-lg font-medium text-[var(--color-text)]">{title}</h3>
        {description && <p className="mt-1 text-[var(--color-text-muted)]">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export const ELECTION_STATE_LABELS: Record<ElectionState, string> = {
  draft: 'پیش‌نویس',
  configured: 'پیکربندی شده',
  scheduled: 'زمان‌بندی شده',
  open: 'باز',
  paused: 'متوقف',
  closed: 'بسته',
  finalized: 'نهایی',
};

export function electionStateLabel(state: ElectionState | string): string {
  return ELECTION_STATE_LABELS[state as ElectionState] ?? String(state);
}

const STATE_STYLES: Record<ElectionState, string> = {
  draft: 'bg-[var(--color-text-muted)]/10 text-[var(--color-text-muted)]',
  configured: 'bg-[var(--color-info)]/10 text-[var(--color-info)]',
  scheduled: 'bg-[var(--color-info)]/10 text-[var(--color-info)]',
  open: 'bg-[var(--color-success)]/10 text-[var(--color-success)]',
  paused: 'bg-[var(--color-warning)]/10 text-[var(--color-warning)]',
  closed: 'bg-[var(--color-text-muted)]/10 text-[var(--color-text-muted)]',
  finalized: 'bg-[var(--color-primary)]/10 text-[var(--color-primary)]',
};

export function StateBadge({ state }: { state: ElectionState | string }) {
  const style = STATE_STYLES[state as ElectionState] ?? STATE_STYLES.draft;
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap',
        style
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {electionStateLabel(state)}
    </span>
  );
}

const ALERT_STYLES = {
  info: 'bg-[var(--color-info)]/10 border-[var(--color-info)]/30 text-[var(--color-info)]',
  warning: 'bg-[var(--color-warning)]/10 border-[var(--color-warning)]/30 text-[var(--color-warning)]',
  danger: 'bg-[var(--color-danger)]/10 border-[var(--color-danger)]/30 text-[var(--color-danger)]',
  success: 'bg-[var(--color-success)]/10 border-[var(--color-success)]/30 text-[var(--color-success)]',
};

export type AlertTone = keyof typeof ALERT_STYLES;

export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx('rounded-xl border p-4 text-sm', ALERT_STYLES[tone], className)}
      role={tone === 'danger' || tone === 'warning' ? 'alert' : undefined}
    >
      {title && <h4 className="font-medium mb-1">{title}</h4>}
      {children && <div className="text-[var(--color-text-muted)] space-y-1 leading-6">{children}</div>}
    </div>
  );
}

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(
  ({ label, error, hint, id, className, children, ...props }, ref) => {
    const selectId = id || (label ? `select-${label.replace(/\s+/g, '-')}` : undefined);
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={selectId} className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
            {label}
          </label>
        )}
        <div className="relative">
          <select
            ref={ref}
            id={selectId}
            className={clsx(
              'w-full appearance-none rounded-lg border bg-[var(--color-bg-elevated)] text-[var(--color-text)] pl-10 pr-4 py-2.5',
              'transition-colors focus:outline-none focus:ring-2 focus:border-transparent',
              'disabled:bg-[var(--color-surface)] disabled:cursor-not-allowed disabled:opacity-50',
              error
                ? 'border-[var(--color-danger)] focus:ring-[var(--color-danger-focus)]'
                : 'border-[var(--color-border)] hover:border-[var(--color-text-muted)] focus:ring-[var(--color-primary-focus)]',
              className
            )}
            aria-invalid={error ? 'true' : 'false'}
            {...props}
          >
            {children}
          </select>
          <ChevronDown
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 h-4 w-4 text-[var(--color-text-muted)]"
            aria-hidden="true"
          />
        </div>
        {error && (
          <p className="mt-1.5 text-sm text-[var(--color-danger)]" role="alert">
            {error}
          </p>
        )}
        {hint && !error && <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">{hint}</p>}
      </div>
    );
  }
);

SelectField.displayName = 'SelectField';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-[var(--color-text)]">{title}</h1>
        {subtitle && <p className="text-[var(--color-text-muted)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </div>
  );
}

export function formatJalaliDateSafe(iso: string | null | undefined, pattern = 'yyyy/MM/dd'): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return formatJalali(date, pattern);
  } catch {
    return '—';
  }
}

export function formatJalaliDateTimeSafe(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return formatJalaliDateTime(date);
  } catch {
    return '—';
  }
}

const ROLE_LABELS: Record<string, string> = {
  super_admin: 'مدیر ارشد',
  superadmin: 'مدیر ارشد',
  org_admin: 'مدیر سازمان',
  organization_admin: 'مدیر سازمان',
  admin: 'مدیر',
  operator: 'اپراتور',
  viewer: 'بازبین',
};

export function adminRoleLabel(role: string, isSuperadmin?: boolean): string {
  if (isSuperadmin) return 'مدیر ارشد (سوپرادمین)';
  return ROLE_LABELS[role] ?? role;
}
