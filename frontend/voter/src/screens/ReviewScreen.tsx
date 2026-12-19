// HiShot Tally — Review & Confirm Screen

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ConfirmDialog } from '@shared/components';
import { useFinalizeBallot, useDraft, useElection, useCandidates } from '@shared/hooks/useApi';
import { cn, toPersianDigits } from '@shared/utils';
import { AlertTriangle, CheckCircle, AlertCircle, Loader2, ArrowLeft, RotateCcw } from 'lucide-react';
import { getApiErrorMessage } from '../lib/apiError';

export function ReviewScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const { data: election, isLoading: electionLoading } = useElection(electionSlug!);
  const { data: candidates } = useCandidates(electionSlug!);
  const {
    data: draft,
    isLoading: draftLoading,
    isError: draftError,
    isFetching: draftFetching,
    refetch: refetchDraft,
  } = useDraft(electionSlug!);
  const finalizeBallot = useFinalizeBallot(electionSlug!);

  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [idempotencyKey] = useState(() => `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

  const selectedIds = draft?.candidate_ids || [];
  const maxSelections = election?.max_selections || 5;
  const isEmpty = selectedIds.length === 0;

  // `consentEmpty` comes from the confirmation dialog: the dialog is the
  // explicit consent for submitting an empty ballot, so the submit must not
  // re-check the stale `confirmEmpty` state from the same render.
  const handleSubmit = async (consentEmpty = false) => {
    if (finalizeBallot.isPending) return;

    if (isEmpty && !confirmEmpty && !consentEmpty) {
      setShowConfirmDialog(true);
      return;
    }

    try {
      const result = await finalizeBallot.mutateAsync({
        candidate_ids: selectedIds,
        idempotency_key: idempotencyKey,
        confirm_empty: isEmpty,
      });

      // Refresh cached participation/status so the success page and the layout
      // know the voter has submitted (and the draft no longer matters).
      void queryClient.invalidateQueries({ queryKey: ['election-status', electionSlug] });
      void queryClient.invalidateQueries({ queryKey: ['election', electionSlug] });
      void queryClient.invalidateQueries({ queryKey: ['draft', electionSlug] });
      void queryClient.invalidateQueries({ queryKey: ['voter-dashboard', electionSlug] });

      // Idempotent retry: if the ballot was already recorded by an earlier
      // attempt the backend may answer 200 with an empty receipt_code and a
      // "already recorded" message. Never show that as a failure.
      const alreadyVoted = !result.receipt_code;
      navigate(`/${electionSlug}/success`, {
        state: {
          receipt_code: result.receipt_code,
          submitted_date: result.submitted_date,
          already_voted: alreadyVoted,
          message: result.message,
        },
      });
    } catch {
      // Error handled by the shared mutation toast; also shown inline below.
    }
  };

  const handleBack = () => {
    navigate(`/${electionSlug}/candidates`);
  };

  // Election state
  if (electionLoading || draftLoading) {
    return <div className="flex-1 flex items-center justify-center p-4"><Loader2 className="h-8 w-8 animate-spin text-[var(--color-primary)]" /></div>;
  }

  if (!election) {
    return <div className="flex-1 flex items-center justify-center p-4 text-center">انتخاب یافت نشد</div>;
  }

  // Never treat a failed draft load as an empty ballot: that would let the
  // voter accidentally submit no selections.
  if (draftError && !draft) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 text-center">
        <div className="max-w-sm">
          <AlertCircle className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2">خطا در بارگذاری انتخاب‌های شما</h2>
          <p className="text-[var(--color-text-muted)] mb-6">
            برای جلوگیری از ثبت اشتباه رأی، تا دریافت مجدد پیش‌نویس امکان ارسال وجود ندارد.
          </p>
          <Button
            onClick={() => refetchDraft()}
            loading={draftFetching}
            iconLeft={<RotateCcw className="h-4 w-4" />}
          >
            تلاش مجدد
          </Button>
        </div>
      </div>
    );
  }

  const isVotable = election.state === 'open';

  if (!isVotable) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 text-center">
        <AlertCircle className="h-12 w-12 text-[var(--color-warning)] mx-auto mb-4" />
        <h2 className="text-xl font-semibold">رای‌دهی در حال حاضر فعال نیست</h2>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col p-4">
      <div className="w-full max-w-xl mx-auto flex-1 flex flex-col">
        {/* Header */}
        <div className="mb-6">
          <Button variant="ghost" size="sm" onClick={handleBack} className="mb-4">
            <ArrowLeft className="h-4 w-4" />
            بازگشت
          </Button>
          <h1 className="text-2xl font-bold text-[var(--color-text)] text-center">بررسی و تأیید نهایی</h1>
        </div>

        {/* Warning Banner */}
        <div className="mb-6 p-4 bg-[var(--color-warning)]/10 border border-[var(--color-warning)]/20 rounded-xl flex gap-3">
          <AlertTriangle className="h-6 w-6 text-[var(--color-warning)] flex-shrink-0 mt-0.5" />
          <div>
            <h3 className="font-semibold text-[var(--color-text)]">ارسال نهایی غیرقابل بازگشت است</h3>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              پس از تأیید، امکان تغییر یا لغو رای وجود نخواهد داشت. لطفاً انتخاب‌های خود را با دقت بررسی کنید.
            </p>
          </div>
        </div>

        {/* Selected Candidates */}
        <div className="mb-6">
          <h2 className="font-semibold text-[var(--color-text)] mb-3">کاندیداهای انتخابی شما:</h2>
          <div className="space-y-2">
            {selectedIds.length > 0 ? (
              selectedIds.map((id) => {
                const candidate = candidates?.find((c) => c.id === id);
                return (
                  <div
                    key={id}
                    className="flex items-center gap-3 p-3 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[var(--color-primary)]/20 flex items-center justify-center flex-shrink-0">
                      <CheckCircle className="h-5 w-5 text-[var(--color-primary)]" />
                    </div>
                    <span className="text-[var(--color-text)]">{candidate?.name || 'کاندیدا'}</span>
                  </div>
                );
              })
            ) : (
              <div className="p-4 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-center text-[var(--color-text-muted)]">
                هیچ کاندیدایی انتخاب نشده است (رأی خالی)
              </div>
            )}
          </div>
        </div>

        {/* Selection Count Warning */}
        <div className={cn(
          'mb-4 p-3 rounded-lg',
          isEmpty ? 'bg-[var(--color-warning)]/10 border border-[var(--color-warning)]/20' : 'bg-[var(--color-info)]/10 border border-[var(--color-info)]/20'
        )}>
          <div className="flex items-center gap-2">
            {isEmpty ? (
              <AlertCircle className="h-5 w-5 text-[var(--color-warning)]" />
            ) : (
              <CheckCircle className="h-5 w-5 text-[var(--color-info)]" />
            )}
            <span className="text-sm">
              {isEmpty
                ? `شما ${toPersianDigits(selectedIds.length)} از ${toPersianDigits(maxSelections)} کاندیدا را انتخاب کرده‌اید. آیا می‌خواهید رای خالی ثبت کنید؟`
                : `شما ${toPersianDigits(selectedIds.length)} از ${toPersianDigits(maxSelections)} کاندیدا را انتخاب کرده‌اید.`}
            </span>
          </div>
        </div>

        {/* Empty Ballot Confirmation */}
        {isEmpty && (
          <div className="mb-4">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmEmpty}
                onChange={(e) => setConfirmEmpty(e.target.checked)}
                className="w-4 h-4 rounded border-[var(--color-border)] text-[var(--color-primary)] focus:ring-[var(--color-primary-focus)]"
              />
              <span className="text-sm text-[var(--color-text)]">
                تایید می‌کنم که این رای نهایی است و قابل تغییر نیست (رأی خالی)
              </span>
            </label>
          </div>
        )}

        {/* Submit Error */}
        {finalizeBallot.isError && (
          <div
            role="alert"
            className="mb-4 p-3 rounded-lg bg-[var(--color-danger)]/10 border border-[var(--color-danger)]/30 text-sm text-[var(--color-danger)]"
          >
            {getApiErrorMessage(finalizeBallot.error, 'ثبت نهایی رأی ناموفق بود. لطفاً دوباره تلاش کنید.')}
          </div>
        )}

        {/* Submit Button */}
        <Button
          onClick={() => void handleSubmit()}
          fullWidth
          size="lg"
          loading={finalizeBallot.isPending}
          variant="primary"
          className="py-3"
          disabled={(isEmpty && !confirmEmpty) || finalizeBallot.isPending}
        >
          {isEmpty ? 'ارسال رای خالی' : 'ارسال نهایی رای'}
        </Button>

        <p className="mt-4 text-center text-sm text-[var(--color-text-muted)]">
          با ارسال نهایی، رای شما ثبت شده و کد پیگیری دریافت خواهید کرد.
        </p>

        {/* Confirm Dialog */}
        <ConfirmDialog
          isOpen={showConfirmDialog}
          onClose={() => setShowConfirmDialog(false)}
          onConfirm={() => {
            setConfirmEmpty(true);
            setShowConfirmDialog(false);
            void handleSubmit(true);
          }}
          title="تأیید رای خالی"
          message="شما هیچ کاندیدایی را انتخاب نکرده‌ید. آیا مطمئن هستید که می‌خواهید رای خالی ثبت کنید؟ این کار غیرقابل بازگشت است."
          confirmText="بله، رای خالی ثبت شود"
          cancelText="انصراف"
          variant="danger"
        />
      </div>
    </div>
  );
}