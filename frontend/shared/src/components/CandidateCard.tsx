// HiShot Tally — Candidate Card Component

import { clsx } from 'clsx';
import { Check } from 'lucide-react';
import type { Candidate } from '../hooks/useApi';

export interface CandidateCardProps {
  candidate: Candidate;
  isSelected: boolean;
  isDisabled: boolean;
  onToggle: (candidateId: string) => void;
  maxSelections?: number;
  selectedCount?: number;
  showOrder?: boolean;
}

export function CandidateCard({
  candidate,
  isSelected,
  isDisabled,
  onToggle,
  showOrder = false,
}: CandidateCardProps) {
  const handleClick = () => {
    if (!isDisabled || isSelected) {
      onToggle(candidate.id);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleClick();
    }
  };

  // Generate consistent color from candidate ID for avatar
  const getAvatarColor = (id: string) => {
    const colors = [
      'bg-emerald-500', 'bg-blue-500', 'bg-purple-500', 'bg-amber-500',
      'bg-rose-500', 'bg-teal-500', 'bg-indigo-500', 'bg-orange-500',
      'bg-cyan-500', 'bg-pink-500', 'bg-lime-500', 'bg-violet-500',
    ];
    let hash = 0;
    for (let i = 0; i < id.length; i++) {
      hash = id.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };

  const avatarColor = getAvatarColor(candidate.id);
  const initials = candidate.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2);

  return (
    <button
      type="button"
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      disabled={isDisabled && !isSelected}
      className={clsx(
        'relative w-full p-4 rounded-xl border-2 transition-all duration-normal',
        'flex items-center gap-4',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-focus)] focus-visible:ring-offset-2',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        isSelected
          ? 'bg-[var(--color-primary)]/10 border-[var(--color-primary)]'
          : 'bg-[var(--color-surface)] border-[var(--color-border)] hover:border-[var(--color-primary)]/50 hover:bg-[var(--color-bg-elevated)]',
        isDisabled && !isSelected && 'cursor-not-allowed',
      )}
      aria-pressed={isSelected}
      aria-disabled={isDisabled && !isSelected}
    >
      {/* Selection Indicator */}
      <div className="flex-shrink-0">
        <div
          className={clsx(
            'w-6 h-6 rounded-lg border-2 flex items-center justify-center transition-all duration-fast',
            'persian-digits',
            isSelected
              ? 'bg-[var(--color-primary)] border-[var(--color-primary)] text-[var(--color-primary-foreground)]'
              : 'border-[var(--color-border)] text-transparent',
            isDisabled && !isSelected && 'opacity-50',
          )}
          aria-hidden="true"
        >
          {isSelected && <Check className="w-4 h-4" />}
        </div>
      </div>

      {/* Avatar */}
      <div className="flex-shrink-0">
        {candidate.photo_path ? (
          <img
            src={candidate.photo_path}
            alt=""
            className="w-14 h-14 rounded-xl object-cover"
            loading="lazy"
          />
        ) : (
          <div
            className={clsx('w-14 h-14 rounded-xl flex items-center justify-center text-xl font-bold text-white', avatarColor)}
            aria-hidden="true"
          >
            {initials}
          </div>
        )}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0 text-right">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-base text-[var(--color-text)] truncate">
            {candidate.name}
          </h3>
          {showOrder && (
            <span className="text-xs text-[var(--color-text-muted)] px-2 py-0.5 rounded-full bg-[var(--color-surface)]">
              #{candidate.display_order + 1}
            </span>
          )}
        </div>
        {candidate.description && (
          <p className="mt-1 text-sm text-[var(--color-text-muted)] truncate">
            {candidate.description}
          </p>
        )}
      </div>

      {/* Disabled overlay */}
      {isDisabled && !isSelected && (
        <div className="absolute inset-0 bg-[var(--color-bg)]/50 rounded-xl flex items-center justify-center pointer-events-none">
          <span className="text-sm text-[var(--color-text-muted)] px-3 py-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-border)]">
            حد انتخاب کامل
          </span>
        </div>
      )}
    </button>
  );
}