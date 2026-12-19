// HiShot Tally — Admin Candidates Screen

import { useEffect, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { toPersianDigits } from '@shared/utils';
import { Button, ConfirmDialog, Dialog, Input, Textarea, useToast } from '@shared/components';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  Image as ImageIcon,
  Vote,
} from 'lucide-react';
import {
  normalizeApiError,
  useCandidates,
  useCreateCandidate,
  useDeleteCandidate,
  useElections,
  useReorderCandidates,
  useUpdateCandidate,
  type AdminCandidate,
  type CandidatePayload,
} from '../api';
import {
  Alert,
  EmptyState,
  ErrorState,
  InlineLoader,
  PageHeader,
  SelectField,
  electionStateLabel,
} from '../components/ui';

const MUTABLE_STATES = ['draft', 'configured', 'scheduled'];

export function CandidatesScreen() {
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const electionsQuery = useElections();
  const elections = electionsQuery.data ?? [];
  const electionIdParam = searchParams.get('electionId') ?? '';
  const selectedElection = elections.find((election) => election.id === electionIdParam) ?? elections[0] ?? null;
  const selectedId = selectedElection?.id ?? '';

  const candidatesQuery = useCandidates(selectedId);
  const deleteMutation = useDeleteCandidate(selectedId);
  const reorderMutation = useReorderCandidates(selectedId);

  const [search, setSearch] = useState('');
  const [formTarget, setFormTarget] = useState<{ mode: 'create' } | { mode: 'edit'; candidate: AdminCandidate } | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<AdminCandidate | null>(null);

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

  // Reset dialog state when switching election.
  useEffect(() => {
    setFormTarget(null);
    setDeleteTarget(null);
    setSearch('');
  }, [selectedId]);

  const candidates = candidatesQuery.data ?? [];
  const locked = !!selectedElection && !MUTABLE_STATES.includes(selectedElection.state);
  const query = search.trim().toLowerCase();
  const filteredCandidates = candidates.filter(
    (candidate) =>
      query === '' ||
      candidate.name.toLowerCase().includes(query) ||
      (candidate.description ?? '').toLowerCase().includes(query)
  );
  const searchActive = query !== '';
  const nextOrder = candidates.reduce((max, candidate) => Math.max(max, candidate.display_order), -1) + 1;

  const handleMove = (index: number, direction: -1 | 1) => {
    if (locked || searchActive || reorderMutation.isPending) return;
    const target = index + direction;
    if (target < 0 || target >= candidates.length) return;
    const ids = candidates.map((candidate) => candidate.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorderMutation.mutate(ids, {
      onSuccess: () => showToast({ type: 'success', title: 'ترتیب کاندیداها ذخیره شد' }),
      onError: (error) =>
        showToast({ type: 'error', title: 'تغییر ترتیب ناموفق بود', message: normalizeApiError(error).message }),
    });
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    deleteMutation.mutate(target.id, {
      onSuccess: () => {
        setDeleteTarget(null);
        showToast({ type: 'success', title: 'کاندیدا حذف شد', message: target.name });
      },
      onError: (error) => {
        setDeleteTarget(null);
        showToast({ type: 'error', title: 'حذف کاندیدا ناموفق بود', message: normalizeApiError(error).message });
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="مدیریت کاندیداها"
        subtitle="افزودن، ویرایش، حذف و تغییر ترتیب کاندیداهای انتخاب"
        actions={
          selectedId && !locked && !electionsQuery.isLoading ? (
            <Button iconLeft={<Plus className="h-4 w-4" />} onClick={() => setFormTarget({ mode: 'create' })}>
              افزودن کاندیدا
            </Button>
          ) : undefined
        }
      />

      {/* Election selector */}
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="sm:w-96">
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
        </div>
        <div className="sm:w-72 sm:self-end">
          <Input
            type="search"
            placeholder="جستجو در نام یا توضیحات کاندیدا..."
            aria-label="جستجوی کاندیدا"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            disabled={!selectedId}
          />
        </div>
      </div>

      {/* States */}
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
            icon={Vote}
            title="هنوز انتخاباتی ثبت نشده است"
            description="برای مدیریت کاندیداها ابتدا یک انتخاب ایجاد کنید."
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
          {locked && (
            <Alert tone="warning" title="ویرایش کاندیداها در این وضعیت قفل است">
              <p>
                وضعیت انتخاب «{electionStateLabel(selectedElection.state)}» است. کاندیداها تنها در وضعیت‌های
                پیش‌نویس، پیکربندی‌شده و زمان‌بندی‌شده قابل افزودن، ویرایش، حذف و جابه‌جایی هستند؛ در حال حاضر فهرست
                فقط برای مشاهده در دسترس است.
              </p>
            </Alert>
          )}

          {candidatesQuery.isLoading && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
              <InlineLoader label="در حال دریافت کاندیداها..." />
            </div>
          )}

          {candidatesQuery.isError && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
              <ErrorState
                title="دریافت کاندیداها ناموفق بود"
                message={normalizeApiError(candidatesQuery.error).message}
                onRetry={() => candidatesQuery.refetch()}
              />
            </div>
          )}

          {candidatesQuery.data && candidates.length === 0 && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
              <EmptyState
                icon={Vote}
                title="هنوز کاندیدایی ثبت نشده است"
                description={
                  locked
                    ? 'برای این انتخاب کاندیدایی تعریف نشده است.'
                    : 'برای شروع، اولین کاندیدا را اضافه کنید.'
                }
                action={
                  !locked ? (
                    <Button size="sm" iconLeft={<Plus className="h-4 w-4" />} onClick={() => setFormTarget({ mode: 'create' })}>
                      افزودن کاندیدا
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )}

          {candidatesQuery.data && candidates.length > 0 && filteredCandidates.length === 0 && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl">
              <EmptyState
                icon={Search}
                title="کاندیدایی یافت نشد"
                description="عبارت جستجو را تغییر دهید."
              />
            </div>
          )}

          {candidatesQuery.data && filteredCandidates.length > 0 && (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden">
              {searchActive && (
                <div className="px-5 py-3 border-b border-[var(--color-border)] text-xs text-[var(--color-text-muted)]">
                  جستجو فعال است؛ برای تغییر ترتیب کاندیداها، جستجو را پاک کنید.
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-right text-[var(--color-text-muted)] border-b border-[var(--color-border)]">
                      <th className="px-5 py-3 font-medium w-16">ترتیب</th>
                      <th className="px-5 py-3 font-medium">کاندیدا</th>
                      <th className="px-5 py-3 font-medium hidden md:table-cell">تصویر</th>
                      <th className="px-5 py-3 font-medium">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCandidates.map((candidate) => {
                      const index = candidates.findIndex((item) => item.id === candidate.id);
                      const isFirst = index <= 0;
                      const isLast = index >= candidates.length - 1;
                      const busy = reorderMutation.isPending;
                      return (
                        <tr
                          key={candidate.id}
                          className="border-b border-[var(--color-border)] last:border-b-0 hover:bg-[var(--color-bg)]/60"
                          data-testid={`candidate-row-${candidate.id}`}
                        >
                          <td className="px-5 py-3 text-[var(--color-text-muted)]">
                            {toPersianDigits(candidate.display_order)}
                          </td>
                          <td className="px-5 py-3">
                            <div className="font-medium text-[var(--color-text)]">{candidate.name}</div>
                            {candidate.description && (
                              <div className="text-xs text-[var(--color-text-muted)] mt-1 line-clamp-2 max-w-xl">
                                {candidate.description}
                              </div>
                            )}
                          </td>
                          <td className="px-5 py-3 hidden md:table-cell">
                            {candidate.photo_path ? (
                              <span
                                className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)] max-w-[180px]"
                                title={candidate.photo_path}
                              >
                                <ImageIcon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                                <span className="truncate font-mono" dir="ltr">
                                  {candidate.photo_path}
                                </span>
                              </span>
                            ) : (
                              <span className="text-xs text-[var(--color-text-muted)]">—</span>
                            )}
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex flex-wrap items-center gap-1">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleMove(index, -1)}
                                disabled={locked || searchActive || busy || isFirst}
                                title={searchActive ? 'برای تغییر ترتیب، جستجو را پاک کنید' : 'انتقال به بالا'}
                                aria-label={`انتقال ${candidate.name} به بالا`}
                                iconLeft={<ArrowUp className="h-4 w-4" />}
                              >
                                بالا
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleMove(index, 1)}
                                disabled={locked || searchActive || busy || isLast}
                                title={searchActive ? 'برای تغییر ترتیب، جستجو را پاک کنید' : 'انتقال به پایین'}
                                aria-label={`انتقال ${candidate.name} به پایین`}
                                iconLeft={<ArrowDown className="h-4 w-4" />}
                              >
                                پایین
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setFormTarget({ mode: 'edit', candidate })}
                                disabled={locked}
                                aria-label={`ویرایش ${candidate.name}`}
                                iconLeft={<Pencil className="h-4 w-4" />}
                              >
                                ویرایش
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10"
                                onClick={() => setDeleteTarget(candidate)}
                                disabled={locked}
                                aria-label={`حذف ${candidate.name}`}
                                iconLeft={<Trash2 className="h-4 w-4" />}
                              >
                                حذف
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-5 py-3 border-t border-[var(--color-border)] text-xs text-[var(--color-text-muted)] flex flex-wrap items-center gap-x-4 gap-y-1">
                <span>
                  {toPersianDigits(filteredCandidates.length)} از {toPersianDigits(candidates.length)} کاندیدا
                </span>
                <span>
                  حداکثر انتخاب هر رأی‌دهنده: {toPersianDigits(selectedElection.max_selections)} — برندگان:{' '}
                  {toPersianDigits(selectedElection.winners_count)}
                </span>
              </div>
            </div>
          )}
        </>
      )}

      {/* Add / Edit dialog */}
      {formTarget && selectedId && (
        <CandidateFormDialog
          key={formTarget.mode === 'edit' ? formTarget.candidate.id : 'new'}
          electionId={selectedId}
          candidate={formTarget.mode === 'edit' ? formTarget.candidate : null}
          defaultOrder={nextOrder}
          onClose={() => setFormTarget(null)}
        />
      )}

      {/* Delete confirmation */}
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        onClose={() => {
          if (!deleteMutation.isPending) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
        title="حذف کاندیدا"
        message={
          deleteTarget
            ? `آیا از حذف کاندیدای «${deleteTarget.name}» اطمینان دارید؟ این عمل غیرقابل بازگشت است.`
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

function CandidateFormDialog({
  electionId,
  candidate,
  defaultOrder,
  onClose,
}: {
  electionId: string;
  candidate: AdminCandidate | null;
  defaultOrder: number;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const createMutation = useCreateCandidate(electionId);
  const updateMutation = useUpdateCandidate(electionId);
  const isEdit = !!candidate;
  const isSaving = createMutation.isPending || updateMutation.isPending;

  const [name, setName] = useState(candidate?.name ?? '');
  const [description, setDescription] = useState(candidate?.description ?? '');
  const [photoPath, setPhotoPath] = useState(candidate?.photo_path ?? '');
  const [displayOrder, setDisplayOrder] = useState(
    candidate ? String(candidate.display_order) : String(defaultOrder)
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'نام کاندیدا را وارد کنید';

    let order: number | null = null;
    if (displayOrder.trim() !== '') {
      const parsed = Number(displayOrder);
      if (!Number.isInteger(parsed) || parsed < 0) {
        nextErrors.displayOrder = 'ترتیب نمایش باید عدد صحیح نامنفی باشد';
      } else {
        order = parsed;
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload: CandidatePayload = {
      name: name.trim(),
      description: description.trim() || null,
      photo_path: photoPath.trim() || null,
    };
    if (order !== null) payload.display_order = order;

    try {
      if (isEdit && candidate) {
        await updateMutation.mutateAsync({ id: candidate.id, payload });
        showToast({ type: 'success', title: 'تغییرات کاندیدا ذخیره شد' });
      } else {
        await createMutation.mutateAsync(payload);
        showToast({ type: 'success', title: 'کاندیدا افزوده شد', message: name.trim() });
      }
      onClose();
    } catch (error) {
      showToast({
        type: 'error',
        title: isEdit ? 'ذخیره کاندیدا ناموفق بود' : 'افزودن کاندیدا ناموفق بود',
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
      title={isEdit ? 'ویرایش کاندیدا' : 'افزودن کاندیدا'}
      description={isEdit ? candidate?.name : 'اطلاعات کاندیدای جدید را وارد کنید'}
      size="md"
      closeOnOverlayClick={!isSaving}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input
          id="candidate-name"
          label="نام کاندیدا"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setErrors((prev) => ({ ...prev, name: '' }));
          }}
          error={errors.name}
          disabled={isSaving}
          placeholder="نام و نام خانوادگی"
          autoComplete="off"
          autoFocus
        />

        <Textarea
          id="candidate-description"
          label="توضیحات (اختیاری)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          disabled={isSaving}
          rows={3}
          placeholder="معرفی کوتاه کاندیدا..."
        />

        <Input
          id="candidate-photo"
          label="مسیر تصویر (اختیاری)"
          value={photoPath}
          onChange={(e) => setPhotoPath(e.target.value)}
          disabled={isSaving}
          dir="ltr"
          className="text-left font-mono"
          placeholder="/uploads/candidates/photo.jpg"
          hint="مسیر یا نشانی تصویر کاندیدا (photo_path)."
          autoComplete="off"
        />

        <Input
          id="candidate-order"
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          label="ترتیب نمایش"
          value={displayOrder}
          onChange={(e) => {
            setDisplayOrder(e.target.value);
            setErrors((prev) => ({ ...prev, displayOrder: '' }));
          }}
          error={errors.displayOrder}
          disabled={isSaving}
          hint="عدد کوچک‌تر زودتر نمایش داده می‌شود. خالی گذاشتن یعنی تعیین خودکار."
        />

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={isSaving}>
            انصراف
          </Button>
          <Button type="submit" loading={isSaving}>
            {isEdit ? 'ذخیره تغییرات' : 'افزودن کاندیدا'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
