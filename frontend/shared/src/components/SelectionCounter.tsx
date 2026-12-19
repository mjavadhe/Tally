// HiShot Tally — Selection Counter Component

import { clsx } from 'clsx';

export interface SelectionCounterProps {
  selected: number;
  max: number;
  className?: string;
}

export function SelectionCounter({ selected, max, className }: SelectionCounterProps) {
  const isMaxed = selected >= max;
  const percentage = max > 0 ? (selected / max) * 100 : 0;

  return (
    <div className={clsx('flex items-center gap-3', className)} role="status" aria-live="polite">
      {/* Progress Bar */}
      <div className="flex-1 max-w-xs h-2 bg-[var(--color-surface)] rounded-full overflow-hidden" aria-hidden="true">
        <div
          className={clsx(
            'h-full rounded-full transition-all duration-normal',
            isMaxed ? 'bg-[var(--color-warning)]' : 'bg-[var(--color-primary)]'
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>

      {/* Counter Text */}
      <span
        className={clsx(
          'font-mono text-lg font-semibold tabular-nums',
          'persian-digits',
          isMaxed ? 'text-[var(--color-warning)]' : 'text-[var(--color-primary)]'
        )}
        aria-label={`${selected} از ${max} کاندیدا انتخاب شده`}
      >
        {selected} / {max}
      </span>

      {/* Max Reached Label */}
      {isMaxed && (
        <span className="text-sm text-[var(--color-warning)] font-medium whitespace-nowrap">
          حداکثر انتخاب شده
        </span>
      )}
    </div>
  );
}