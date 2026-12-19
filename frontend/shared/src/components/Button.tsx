// HiShot Tally — Button Component

import { forwardRef, ButtonHTMLAttributes } from 'react';
import { clsx } from 'clsx';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  fullWidth?: boolean;
  iconLeft?: React.ReactNode;
  iconRight?: React.ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      loading = false,
      fullWidth = false,
      iconLeft,
      iconRight,
      disabled,
      className,
      ...props
    },
    ref,
  ) => {
    const baseStyles = `
      inline-flex items-center justify-center gap-2
      font-medium rounded-lg
      transition-colors duration-fast
      focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2
      disabled:opacity-50 disabled:cursor-not-allowed
      select-none
    `;

    const variantStyles = {
      primary: `
        bg-[var(--color-primary)] text-[var(--color-primary-foreground)]
        hover:bg-[var(--color-primary-hover)]
        active:bg-[var(--color-primary-hover)]
        focus-visible:ring-[var(--color-primary-focus)]
      `,
      secondary: `
        bg-[var(--color-surface)] text-[var(--color-text)] border border-[var(--color-border)]
        hover:bg-[var(--color-bg-elevated)]
        active:bg-[var(--color-bg-elevated)]
        focus-visible:ring-[var(--color-primary-focus)]
      `,
      ghost: `
        text-[var(--color-text)] bg-transparent
        hover:bg-[var(--color-surface)]
        active:bg-[var(--color-surface)]
        focus-visible:ring-[var(--color-primary-focus)]
      `,
      danger: `
        bg-[var(--color-danger)] text-[var(--color-danger-foreground)]
        hover:bg-[var(--color-danger-hover)]
        active:bg-[var(--color-danger-hover)]
        focus-visible:ring-[var(--color-danger-focus)]
      `,
      success: `
        bg-[var(--color-success)] text-[var(--color-success-foreground)]
        hover:bg-[var(--color-success-hover)]
        active:bg-[var(--color-success-hover)]
        focus-visible:ring-[var(--color-success-focus)]
      `,
    };

    const sizeStyles = {
      sm: 'px-3 py-1.5 text-sm gap-1.5',
      md: 'px-4 py-2 text-base gap-2',
      lg: 'px-6 py-3 text-lg gap-2.5',
    };

    const widthStyles = fullWidth ? 'w-full' : '';

    return (
      <button
        ref={ref}
        className={clsx(baseStyles, variantStyles[variant], sizeStyles[size], widthStyles, className)}
        disabled={disabled || loading}
        {...props}
      >
        {loading ? (
          <>
            <svg
              className="animate-spin h-4 w-4"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            <span>در حال پردازش...</span>
          </>
        ) : (
          <>
            {iconLeft && <span className="flex-shrink-0" aria-hidden="true">{iconLeft}</span>}
            {children}
            {iconRight && <span className="flex-shrink-0" aria-hidden="true">{iconRight}</span>}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';