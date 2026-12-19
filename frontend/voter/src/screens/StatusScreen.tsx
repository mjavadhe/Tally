// HiShot Tally — Election Status Screen (for scheduled/paused/closed states)

import { useParams } from 'react-router-dom';
import { useElection } from '@shared/hooks/useApi';
import { cn, formatJalali } from '@shared/utils';
import { Clock, PauseCircle, Lock, AlertCircle, Calendar } from 'lucide-react';

export function StatusScreen() {
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const { data: election, isLoading } = useElection(electionSlug!);

  if (isLoading) {
    return (
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="animate-spin h-8 w-8 border-2 border-[var(--color-primary)] border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!election) {
    return (
      <div className="flex-1 flex items-center justify-center p-4 text-center">
        <p className="text-[var(--color-text-muted)]">انتخاب یافت نشد</p>
      </div>
    );
  }

  const getStatusConfig = () => {
    switch (election.state) {
      case 'scheduled':
        return {
          icon: Calendar,
          iconColor: 'text-[var(--color-info)]',
          bgColor: 'bg-[var(--color-info)]/10 border-[var(--color-info)]/20',
          title: 'انتخاب زمان‌بندی شده',
          description: 'انتخاب هنوز آغاز نشده است. لطفاً در تاریخ و زمان مشخص شده مراجعه کنید.',
          showCountdown: true,
          startDate: election.scheduled_open_at,
        };
      case 'paused':
        return {
          icon: PauseCircle,
          iconColor: 'text-[var(--color-warning)]',
          bgColor: 'bg-[var(--color-warning)]/10 border-[var(--color-warning)]/20',
          title: 'انتخاب متوقف شده',
          description: 'انتخاب به طور موقت متوقف شده است. لطفاً برای اطلاع از ادامه صبر کنید.',
        };
      case 'closed':
        return {
          icon: Lock,
          iconColor: 'text-[var(--color-text-muted)]',
          bgColor: 'bg-[var(--color-text-muted)]/10 border-[var(--color-text-muted)]/20',
          title: 'انتخاب بسته شده',
          description: 'مهلت رأی‌دهی به پایان رسیده است. نتایج به زودی اعلام خواهد شد.',
        };
      case 'finalized':
        return {
          icon: AlertCircle,
          iconColor: 'text-[var(--color-success)]',
          bgColor: 'bg-[var(--color-success)]/10 border-[var(--color-success)]/20',
          title: 'انتخاب نهایی شده',
          description: 'نتایج نهایی اعلام شده است. می‌توانید نتایج را مشاهده کنید.',
        };
      default:
        return {
          icon: AlertCircle,
          iconColor: 'text-[var(--color-text-muted)]',
          bgColor: 'bg-[var(--color-text-muted)]/10 border-[var(--color-text-muted)]/20',
          title: 'انتخاب در دسترس نیست',
          description: 'این انتخاب در حال حاضر برای رأی‌دهی باز نیست.',
        };
    }
  };

  const config = getStatusConfig();
  const Icon = config.icon;

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-md text-center">
        <div className={cn('rounded-2xl p-8 border', config.bgColor)}>
          <Icon className={cn('h-16 w-16 mx-auto mb-6', config.iconColor)} aria-hidden="true" />
          <h1 className="text-2xl font-bold text-[var(--color-text)] mb-3">{config.title}</h1>
          <p className="text-[var(--color-text-muted)] mb-6">{config.description}</p>

          {config.showCountdown && config.startDate && (
            <div className="bg-[var(--color-bg)] rounded-xl p-6">
              <div className="flex items-center justify-center gap-2 text-[var(--color-text-muted)] mb-3">
                <Clock className="h-5 w-5" aria-hidden="true" />
                <span>شروع در</span>
              </div>
              <p className="text-3xl font-bold text-[var(--color-text)] persian-digits">
                {formatJalali(config.startDate)}
              </p>
            </div>
          )}
        </div>

        <div className="mt-6 text-sm text-[var(--color-text-muted)]">
          <p>انتخاب: <span className="font-medium text-[var(--color-text)]">{election.title}</span></p>
        </div>
      </div>
    </div>
  );
}