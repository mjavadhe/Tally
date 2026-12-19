// HiShot Tally — Voter Dashboard Screen

import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '@shared/components';
import { useVoterDashboard, useElection } from '@shared/hooks/useApi';
import { cn, toPersianDigits, formatJalali } from '@shared/utils';
import { ArrowRight, CheckCircle, Clock, Edit, FileText } from 'lucide-react';

export function DashboardScreen() {
  const navigate = useNavigate();
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const { data: voterData, isLoading } = useVoterDashboard(electionSlug!);
  const { data: election, isLoading: electionLoading } = useElection(electionSlug!);

  // Loading state
  if (isLoading || electionLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="animate-spin h-8 w-8 border-2 border-[var(--color-primary)] border-t-transparent rounded-full" />
      </div>
    );
  }

  // Election not found
  if (!election) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 text-center">
        <h2 className="text-xl font-semibold">انتخاب یافت نشد</h2>
      </div>
    );
  }

  const isVoted = voterData?.already_voted || false;
  const hasDraft = voterData?.has_draft || false;
  const isVotable = election.state === 'open';

  const handleEnterVoting = () => {
    navigate(`/${electionSlug}/candidates`);
  };

  const handleContinueDraft = () => {
    navigate(`/${electionSlug}/candidates`);
  };

  const handleViewReceipt = () => {
    navigate(`/${electionSlug}/success`);
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-xl">
        {/* Welcome Card */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6 mb-6">
          <div className="text-center mb-6">
            <div className="w-20 h-20 rounded-2xl bg-[var(--color-primary)]/10 flex items-center justify-center mx-auto mb-4">
              <svg className="w-10 h-10 text-[var(--color-primary)]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </div>
            <h1 className="text-2xl font-bold text-[var(--color-text)]">
              خوش آمدید، {voterData?.voter_name || 'دکتر'}
            </h1>
            <p className="mt-1 text-[var(--color-text-muted)]">
              {election.welcome_message || 'به نشست سالانه مجمع پزشکان خوش آمدید'}
            </p>
          </div>

          {/* Election Status */}
          <div className="bg-[var(--color-bg)] rounded-xl p-4 mb-6">
            <div className="flex items-center justify-between mb-3">
              <span className="font-medium text-[var(--color-text)]">وضعیت رای‌دهی</span>
              <span className={cn(
                'px-3 py-1 rounded-full text-sm font-medium',
                isVotable ? 'bg-[var(--color-success)]/10 text-[var(--color-success)]' : 'bg-[var(--color-warning)]/10 text-[var(--color-warning)]'
              )}>
                {isVotable ? 'باز' : 'بسته'}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm text-[var(--color-text-muted)]">
              <span>شرکت‌کنندگان: <span className="font-mono persian-digits">{toPersianDigits(election.total_voted || 0)}</span> از <span className="font-mono persian-digits">{toPersianDigits(election.total_voters || 0)}</span></span>
              <span>آخرین بروزرسانی: {formatJalali(new Date())}</span>
            </div>
          </div>

          {/* Action Based on State */}
          <div className="space-y-3">
            {isVoted ? (
              // Already voted
              <div className="bg-[var(--color-success)]/10 border border-[var(--color-success)]/20 rounded-xl p-5">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-12 h-12 rounded-xl bg-[var(--color-success)]/20 flex items-center justify-center">
                    <CheckCircle className="h-6 w-6 text-[var(--color-success)]" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-[var(--color-text)]">رای شما ثبت شده است</h3>
                    <p className="text-sm text-[var(--color-text-muted)]">
                      تاریخ: {voterData?.submitted_date ? formatJalali(voterData.submitted_date) : '—'}
                    </p>
                  </div>
                </div>
                <Button variant="secondary" onClick={handleViewReceipt} iconLeft={<FileText className="h-4 w-4" />}>
                  مشاهده کد پیگیری
                </Button>
              </div>
            ) : hasDraft ? (
              // Has draft
              <div className="bg-[var(--color-primary)]/10 border border-[var(--color-primary)]/20 rounded-xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-[var(--color-primary)]/20 flex items-center justify-center">
                      <Edit className="h-6 w-6 text-[var(--color-primary)]" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-[var(--color-text)]">پیش‌نویس ذخیره شده</h3>
                      <p className="text-sm text-[var(--color-text-muted)]">
                        {voterData?.draft_candidate_count} کاندیدا انتخاب شده
                      </p>
                    </div>
                  </div>
                </div>
                <div className="flex gap-3">
                  <Button onClick={handleContinueDraft} className="flex-1" iconLeft={<ArrowRight className="h-4 w-4" />}>
                    ادامه انتخاب
                  </Button>
                  <Button variant="secondary" onClick={handleEnterVoting} iconLeft={<ArrowRight className="h-4 w-4" />}>
                    از نو شروع
                  </Button>
                </div>
              </div>
            ) : (
              // Not started
              <Button
                onClick={handleEnterVoting}
                fullWidth
                size="lg"
                className="py-4 text-lg"
                iconRight={<ArrowRight className="h-5 w-5" />}
              >
                ورود به صفحه رای‌دهی
              </Button>
            )}

            {/* Election not open */}
            {!isVotable && !isVoted && (
              <div className="bg-[var(--color-warning)]/10 border border-[var(--color-warning)]/20 rounded-xl p-4 text-center">
                <Clock className="h-5 w-5 text-[var(--color-warning)] mx-auto mb-2" />
                <p className="text-[var(--color-text-muted)]">
                  رای‌دهی در حال حاضر فعال نیست. لطفاً به زمان اعلام شده مراجعه کنید.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Info Card */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-4 text-center">
          <p className="text-sm text-[var(--color-text-muted)]">
            حداکثر {election.max_selections || 5} کاندیدا را می‌توانید انتخاب کنید.
            انتخاب کمتر از حداکثر مجاز است.
          </p>
        </div>
      </div>
    </div>
  );
}