// HiShot Tally — Admin Voters Screen

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { normalizeIranianMobile, toEnglishDigits, toPersianDigits } from '@shared/utils';
import { Button, ConfirmDialog, Dialog, Input, useToast } from '@shared/components';
import {
  Plus,
  Search,
  Upload,
  Download,
  Pencil,
  Trash2,
  Users,
  CheckCircle2,
  FileSpreadsheet,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import {
  downloadFile,
  normalizeApiError,
  toApiError,
  useDebouncedValue,
  useCreateVoter,
  useDeleteVoter,
  useElections,
  useImportVoters,
  useUpdateVoter,
  useVoters,
  type AdminVoter,
  type CreateVoterPayload,
  type UpdateVoterPayload,
  type VoterStatus,
  type VotersImportResult,
  type VotersQuery,
} from '../api';
import {
  Alert,
  EmptyState,
  ErrorState,
  InlineLoader,
  PageHeader,
  SelectField,
  electionStateLabel,
  formatJalaliDateSafe,
} from '../components/ui';

const EDITABLE_STATES = ['draft', 'configured', 'scheduled'];
const ADDABLE_STATES = ['draft', 'configured', 'scheduled', 'open', 'paused'];
const PAGE_SIZES = [10, 20, 50];
const LOCKED_COPY = 'فقط در وضعیت‌های پیش‌نویس، پیکربندی‌شده و زمان‌بندی‌شده';

function formatDateOnly(date: string | null | undefined): string {
  if (!date) return '—';
  // YYYY-MM-DD — use local noon so timezone conversion cannot shift the day.
  return formatJalaliDateSafe(`${date}T12:00:00`);
}

export function VotersScreen() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const electionsQuery = useElections();
  const elections = electionsQuery.data ?? [];
  const electionIdParam = searchParams.get('electionId') ?? '';
  const selectedElection = elections.find((election) => election.id === electionIdParam) ?? elections[0] ?? null;
  const selectedId = selectedElection?.id ?? '';

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);
  const effectiveSearch = debouncedSearch.trim();
  const [statusFilter, setStatusFilter] = useState<'all' | VoterStatus>('all');
  const [votedFilter, setVotedFilter] = useState<'all' | 'voted' | 'not_voted'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [formTarget, setFormTarget] = useState<{ mode: 'create' } | { mode: 'edit'; voter: AdminVoter } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminVoter | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const query: VotersQuery = { page, page_size: pageSize };
  if (effectiveSearch) query.search = effectiveSearch;
  if (statusFilter !== 'all') query.status = statusFilter;
  if (votedFilter !== 'all') query.voted = votedFilter === 'voted';

  const votersQuery = useVoters(selectedId, query);
  const deleteMutation = useDeleteVoter(selectedId);

  const canAdd = !!selectedElection && ADDABLE_STATES.includes(selectedElection.state);
  const canEdit = !!selectedElection && EDITABLE_STATES.includes(selectedElection.state);
  const canExport = !!selectedElection;

  // Keep the selected election in the URL so links are shareable.
  useEffect(() => {
    if (!selectedId || electionIdParam === selectedId) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('electionId', selectedId);
        return next;
      },
      { replace: true }
    );
  }, [selectedId, electionIdParam, setSearchParams]);

  // Reset filters and dialogs when switching election.
  useEffect(() => {
    setSearch('');
    setStatusFilter('all');
    setVotedFilter('all');
    setPage(1);
    setFormTarget(null);
    setDeleteTarget(null);
    setImportOpen(false);
  }, [selectedId]);

  // If the current page no longer exists (e.g. after deleting the last row), step back.
  useEffect(() => {
    if (!votersQuery.data) return;
    const pages = Math.max(1, Math.ceil(votersQuery.data.total / pageSize));
    if (page > pages) setPage(pages);
  }, [votersQuery.data, page, pageSize]);

  const voters = votersQuery.data?.items ?? [];
  const total = votersQuery.data?.total ?? 0;
  const currentPage = votersQuery.data?.page ?? page;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const to = Math.min(total, currentPage * pageSize);
  const filtersActive = effectiveSearch !== '' || statusFilter !== 'all' || votedFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setVotedFilter('all');
    setPage(1);
  };

  const handleExport = async () => {
    if (!selectedElection || exporting) return;
    setExporting(true);
    try {
      const filename = await downloadFile(
        `/admin/elections/${selectedElection.id}/voters/export.xlsx`,
        `voters-${selectedElection.slug}.xlsx`
      );
      showToast({ type: 'success', title: 'خروجی اکسل رأی‌دهندگان دانلود شد', message: filename });
    } catch (error) {
      const { message } = await toApiError(error, 'دانلود خروجی رأی‌دهندگان ناموفق بود');
      showToast({ type: 'error', title: 'دانلود خروجی ناموفق بود', message });
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    deleteMutation.mutate(target.id, {
      onSuccess: () => {
        setDeleteTarget(null);
        showToast({ type: 'success', title: 'رأی‌دهنده حذف شد', message: target.display_name });
      },
      onError: (error) => {
        setDeleteTarget(null);
        showToast({ type: 'error', title: 'حذف رأی‌دهنده ناموفق بود', message: normalizeApiError(error).message });
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="مدیریت رأی‌دهندگان"
        subtitle="جستجو، افزودن، ویرایش، واردات و خروجی اکسل رأی‌دهندگان"
        actions={
          <>
            <Button
              variant="secondary"
              iconLeft={<Download className="h-4 w-4" />}
              onClick={handleExport}
              loading={exporting}
              disabled={!canExport || exporting}
            >
              خروجی اکسل
            </Button>
            <Button
              variant="secondary"
              iconLeft={<Upload className="h-4 w-4" />}
              onClick={() => setImportOpen(true)}
              disabled={!canEdit}
              title={!canEdit ? LOCKED_COPY : undefined}
            >
              واردات اکسل
            </Button>
            <Button
              iconLeft={<Plus className="h-4 w-4" />}
              onClick={() => setFormTarget({ mode: 'create' })}
              disabled={!canAdd}
              title={!canAdd ? 'افزودن رأی‌دهنده در وضعیت بسته و نهایی مجاز نیست' : undefined}
            >
              افزودن رأی‌دهنده
            </Button>
          </>
        }
      />

      {/* Selector + filters */}
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <SelectField
          label="انتخاب"
          value={selectedId}
          onChange={(e) => {
            setSearchParams(
              (prev) => {
                const next = new URLSearchParams(prev);
                next.set('electionId', e.target.value);
                return next;
              },
              { replace: true }
            );
          }}
          disabled={electionsQuery.isLoading || elections.length === 0}
        >
          {elections.length === 0 && <option value="">انتخابی موجود نیست</option>}
          {elections.map((election) => (
            <option key={election.id} value={election.id}>
              {election.title} — {electionStateLabel(election.state)}
            </option>
          ))}
        </SelectField>

        <Input
          label="جستجو"
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          disabled={!selectedId}
          placeholder="نام، موبایل یا کد ملی..."
        />

        <SelectField
          label="وضعیت"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | VoterStatus);
            setPage(1);
          }}
          disabled={!selectedId}
        >
          <option value="all">همه وضعیت‌ها</option>
          <option value="active">فعال</option>
          <option value="blocked">مسدود</option>
        </SelectField>

        <SelectField
          label="وضعیت رأی"
          value={votedFilter}
          onChange={(e) => {
            setVotedFilter(e.target.value as 'all' | 'voted' | 'not_voted');
            setPage(1);
          }}
          disabled={!selectedId}
        >
          <option value="all">همه</option>
          <option value="voted">رأی داده</option>
          <option value="not_voted">رأی نداده</option>
        </SelectField>
      </div>

      {/* Elections loading / error / empty */}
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

      {electionsQuery.data && elections.length === 0 && (
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
          <EmptyState
            icon={Users}
            title="هنوز انتخاباتی ثبت نشده است"
            description="برای مدیریت رأی‌دهندگان ابتدا یک انتخاب ایجاد کنید."
            action={
              <Link to="/admin/elections/new">
                <Button size="sm" iconLeft={<Plus className="h-4 w-4" />}>
                  انتخاب جدید
                </Button>
              </Link>
            }
          />
        </div>
      )}

      {selectedElection && (
        <>
          {/* Lock banners (clear only when locked) */}
          {!canAdd && (
            <Alert tone="warning" title="فهرست رأی‌دهندگان در این وضعیت قفل است">
              <p>
                وضعیت انتخاب «{electionStateLabel(selectedElection.state)}» است. پس از بسته شدن یا نهایی‌شدن
                رأی‌گیری، افزودن، ویرایش، حذف و واردات رأی‌دهنده مجاز نیست؛ فهرست فقط برای مشاهده و خروجی اکسل در
                دسترس است.
              </p>
            </Alert>
          )}
          {!canAdd ? null : !canEdit ? (
            <Alert tone="info" title="برخی عملیات در این وضعیت قفل است">
              <p>
                وضعیت انتخاب «{electionStateLabel(selectedElection.state)}» است. افزودن رأی‌دهنده مجاز است، اما
                ویرایش، حذف و واردات اکسل {LOCKED_COPY} امکان‌پذیر است.
              </p>
            </Alert>
          ) : null}

          {/* Voters loading */}
          {votersQuery.isLoading && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
              <InlineLoader label="در حال دریافت رأی‌دهندگان..." />
            </div>
          )}

          {/* Voters error */}
          {votersQuery.isError && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
              <ErrorState
                title="دریافت فهرست رأی‌دهندگان ناموفق بود"
                message={normalizeApiError(votersQuery.error).message}
                onRetry={() => votersQuery.refetch()}
              />
            </div>
          )}

          {/* Empty */}
          {votersQuery.data && voters.length === 0 && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
              <EmptyState
                icon={filtersActive ? Search : Users}
                title={filtersActive ? 'رأی‌دهنده‌ای یافت نشد' : 'هنوز رأی‌دهنده‌ای ثبت نشده است'}
                description={
                  filtersActive
                    ? 'با تغییر فیلترها یا عبارت جستجو، نتیجه پیدا کنید.'
                    : canAdd
                      ? 'برای شروع، اولین رأی‌دهنده را اضافه کنید یا فایل اکسل را وارد کنید.'
                      : 'برای این انتخاب رأی‌دهنده‌ای ثبت نشده است.'
                }
                action={
                  filtersActive ? (
                    <Button size="sm" variant="secondary" onClick={clearFilters}>
                      پاک کردن فیلترها
                    </Button>
                  ) : canAdd ? (
                    <div className="flex flex-wrap gap-2 justify-center">
                      <Button size="sm" iconLeft={<Plus className="h-4 w-4" />} onClick={() => setFormTarget({ mode: 'create' })}>
                        افزودن رأی‌دهنده
                      </Button>
                      {canEdit && (
                        <Button
                          size="sm"
                          variant="secondary"
                          iconLeft={<Upload className="h-4 w-4" />}
                          onClick={() => setImportOpen(true)}
                        >
                          واردات اکسل
                        </Button>
                      )}
                    </div>
                  ) : undefined
                }
              />
            </div>
          )}

          {/* Table */}
          {votersQuery.data && voters.length > 0 && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-right text-[var(--color-text-muted)] border-b border-[var(--color-border)]">
                      <th className="px-5 py-3 font-medium">رأی‌دهنده</th>
                      <th className="px-5 py-3 font-medium">موبایل</th>
                      <th className="px-5 py-3 font-medium hidden md:table-cell">کد ملی</th>
                      <th className="px-5 py-3 font-medium">وزن</th>
                      <th className="px-5 py-3 font-medium">وضعیت</th>
                      <th className="px-5 py-3 font-medium">رأی</th>
                      <th className="px-5 py-3 font-medium hidden lg:table-cell">تاریخ ایجاد</th>
                      <th className="px-5 py-3 font-medium">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {voters.map((voter) => (
                      <tr
                        key={voter.id}
                        className="border-b border-[var(--color-border)] last:border-b-0 hover:bg-[var(--color-bg)]/60"
                        data-testid={`voter-row-${voter.id}`}
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-[var(--color-text)]">{voter.display_name}</div>
                          {voter.has_draft && !voter.voted && (
                            <span className="inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--color-info)]/10 text-[var(--color-info)]">
                              پیش‌نویس دارد
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <span className="font-mono text-[var(--color-text)]" dir="ltr">
                            {voter.mobile}
                          </span>
                        </td>
                        <td className="px-5 py-3 hidden md:table-cell">
                          {voter.national_code ? (
                            <span className="font-mono text-[var(--color-text)]" dir="ltr">
                              {voter.national_code}
                            </span>
                          ) : (
                            <span className="text-[var(--color-text-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-[var(--color-text)]">{toPersianDigits(voter.weight)}</td>
                        <td className="px-5 py-3">
                          {voter.status === 'blocked' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-[var(--color-danger)]/10 text-[var(--color-danger)]">
                              مسدود
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-[var(--color-success)]/10 text-[var(--color-success)]">
                              فعال
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3">
                          {voter.voted ? (
                            <div className="flex flex-col items-start gap-1">
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-[var(--color-success)]/10 text-[var(--color-success)] whitespace-nowrap">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                رأی داده
                              </span>
                              {voter.submitted_date && (
                                <span className="text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                                  {formatDateOnly(voter.submitted_date)}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-[var(--color-text-muted)]/10 text-[var(--color-text-muted)] whitespace-nowrap">
                              رأی نداده
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-[var(--color-text-muted)] whitespace-nowrap hidden lg:table-cell">
                          {formatJalaliDateSafe(voter.created_at)}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setFormTarget({ mode: 'edit', voter })}
                              disabled={!canEdit}
                              title={!canEdit ? LOCKED_COPY : undefined}
                              aria-label={`ویرایش ${voter.display_name}`}
                              iconLeft={<Pencil className="h-4 w-4" />}
                            >
                              ویرایش
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10"
                              onClick={() => setDeleteTarget(voter)}
                              disabled={!canEdit}
                              title={!canEdit ? LOCKED_COPY : undefined}
                              aria-label={`حذف ${voter.display_name}`}
                              iconLeft={<Trash2 className="h-4 w-4" />}
                            >
                              حذف
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Pagination footer */}
              <div className="px-5 py-4 border-t border-[var(--color-border)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-[var(--color-text-muted)]">
                  <span>
                    نمایش {toPersianDigits(from)} تا {toPersianDigits(to)} از {toPersianDigits(total)} رأی‌دهنده
                  </span>
                  <div className="w-36">
                    <SelectField
                      aria-label="تعداد ردیف در صفحه"
                      value={pageSize}
                      onChange={(e) => {
                        setPageSize(Number(e.target.value));
                        setPage(1);
                      }}
                    >
                      {PAGE_SIZES.map((size) => (
                        <option key={size} value={size}>
                          {toPersianDigits(size)} در صفحه
                        </option>
                      ))}
                    </SelectField>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    iconLeft={<ChevronRight className="h-4 w-4" />}
                    onClick={() => setPage(Math.max(1, currentPage - 1))}
                    disabled={currentPage <= 1 || votersQuery.isFetching}
                  >
                    قبلی
                  </Button>
                  <span className="text-sm text-[var(--color-text-muted)] whitespace-nowrap px-1">
                    صفحه {toPersianDigits(currentPage)} از {toPersianDigits(totalPages)}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    iconRight={<ChevronLeft className="h-4 w-4" />}
                    onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage >= totalPages || votersQuery.isFetching}
                  >
                    بعدی
                  </Button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Add / Edit dialog */}
      {formTarget && selectedId && (
        <VoterFormDialog
          key={formTarget.mode === 'edit' ? formTarget.voter.id : 'new'}
          electionId={selectedId}
          voter={formTarget.mode === 'edit' ? formTarget.voter : null}
          onClose={() => setFormTarget(null)}
        />
      )}

      {/* Import dialog */}
      {importOpen && selectedId && (
        <ImportVotersDialog electionId={selectedId} onClose={() => setImportOpen(false)} />
      )}

      {/* Delete confirmation */}
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        onClose={() => {
          if (!deleteMutation.isPending) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
        title="حذف رأی‌دهنده"
        message={
          deleteTarget
            ? `آیا از حذف رأی‌دهنده «${deleteTarget.display_name}» (${deleteTarget.mobile}) اطمینان دارید؟ این عمل غیرقابل بازگشت است.`
            : ''
        }
        confirmText="حذف"
        cancelText="انصراف"
        variant="danger"
        loading={deleteMutation.isPending}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Add / Edit voter dialog
// ---------------------------------------------------------------------------
function VoterFormDialog({
  electionId,
  voter,
  onClose,
}: {
  electionId: string;
  voter: AdminVoter | null;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const createMutation = useCreateVoter(electionId);
  const updateMutation = useUpdateVoter(electionId);
  const isEdit = !!voter;
  const isSaving = createMutation.isPending || updateMutation.isPending;

  const [displayName, setDisplayName] = useState(voter?.display_name ?? '');
  const [mobile, setMobile] = useState(voter?.mobile ?? '');
  const [nationalCode, setNationalCode] = useState(voter?.national_code ?? '');
  const [weight, setWeight] = useState(voter ? String(voter.weight) : '100');
  const [status, setStatus] = useState<VoterStatus>(voter?.status ?? 'active');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const clearError = (key: string) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;

    const nextErrors: Record<string, string> = {};
    if (!displayName.trim()) nextErrors.displayName = 'نام نمایشی را وارد کنید';

    let normalizedMobile: string | null = null;
    if (!isEdit) {
      normalizedMobile = normalizeIranianMobile(mobile);
      if (!normalizedMobile) nextErrors.mobile = 'شماره موبایل نامعتبر است (مثال: ۰۹۱۲۳۴۵۶۷۸۹)';
    }

    const code = toEnglishDigits(nationalCode.trim());
    if (code && !/^\d{10}$/.test(code)) nextErrors.nationalCode = 'کد ملی باید ۱۰ رقم باشد';

    const weightValue = Number(weight);
    if (weight.trim() === '' || !Number.isInteger(weightValue) || weightValue < 1) {
      nextErrors.weight = 'وزن باید عدد صحیح حداقل ۱ باشد';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    try {
      if (isEdit && voter) {
        const payload: UpdateVoterPayload = {
          display_name: displayName.trim(),
          national_code: code || null,
          weight: weightValue,
          status,
        };
        await updateMutation.mutateAsync({ id: voter.id, payload });
        showToast({ type: 'success', title: 'تغییرات رأی‌دهنده ذخیره شد', message: displayName.trim() });
      } else {
        const payload: CreateVoterPayload = {
          display_name: displayName.trim(),
          mobile: normalizedMobile ?? mobile.trim(),
          weight: weightValue,
        };
        if (code) payload.national_code = code;
        await createMutation.mutateAsync(payload);
        showToast({ type: 'success', title: 'رأی‌دهنده افزوده شد', message: displayName.trim() });
      }
      onClose();
    } catch (error) {
      showToast({
        type: 'error',
        title: isEdit ? 'ذخیره رأی‌دهنده ناموفق بود' : 'افزودن رأی‌دهنده ناموفق بود',
        message: normalizeApiError(error).message,
      });
    }
  };

  return (
    <Dialog
      isOpen
      onClose={() => {
        if (!isSaving) onClose();
      }}
      title={isEdit ? 'ویرایش رأی‌دهنده' : 'افزودن رأی‌دهنده'}
      description={isEdit ? voter?.display_name : 'اطلاعات رأی‌دهنده جدید را وارد کنید'}
      size="md"
      closeOnOverlayClick={!isSaving}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input
          id="voter-display-name"
          label="نام نمایشی"
          value={displayName}
          onChange={(e) => {
            setDisplayName(e.target.value);
            clearError('displayName');
          }}
          error={errors.displayName}
          disabled={isSaving}
          placeholder="نام و نام خانوادگی"
          autoComplete="off"
          autoFocus
        />

        {!isEdit && (
          <Input
            id="voter-mobile"
            label="شماره موبایل"
            value={mobile}
            onChange={(e) => {
              setMobile(e.target.value);
              clearError('mobile');
            }}
            error={errors.mobile}
            disabled={isSaving}
            dir="ltr"
            className="text-left font-mono"
            inputMode="tel"
            placeholder="09123456789"
            hint="پس از ذخیره، شماره موبایل قابل ویرایش نیست. برای اصلاح، رأی‌دهنده را حذف و دوباره اضافه کنید."
            autoComplete="off"
          />
        )}

        <Input
          id="voter-national-code"
          label="کد ملی (اختیاری)"
          value={nationalCode}
          onChange={(e) => {
            setNationalCode(e.target.value);
            clearError('nationalCode');
          }}
          error={errors.nationalCode}
          disabled={isSaving}
          dir="ltr"
          className="text-left font-mono"
          inputMode="numeric"
          maxLength={10}
          placeholder="1234567890"
          hint="کد ملی ۱۰ رقمی؛ می‌توانید خالی بگذارید."
          autoComplete="off"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            id="voter-weight"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            label="وزن رأی"
            value={weight}
            onChange={(e) => {
              setWeight(e.target.value);
              clearError('weight');
            }}
            error={errors.weight}
            disabled={isSaving}
            hint="عدد صحیح حداقل ۱؛ وزن پایه ۱۰۰ است."
          />

          {isEdit && (
            <SelectField
              label="وضعیت"
              value={status}
              onChange={(e) => setStatus(e.target.value as VoterStatus)}
              disabled={isSaving}
              hint="رأی‌دهنده مسدود نمی‌تواند وارد سامانه رأی‌دهی شود."
            >
              <option value="active">فعال</option>
              <option value="blocked">مسدود</option>
            </SelectField>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSaving}>
            انصراف
          </Button>
          <Button type="submit" loading={isSaving}>
            {isEdit ? 'ذخیره تغییرات' : 'افزودن رأی‌دهنده'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Import dialog
// ---------------------------------------------------------------------------
function ImportVotersDialog({ electionId, onClose }: { electionId: string; onClose: () => void }) {
  const { showToast } = useToast();
  const importMutation = useImportVoters(electionId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const [result, setResult] = useState<VotersImportResult | null>(null);
  const isPending = importMutation.isPending;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    setFileError('');
    setResult(null);
  };

  const handleImport = async () => {
    if (isPending) return;
    if (!file) {
      setFileError('ابتدا یک فایل XLSX یا CSV انتخاب کنید');
      return;
    }
    try {
      const response = await importMutation.mutateAsync(file);
      setResult(response);
      setFile(null);
      if (inputRef.current) inputRef.current.value = '';
      showToast({
        type: response.errors.length > 0 ? 'warning' : 'success',
        title: 'واردات رأی‌دهندگان انجام شد',
        message: `${toPersianDigits(response.created)} رأی‌دهنده افزوده شد و ${toPersianDigits(response.skipped)} ردیف رد شد.`,
      });
    } catch (error) {
      showToast({ type: 'error', title: 'واردات ناموفق بود', message: normalizeApiError(error).message });
    }
  };

  const resetForAnotherFile = () => {
    setResult(null);
    setFile(null);
    setFileError('');
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <Dialog
      isOpen
      onClose={() => {
        if (!isPending) onClose();
      }}
      title="واردات رأی‌دهندگان از فایل"
      description="افزودن گروهی رأی‌دهندگان از طریق فایل اکسل یا CSV"
      size="lg"
      closeOnOverlayClick={!isPending}
    >
      <div className="space-y-4">
        {result ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-[var(--color-success)]/30 bg-[var(--color-success)]/10 p-4">
                <div className="text-xs text-[var(--color-text-muted)]">افزوده‌شده</div>
                <div className="text-2xl font-bold text-[var(--color-success)] mt-1">
                  {toPersianDigits(result.created)}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--color-warning)]/30 bg-[var(--color-warning)]/10 p-4">
                <div className="text-xs text-[var(--color-text-muted)]">ردشده</div>
                <div className="text-2xl font-bold text-[var(--color-warning)] mt-1">
                  {toPersianDigits(result.skipped)}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
                <div className="text-xs text-[var(--color-text-muted)]">تعداد خطاها</div>
                <div className="text-2xl font-bold text-[var(--color-text)] mt-1">
                  {toPersianDigits(result.errors.length)}
                </div>
              </div>
            </div>

            {result.errors.length > 0 ? (
              <div>
                <h3 className="text-sm font-medium text-[var(--color-text)] mb-2">جزئیات خطاها</h3>
                <ul className="max-h-56 overflow-y-auto rounded-xl border border-[var(--color-border)] divide-y divide-[var(--color-border)] text-sm">
                  {result.errors.map((item, index) => (
                    <li key={`${item.row}-${index}`} className="px-3 py-2 flex items-start gap-2">
                      <span className="text-[var(--color-text-muted)] whitespace-nowrap">
                        ردیف {toPersianDigits(item.row)}:
                      </span>
                      <span className="text-[var(--color-text)]">{item.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <Alert tone="success" title="همه ردیف‌ها با موفقیت وارد شدند">
                <p>هیچ خطایی در پردازش فایل گزارش نشد.</p>
              </Alert>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="secondary" iconLeft={<FileSpreadsheet className="h-4 w-4" />} onClick={resetForAnotherFile} disabled={isPending}>
                واردات فایل دیگر
              </Button>
              <Button type="button" onClick={onClose} disabled={isPending}>
                بستن
              </Button>
            </div>
          </>
        ) : (
          <>
            <div>
              <label htmlFor="voters-import-file" className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                فایل رأی‌دهندگان
              </label>
              <input
                ref={inputRef}
                id="voters-import-file"
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                disabled={isPending}
                className="block w-full text-sm text-[var(--color-text-muted)] rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] cursor-pointer file:mr-3 file:py-2.5 file:px-4 file:rounded-r-lg file:border-0 file:bg-[var(--color-primary)]/10 file:text-[var(--color-primary)] file:font-medium hover:file:bg-[var(--color-primary)]/20 disabled:opacity-50 disabled:cursor-not-allowed"
                aria-describedby="voters-import-hint"
                aria-invalid={fileError ? 'true' : 'false'}
              />
              {fileError ? (
                <p className="mt-1.5 text-sm text-[var(--color-danger)]" role="alert">
                  {fileError}
                </p>
              ) : (
                <p id="voters-import-hint" className="mt-1.5 text-sm text-[var(--color-text-muted)]">
                  {file ? (
                    <>
                      فایل انتخاب‌شده: <span className="font-medium text-[var(--color-text)]">{file.name}</span> (
                      {toPersianDigits(Math.max(1, Math.round(file.size / 1024)))} کیلوبایت)
                    </>
                  ) : (
                    'فرمت‌های پشتیبانی‌شده: XLSX و CSV (فایل‌های XLS پشتیبانی نمی‌شوند).'
                  )}
                </p>
              )}
            </div>

            <Alert tone="info" title="ساختار فایل">
              <p>
                ستون‌های قابل شناسایی (فارسی یا انگلیسی): نام نمایشی / display_name، موبایل / mobile، وزن / weight،
                کد ملی / national_code. اگر سطر عنوان وجود نداشته باشد، ترتیب ستون‌ها این‌گونه فرض می‌شود: کد ملی،
                موبایل، نام، وزن.
              </p>
              <p>موبایل‌های تکراری و ردیف‌های نامعتبر نادیده گرفته شده و در گزارش خطاها نمایش داده می‌شوند.</p>
            </Alert>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="ghost" onClick={onClose} disabled={isPending}>
                انصراف
              </Button>
              <Button
                type="button"
                iconLeft={<Upload className="h-4 w-4" />}
                onClick={handleImport}
                loading={isPending}
                disabled={!file || isPending}
              >
                شروع واردات
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
