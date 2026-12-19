// HiShot Tally — Candidate Selection Screen

import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@shared/components';
import { Button, CandidateCard, SelectionCounter } from '@shared/components';
import { useCandidates, useSaveDraft, useDraft, useElection } from '@shared/hooks/useApi';
import { Loader2, Save, ArrowRight, AlertCircle, RotateCcw } from 'lucide-react';

const AUTOSAVE_DELAY_MS = 1000;

export function CandidatesScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const { showToast } = useToast();
  const { data: election, isLoading: electionLoading } = useElection(electionSlug!);
  const { data: candidates, isLoading: candidatesLoading } = useCandidates(electionSlug!);
  const {
    data: draft,
    isLoading: draftLoading,
    isError: draftError,
    isFetching: draftFetching,
    refetch: refetchDraft,
  } = useDraft(electionSlug!);
  const saveDraft = useSaveDraft(electionSlug!);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);

  // Stable references used by timers/callbacks.
  const saveDraftRef = useRef(saveDraft.mutateAsync);
  saveDraftRef.current = saveDraft.mutateAsync;
  const hydratedRef = useRef(false);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // JSON of the selection that is known to be persisted on the server (or
  // currently held by the draft cache). `null` until the first hydrate.
  const lastSavedRef = useRef<string | null>(null);
  // Monotonic request counter: only the latest save may update the cache, so
  // an older in-flight response can never overwrite a newer selection.
  const requestSeqRef = useRef(0);

  // Hydrate the selection from the server draft exactly once. Later draft
  // refetches must not clobber what the voter is currently editing.
  useEffect(() => {
    if (hydratedRef.current || !draft) return;
    hydratedRef.current = true;
    const ids = draft.candidate_ids ?? [];
    lastSavedRef.current = JSON.stringify(ids);
    setSelectedIds(ids);
    setIsInitialized(true);
  }, [draft]);

  const persistDraft = useCallback(
    async (ids: string[]): Promise<boolean> => {
      const normalized = [...ids];
      const json = JSON.stringify(normalized);
      // Nothing changed since the last successful save.
      if (lastSavedRef.current === json) return true;

      const seq = ++requestSeqRef.current;
      setIsSaving(true);
      setSaveFailed(false);
      try {
        const response = await saveDraftRef.current({ candidate_ids: normalized });
        if (seq === requestSeqRef.current) {
          const savedIds = response?.candidate_ids ?? normalized;
          lastSavedRef.current = JSON.stringify(savedIds);
          // Keep the Review screen's draft query fresh so it always shows the
          // selection that was just saved.
          queryClient.setQueryData(['draft', electionSlug], response);
        }
        return true;
      } catch {
        // The shared mutation already shows the backend's error toast.
        if (seq === requestSeqRef.current) setSaveFailed(true);
        return false;
      } finally {
        if (seq === requestSeqRef.current) setIsSaving(false);
      }
    },
    [electionSlug, queryClient]
  );

  // Debounced autosave on every selection change (including clearing to []).
  useEffect(() => {
    if (!isInitialized) return;
    const json = JSON.stringify(selectedIds);
    if (lastSavedRef.current === json) return;

    if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current = setTimeout(() => {
      pendingTimerRef.current = null;
      void persistDraft(selectedIds);
    }, AUTOSAVE_DELAY_MS);

    return () => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
    };
  }, [selectedIds, isInitialized, persistDraft]);

  // Clear any pending timer when the screen unmounts.
  useEffect(() => {
    return () => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
    };
  }, []);

  const maxSelections = election?.max_selections || 5;
  const isMaxed = selectedIds.length >= maxSelections;

  const handleToggle = (candidateId: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(candidateId)) {
        return prev.filter((id) => id !== candidateId);
      }
      if (prev.length >= maxSelections) {
        showToast({
          type: 'warning',
          title: `حداکثر ${maxSelections} کاندیدا قابل انتخاب است`,
        });
        return prev;
      }
      return [...prev, candidateId];
    });
  };

  const cancelPendingAutosave = () => {
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  };

  // Manual save: cancel the debounce timer and persist the current selection
  // immediately, even when the selection was cleared.
  const handleManualSave = async () => {
    if (isSaving) return;
    cancelPendingAutosave();
    const ok = await persistDraft(selectedIds);
    if (ok) {
      showToast({ type: 'success', title: 'پیش‌نویس ذخیره شد', duration: 2000 });
    }
  };

  // Flush any pending autosave before moving to Review. Never navigate if the
  // save failed: Review reads the cached draft and must not show a stale or
  // empty selection that the voter could finalize by mistake.
  const handleReview = async () => {
    if (selectedIds.length === 0 || isNavigating) return;
    cancelPendingAutosave();
    setIsNavigating(true);
    const ok = await persistDraft(selectedIds);
    if (ok) {
      navigate(`/${electionSlug}/review`);
    } else {
      setIsNavigating(false);
    }
  };

  // Election state
  if (electionLoading || candidatesLoading || (draftLoading && !draft)) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--color-primary)]" />
      </div>
    );
  }

  if (!election) {
    return <div className="flex-1 flex items-center justify-center p-4 text-center">انتخاب یافت نشد</div>;
  }

  // A failed draft load must not silently become an empty selection.
  if (draftError && !draft) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 text-center">
        <div className="max-w-sm">
          <AlertCircle className="h-12 w-12 text-[var(--color-danger)] mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-[var(--color-text)] mb-2">خطا در بارگذاری پیش‌نویس</h2>
          <p className="text-[var(--color-text-muted)] mb-6">
            انتخاب‌های قبلی شما دریافت نشد. برای جلوگیری از ثبت اشتباه، لطفاً دوباره تلاش کنید.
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

  // Randomize candidate order per voter (stable)
  const randomizedCandidates = [...(candidates || [])].sort((a, b) => {
    // Use hash of election + candidate for stable randomization
    const hashA = hashString(`${electionSlug}-${a.id}`);
    const hashB = hashString(`${electionSlug}-${b.id}`);
    return hashA - hashB;
  });

  return (
    <div className="flex-1 flex flex-col p-4">
      {/* Header with Counter */}
      <div className="w-full max-w-2xl mx-auto mb-4">
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-xl font-bold text-[var(--color-text)]">انتخاب کاندیدا</h1>
        </div>
        <SelectionCounter selected={selectedIds.length} max={maxSelections} />
        {isMaxed && (
          <p className="mt-2 text-sm text-[var(--color-warning)] text-center">
            حداکثر تعداد کاندیدا انتخاب شده. برای انتخاب کاندیدای دیگر، یکی را بردارید.
          </p>
        )}
        <p className="mt-2 h-5 text-xs text-center" role="status" aria-live="polite">
          {isSaving ? (
            <span className="text-[var(--color-text-muted)]">در حال ذخیره پیش‌نویس…</span>
          ) : saveFailed ? (
            <span className="text-[var(--color-danger)]">ذخیره پیش‌نویس ناموفق بود؛ دوباره تلاش کنید.</span>
          ) : (
            <span className="text-[var(--color-text-muted)]">پیش‌نویس به‌طور خودکار ذخیره می‌شود.</span>
          )}
        </p>
      </div>

      {/* Candidates List */}
      <div className="flex-1 overflow-y-auto w-full max-w-2xl mx-auto pb-20">
        {randomizedCandidates.length === 0 ? (
          <div className="text-center py-12 text-[var(--color-text-muted)]">
            کاندیدایی برای نمایش وجود ندارد
          </div>
        ) : (
          <div className="space-y-3" role="list" aria-label="لیست کاندیداها">
            {randomizedCandidates.map((candidate) => (
              <CandidateCard
                key={candidate.id}
                candidate={candidate}
                isSelected={selectedIds.includes(candidate.id)}
                isDisabled={isMaxed && !selectedIds.includes(candidate.id)}
                onToggle={handleToggle}
                maxSelections={maxSelections}
                selectedCount={selectedIds.length}
              />
            ))}
          </div>
        )}

        {/* Empty state for bottom spacing */}
        <div className="h-20" />
      </div>

      {/* Bottom Actions */}
      <div className="fixed bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-[var(--color-bg)] to-transparent border-t border-[var(--color-border)]">
        <div className="w-full max-w-2xl mx-auto flex gap-3">
          <Button
            variant="secondary"
            fullWidth
            onClick={() => void handleManualSave()}
            disabled={isSaving || isNavigating}
            iconLeft={
              isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />
            }
          >
            {isSaving ? 'ذخیره...' : 'ذخیره پیش‌نویس'}
          </Button>
          <Button
            fullWidth
            onClick={() => void handleReview()}
            disabled={selectedIds.length === 0 || isNavigating}
            loading={isNavigating}
            iconRight={!isNavigating ? <ArrowRight className="h-4 w-4" /> : undefined}
            className="py-3"
          >
            بررسی و ارسال نهایی
          </Button>
        </div>
      </div>
    </div>
  );
}

// Simple string hash for stable randomization
function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}
