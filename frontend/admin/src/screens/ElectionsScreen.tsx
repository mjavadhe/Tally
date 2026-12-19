// HiShot Tally — Admin Elections List Screen

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNumber, toPersianDigits } from '@shared/utils';
import type { ButtonProps } from '@shared/components';
import { Button, ConfirmDialog, Dialog, Input, useToast } from '@shared/components';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Users,
  Vote,
  MonitorPlay,
  Settings2,
  CalendarClock,
  Play,
  Pause,
  RotateCcw,
  Square,
  ShieldCheck,
  Copy,
  ExternalLink,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import {
  ELECTION_STATES,
  normalizeApiError,
  useDeleteElection,
  useDisplayTokenStatus,
  useElections,
  useGenerateDisplayToken,
  useStateAction,
  type AdminElection,
  type DisplayTokenResponse,
  type ElectionState,
  type StateAction,
} from '../api';
import {
  Alert,
  EmptyState,
  ErrorState,
  InlineLoader,
  PageHeader,
  SelectField,
  StateBadge,
  electionStateLabel,
  formatJalaliDateSafe,
  formatJalaliDateTimeSafe,
} from '../components/ui';

interface StateActionDef {
  action: StateAction;
  label: string;
  icon: LucideIcon;
  variant: ButtonProps['variant'];
  disabled: boolean;
  hint?: string;
  title: string;
  message: string;
  confirmText: string;
  confirmVariant: 'danger' | 'primary' | 'warning';
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function getStateActions(election: AdminElection): StateActionDef[] {
  const state = election.state;
  const candidates = count(election.candidates_count);
  const voters = count(election.voters_count);
  const hasRoster = candidates > 0 && voters > 0;
  const rosterHint = !hasRoster
    ? 'برای این اقدام باید حداقل یک کاندیدا و یک رأی‌دهنده ثبت شده باشد'
    : undefined;
  const hasSchedule = !!election.scheduled_open_at && !!election.scheduled_close_at;
  const scheduleIsFuture =
    hasSchedule && new Date(election.scheduled_open_at as string).getTime() > Date.now();
  const scheduleHint = !hasSchedule
    ? 'ابتدا زمان آغاز و پایان را در ویرایش انتخاب تنظیم کنید'
    : !scheduleIsFuture
      ? 'زمان آغاز باید در آینده باشد؛ زمان‌بندی را در ویرایش انتخاب به‌روز کنید'
      : undefined;
  const actions: StateActionDef[] = [];

  if (state === 'draft') {
    actions.push({
      action: 'configure',
      label: 'پیکربندی',
      icon: Settings2,
      variant: 'secondary',
      disabled: !hasRoster,
      hint: rosterHint,
      title: 'پیکربندی انتخابات',
      message: 'انتخابات به حالت «پیکربندی شده» منتقل می‌شود تا برای زمان‌بندی آماده شود.',
      confirmText: 'پیکربندی',
      confirmVariant: 'primary',
    });
    actions.push({
      action: 'schedule',
      label: 'زمان‌بندی',
      icon: CalendarClock,
      variant: 'secondary',
      disabled: !hasSchedule || !scheduleIsFuture,
      hint: scheduleHint,
      title: 'زمان‌بندی انتخابات',
      message:
        'انتخابات در زمان آغاز تعیین‌شده به صورت خودکار باز و در زمان پایان بسته می‌شود. زمان‌ها بر اساس منطقه زمانی انتخاب تفسیر می‌شوند.',
      confirmText: 'زمان‌بندی',
      confirmVariant: 'primary',
    });
    actions.push({
      action: 'open',
      label: 'باز کردن',
      icon: Play,
      variant: 'primary',
      disabled: !hasRoster,
      hint: rosterHint,
      title: 'باز کردن انتخابات',
      message:
        'توجه: با باز کردن مستقیم، زمان‌بندی خودکار نادیده گرفته می‌شود و رأی‌گیری همین حالا آغاز می‌شود. با باز شدن انتخابات، رأی‌دهندگان می‌توانند رأی خود را ثبت کنند.',
      confirmText: 'باز کردن',
      confirmVariant: 'warning',
    });
  } else if (state === 'configured') {
    actions.push({
      action: 'schedule',
      label: 'زمان‌بندی',
      icon: CalendarClock,
      variant: 'secondary',
      disabled: !hasSchedule || !scheduleIsFuture,
      hint: scheduleHint,
      title: 'زمان‌بندی انتخابات',
      message:
        'انتخابات در زمان آغاز تعیین‌شده به صورت خودکار باز و در زمان پایان بسته می‌شود. زمان‌ها بر اساس منطقه زمانی انتخاب تفسیر می‌شوند.',
      confirmText: 'زمان‌بندی',
      confirmVariant: 'primary',
    });
    actions.push({
      action: 'open',
      label: 'باز کردن',
      icon: Play,
      variant: 'primary',
      disabled: !hasRoster,
      hint: rosterHint,
      title: 'باز کردن انتخابات',
      message:
        'توجه: با باز کردن مستقیم، زمان‌بندی خودکار نادیده گرفته می‌شود و رأی‌گیری همین حالا آغاز می‌شود. با باز شدن انتخابات، رأی‌دهندگان می‌توانند رأی خود را ثبت کنند.',
      confirmText: 'باز کردن',
      confirmVariant: 'warning',
    });
  } else if (state === 'scheduled') {
    actions.push({
      action: 'open',
      label: 'باز کردن',
      icon: Play,
      variant: 'primary',
      disabled: !hasRoster,
      hint: rosterHint,
      title: 'باز کردن انتخابات',
      message: 'با باز شدن انتخابات، رأی‌دهندگان می‌توانند رأی خود را ثبت کنند.',
      confirmText: 'باز کردن',
      confirmVariant: 'primary',
    });
  } else if (state === 'open') {
    actions.push({
      action: 'pause',
      label: 'توقف موقت',
      icon: Pause,
      variant: 'secondary',
      disabled: false,
      title: 'توقف موقت انتخابات',
      message: 'رأی‌گیری موقتاً متوقف می‌شود و رأی‌دهندگان تا از سرگیری نمی‌توانند رأی ثبت کنند.',
      confirmText: 'توقف',
      confirmVariant: 'warning',
    });
    actions.push({
      action: 'close',
      label: 'بستن',
      icon: Square,
      variant: 'secondary',
      disabled: false,
      title: 'بستن انتخابات',
      message: 'رأی‌گیری بسته می‌شود و امکان ثبت رأی جدید وجود نخواهد داشت.',
      confirmText: 'بستن',
      confirmVariant: 'warning',
    });
  } else if (state === 'paused') {
    actions.push({
      action: 'resume',
      label: 'ادامه',
      icon: RotateCcw,
      variant: 'primary',
      disabled: false,
      title: 'ادامه انتخابات',
      message: 'رأی‌گیری از سر گرفته می‌شود و رأی‌دهندگان می‌توانند دوباره رأی ثبت کنند.',
      confirmText: 'ادامه',
      confirmVariant: 'primary',
    });
    actions.push({
      action: 'close',
      label: 'بستن',
      icon: Square,
      variant: 'secondary',
      disabled: false,
      title: 'بستن انتخابات',
      message: 'رأی‌گیری بسته می‌شود و امکان ثبت رأی جدید وجود نخواهد داشت.',
      confirmText: 'بستن',
      confirmVariant: 'warning',
    });
  } else if (state === 'closed') {
    actions.push({
      action: 'finalize',
      label: 'نهایی‌سازی',
      icon: ShieldCheck,
      variant: 'danger',
      disabled: false,
      title: 'نهایی‌سازی نتایج',
      message:
        'نهایی‌سازی نتایج قطعی و غیرقابل بازگشت است. پس از آن امکان ویرایش انتخابات وجود ندارد و نتایج برای همیشه ثبت می‌شوند.',
      confirmText: 'نهایی‌سازی',
      confirmVariant: 'danger',
    });
  }

  return actions;
}

export function ElectionsScreen() {
  const { showToast } = useToast();
  const electionsQuery = useElections();
  const stateMutation = useStateAction();
  const deleteMutation = useDeleteElection();

  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | ElectionState>('all');
  const [pendingAction, setPendingAction] = useState<{ election: AdminElection; def: StateActionDef } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminElection | null>(null);
  const [tokenElection, setTokenElection] = useState<AdminElection | null>(null);

  const elections = electionsQuery.data ?? [];
  const query = search.trim().toLowerCase();
  const filteredElections = elections.filter((election) => {
    const matchesSearch =
      query === '' ||
      election.title.toLowerCase().includes(query) ||
      election.slug.toLowerCase().includes(query);
    const matchesState = stateFilter === 'all' || election.state === stateFilter;
    return matchesSearch && matchesState;
  });

  const confirmStateAction = () => {
    if (!pendingAction) return;
    const { election, def } = pendingAction;
    stateMutation.mutate(
      { id: election.id, action: def.action },
      {
        onSuccess: (result) => {
          setPendingAction(null);
          const nextState = result.election?.state;
          showToast({
            type: 'success',
            title:
              result.message ||
              (nextState ? `وضعیت انتخابات به «${electionStateLabel(nextState)}» تغییر کرد` : 'وضعیت انتخابات تغییر کرد'),
          });
        },
        onError: (error) => {
          setPendingAction(null);
          showToast({
            type: 'error',
            title: 'تغییر وضعیت ناموفق بود',
            message: normalizeApiError(error).message,
          });
        },
      }
    );
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    deleteMutation.mutate(deleteTarget.id, {
      onSuccess: (result) => {
        setDeleteTarget(null);
        showToast({ type: 'success', title: result.message || 'انتخابات حذف شد' });
      },
      onError: (error) => {
        setDeleteTarget(null);
        showToast({ type: 'error', title: 'حذف ناموفق بود', message: normalizeApiError(error).message });
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="مدیریت انتخابات"
        subtitle="مشاهده، ویرایش، مدیریت وضعیت و ایجاد انتخابات"
        actions={
          <Link to="/admin/elections/new">
            <Button iconLeft={<Plus className="h-4 w-4" />}>انتخاب جدید</Button>
          </Link>
        }
      />

      {/* Filters */}
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="sm:w-80">
          <Input
            type="search"
            placeholder="جستجو بر اساس عنوان یا اسلاگ..."
            aria-label="جستجوی انتخابات"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="sm:w-52">
          <SelectField
            aria-label="فیلتر وضعیت"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value as 'all' | ElectionState)}
          >
            <option value="all">همه وضعیت‌ها</option>
            {ELECTION_STATES.map((state) => (
              <option key={state} value={state}>
                {electionStateLabel(state)}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="flex items-center text-sm text-[var(--color-text-muted)] sm:mr-auto px-1">
          {electionsQuery.data ? `${toPersianDigits(filteredElections.length)} از ${toPersianDigits(elections.length)} انتخاب` : ''}
        </div>
      </div>

      {/* List */}
      {electionsQuery.isLoading && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <InlineLoader label="در حال دریافت فهرست انتخابات..." />
        </div>
      )}

      {electionsQuery.isError && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <ErrorState
            title="دریافت فهرست انتخابات ناموفق بود"
            message={normalizeApiError(electionsQuery.error).message}
            onRetry={() => electionsQuery.refetch()}
          />
        </div>
      )}

      {electionsQuery.data && filteredElections.length === 0 && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          {elections.length === 0 ? (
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
            <EmptyState
              icon={Search}
              title="انتخابی یافت نشد"
              description="با تغییر فیلترها یا جستجو، نتیجه پیدا کنید."
            />
          )}
        </div>
      )}

      {electionsQuery.data && filteredElections.length > 0 && (
        <div className="space-y-4">
          {filteredElections.map((election) => {
            const voters = count(election.voters_count);
            const voted = count(election.total_voted);
            const candidates = count(election.candidates_count);
            const percent = voters > 0 ? Math.min(100, Math.round((voted / voters) * 100)) : 0;
            const actions = getStateActions(election);
            const hints = Array.from(
              new Set(actions.map((a) => (a.disabled ? a.hint : undefined)).filter(Boolean) as string[])
            );
            const canDelete = election.state === 'draft' || election.state === 'configured';

            return (
              <div
                key={election.id}
                className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-5 space-y-4"
                data-testid={`election-card-${election.id}`}
              >
                {/* Title row */}
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold text-[var(--color-text)]">{election.title}</h3>
                      <StateBadge state={election.state} />
                      {election.display_token_active ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-[var(--color-success)]/10 text-[var(--color-success)]">
                          <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                          توکن نمایش فعال
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-[var(--color-text-muted)]/10 text-[var(--color-text-muted)]">
                          <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                          بدون توکن نمایش
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--color-text-muted)]">
                      <span dir="ltr" className="font-mono">{election.slug}</span>
                      <span>ایجاد: {formatJalaliDateSafe(election.created_at)}</span>
                    </div>
                  </div>
                </div>

                {/* Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg bg-[var(--color-bg)] px-3 py-2">
                    <div className="text-xs text-[var(--color-text-muted)]">رأی‌دهندگان</div>
                    <div className="font-semibold text-[var(--color-text)] mt-0.5">{formatNumber(voters)}</div>
                  </div>
                  <div className="rounded-lg bg-[var(--color-bg)] px-3 py-2">
                    <div className="text-xs text-[var(--color-text-muted)]">کاندیداها</div>
                    <div className="font-semibold text-[var(--color-text)] mt-0.5">{formatNumber(candidates)}</div>
                  </div>
                  <div className="rounded-lg bg-[var(--color-bg)] px-3 py-2">
                    <div className="text-xs text-[var(--color-text-muted)]">آرای ثبت‌شده</div>
                    <div className="font-semibold text-[var(--color-text)] mt-0.5">{formatNumber(voted)}</div>
                  </div>
                  <div className="rounded-lg bg-[var(--color-bg)] px-3 py-2">
                    <div className="text-xs text-[var(--color-text-muted)]">مشارکت</div>
                    <div className="font-semibold text-[var(--color-text)] mt-0.5">{toPersianDigits(percent)}٪</div>
                  </div>
                </div>

                {/* Meta */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[var(--color-text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                    زمان‌بندی: {formatJalaliDateTimeSafe(election.scheduled_open_at)} تا {formatJalaliDateTimeSafe(election.scheduled_close_at)}
                  </span>
                  <span>حداکثر انتخاب: {toPersianDigits(count(election.max_selections))}</span>
                  <span>برندگان: {toPersianDigits(count(election.winners_count))}</span>
                </div>

                {/* Actions */}
                <div className="pt-4 border-t border-[var(--color-border)] flex flex-wrap items-center gap-2">
                  <Link to={`/admin/elections/${election.id}`}>
                    <Button variant="secondary" size="sm" iconLeft={<Pencil className="h-4 w-4" />}>
                      ویرایش
                    </Button>
                  </Link>
                  <Link to={`/admin/candidates?electionId=${election.id}`}>
                    <Button variant="secondary" size="sm" iconLeft={<Vote className="h-4 w-4" />}>
                      کاندیداها
                    </Button>
                  </Link>
                  <Link to={`/admin/voters?electionId=${election.id}`}>
                    <Button variant="secondary" size="sm" iconLeft={<Users className="h-4 w-4" />}>
                      رأی‌دهندگان
                    </Button>
                  </Link>

                  {actions.map((def) => (
                    <Button
                      key={def.action}
                      variant={def.variant}
                      size="sm"
                      iconLeft={<def.icon className="h-4 w-4" />}
                      disabled={def.disabled}
                      title={def.disabled ? def.hint : def.title}
                      onClick={() => setPendingAction({ election, def })}
                    >
                      {def.label}
                    </Button>
                  ))}

                  <div className="flex-1" />

                  <Button
                    variant="secondary"
                    size="sm"
                    iconLeft={<MonitorPlay className="h-4 w-4" />}
                    onClick={() => setTokenElection(election)}
                  >
                    توکن نمایش
                  </Button>
                  {canDelete && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10"
                      iconLeft={<Trash2 className="h-4 w-4" />}
                      onClick={() => setDeleteTarget(election)}
                    >
                      حذف
                    </Button>
                  )}
                </div>

                {hints.length > 0 && (
                  <p className="text-xs text-[var(--color-text-muted)]">راهنما: {hints.join(' • ')}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* State action confirmation */}
      <ConfirmDialog
        isOpen={pendingAction !== null}
        onClose={() => {
          if (!stateMutation.isPending) setPendingAction(null);
        }}
        onConfirm={confirmStateAction}
        title={pendingAction?.def.title ?? ''}
        message={pendingAction ? `${pendingAction.def.message} — انتخاب: «${pendingAction.election.title}»` : ''}
        confirmText={pendingAction?.def.confirmText ?? 'تایید'}
        cancelText="انصراف"
        variant={pendingAction?.def.confirmVariant ?? 'primary'}
        loading={stateMutation.isPending}
      />

      {/* Delete confirmation */}
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        onClose={() => {
          if (!deleteMutation.isPending) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
        title="حذف انتخاب"
        message={deleteTarget ? `آیا از حذف «${deleteTarget.title}» اطمینان دارید؟ این عمل غیرقابل بازگشت است.` : ''}
        confirmText="حذف"
        cancelText="انصراف"
        variant="danger"
        loading={deleteMutation.isPending}
      />

      {/* Display token dialog */}
      {tokenElection && (
        <DisplayTokenDialog election={tokenElection} onClose={() => setTokenElection(null)} />
      )}
    </div>
  );
}

function DisplayTokenDialog({ election, onClose }: { election: AdminElection; onClose: () => void }) {
  const { showToast } = useToast();
  const statusQuery = useDisplayTokenStatus(election.id);
  const generateMutation = useGenerateDisplayToken();
  const [generated, setGenerated] = useState<DisplayTokenResponse | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // After generating a token we know it is active even before the status query
  // refetches, so a second generation is always warned about as a revocation.
  const isActive = (statusQuery.data?.active ?? election.display_token_active) || generated !== null;
  const link = generated ? `${window.location.origin}/display/results/${generated.slug}/${generated.token}` : '';

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast({ type: 'success', title: `${label} کپی شد` });
    } catch {
      showToast({
        type: 'error',
        title: 'کپی خودکار ممکن نشد',
        message: 'لطفاً متن را انتخاب و به صورت دستی کپی کنید.',
      });
    }
  };

  const handleGenerate = () => {
    generateMutation.mutate(election.id, {
      onSuccess: (result) => {
        setGenerated(result);
        setConfirmOpen(false);
        showToast({ type: 'success', title: 'توکن نمایش ایجاد شد', message: 'توکن فقط همین یک بار نمایش داده می‌شود.' });
      },
      onError: (error) => {
        setConfirmOpen(false);
        showToast({
          type: 'error',
          title: 'تولید توکن ناموفق بود',
          message: normalizeApiError(error).message,
        });
      },
    });
  };

  return (
    <>
      <Dialog
        isOpen
        onClose={() => {
          if (!generateMutation.isPending) onClose();
        }}
        title="توکن نمایش سالن"
        description={election.title}
        size="lg"
        closeOnOverlayClick={!generateMutation.isPending}
      >
        <div className="space-y-4">
          {generated ? (
            <>
              <Alert tone="warning" title="این توکن فقط همین یک بار نمایش داده می‌شود">
                <p>
                  آن را در جای امن کپی کنید. پس از بستن این پنجره دیگر قابل مشاهده نیست. در صورت گم شدن، توکن جدید
                  بسازید؛ توکن قبلی باطل می‌شود و لینک‌های قبلی از کار می‌افتند.
                </p>
              </Alert>

              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">توکن نمایش</label>
                <div className="flex items-stretch gap-2">
                  <code
                    dir="ltr"
                    className="flex-1 min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 font-mono text-sm text-[var(--color-text)] break-all text-left"
                    data-testid="display-token-value"
                  >
                    {generated.token}
                  </code>
                  <Button
                    type="button"
                    variant="secondary"
                    iconLeft={<Copy className="h-4 w-4" />}
                    onClick={() => copyText(generated.token, 'توکن')}
                  >
                    کپی
                  </Button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">لینک سالن نمایش</label>
                <div className="flex items-stretch gap-2">
                  <input
                    type="text"
                    readOnly
                    dir="ltr"
                    value={link}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2.5 text-sm text-[var(--color-text)] text-left font-mono"
                    aria-label="لینک سالن نمایش"
                    data-testid="display-token-link"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    iconLeft={<Copy className="h-4 w-4" />}
                    onClick={() => copyText(link, 'لینک')}
                  >
                    کپی
                  </Button>
                  <a
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium bg-[var(--color-primary)] text-[var(--color-primary-foreground)] hover:bg-[var(--color-primary-hover)] whitespace-nowrap"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    باز کردن
                  </a>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  iconLeft={<RefreshCw className="h-4 w-4" />}
                  onClick={() => setConfirmOpen(true)}
                  disabled={generateMutation.isPending}
                >
                  تولید توکن جدید
                </Button>
              </div>
            </>
          ) : (
            <>
              {statusQuery.isLoading ? (
                <InlineLoader label="در حال بررسی وضعیت توکن..." />
              ) : statusQuery.isError ? (
                <ErrorState
                  title="بررسی وضعیت توکن ناموفق بود"
                  message={normalizeApiError(statusQuery.error).message}
                  onRetry={() => statusQuery.refetch()}
                />
              ) : (
                <Alert tone={isActive ? 'success' : 'info'} title={isActive ? 'توکن نمایش فعال است' : 'توکن نمایش فعالی وجود ندارد'}>
                  {isActive ? (
                    <p>
                      {statusQuery.data?.label ? <>برچسب: {statusQuery.data.label} — </> : null}
                      {statusQuery.data?.created_at ? <>ایجاد: {formatJalaliDateTimeSafe(statusQuery.data.created_at)}</> : null}
                    </p>
                  ) : (
                    <p>برای نمایش نتایج در سالن، یک توکن نمایش تولید کنید.</p>
                  )}
                </Alert>
              )}

              <Alert tone="warning" title="نکته مهم">
                <p>
                  توکن فقط یک بار (بلافاصله پس از تولید) نمایش داده می‌شود و دیگر قابل بازیابی نیست. با تولید توکن
                  جدید، توکن قبلی باطل شده و لینک‌های قبلی سالن از کار می‌افتند.
                </p>
              </Alert>

              <div className="flex justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onClick={onClose} disabled={generateMutation.isPending}>
                  بستن
                </Button>
                <Button
                  type="button"
                  iconLeft={<MonitorPlay className="h-4 w-4" />}
                  onClick={() => setConfirmOpen(true)}
                  loading={generateMutation.isPending}
                  disabled={statusQuery.isLoading}
                >
                  {isActive ? 'تولید مجدد توکن' : 'تولید توکن نمایش'}
                </Button>
              </div>
            </>
          )}

          <Alert tone="info" title="لینک سالن نمایش">
            <p>
              لینک سالن به شکل <code dir="ltr">/display/results/&lt;slug&gt;/&lt;token&gt;</code> است و پس از تولید توکن
              در همین پنجره به همراه دکمه کپی نمایش داده می‌شود.
            </p>
          </Alert>
        </div>
      </Dialog>

      <ConfirmDialog
        isOpen={confirmOpen}
        onClose={() => {
          if (!generateMutation.isPending) setConfirmOpen(false);
        }}
        onConfirm={handleGenerate}
        title={isActive ? 'تولید مجدد توکن نمایش' : 'تولید توکن نمایش'}
        message={
          isActive
            ? 'با تولید توکن جدید، توکن فعلی باطل می‌شود و لینک‌هایی که با آن ساخته شده‌اند دیگر کار نمی‌کنند. ادامه می‌دهید؟'
            : 'توکن نمایش برای سالن نتایج تولید می‌شود و فقط یک بار نمایش داده خواهد شد. ادامه می‌دهید؟'
        }
        confirmText={isActive ? 'تولید مجدد' : 'تولید توکن'}
        cancelText="انصراف"
        variant={isActive ? 'warning' : 'primary'}
        loading={generateMutation.isPending}
      />
    </>
  );
}
