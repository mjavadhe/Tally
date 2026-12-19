// HiShot Tally — OTP Input Component

import { useRef, useEffect, useCallback, useState } from 'react';
import { clsx } from 'clsx';

export interface OTPInputProps {
  length?: number;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  disabled?: boolean;
  error?: string;
  autoFocus?: boolean;
  'aria-label'?: string;
}

export function OTPInput({
  length = 6,
  value,
  onChange,
  onComplete,
  disabled = false,
  error,
  autoFocus = false,
  'aria-label': ariaLabel = 'کد یک‌بار مصرف',
}: OTPInputProps) {
  const inputsRef = useRef<HTMLInputElement[]>([]);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  // Handle paste
  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLInputElement>, index: number) => {
      e.preventDefault();
      const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length - index);
      if (pasted.length > 0) {
        const newValue = value.slice(0, index) + pasted;
        onChange(newValue);

        // Focus next empty input
        const nextEmpty = newValue.length;
        if (nextEmpty < length) {
          inputsRef.current[nextEmpty]?.focus();
        } else if (nextEmpty === length) {
          onComplete?.(newValue);
        }
      }
    },
    [value, length, onChange, onComplete]
  );

  // Handle key down
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
      if (e.key === 'Backspace' && !value[index] && index > 0) {
        e.preventDefault();
        inputsRef.current[index - 1]?.focus();
      } else if (e.key === 'ArrowLeft' && index < length - 1) {
        e.preventDefault();
        inputsRef.current[index + 1]?.focus();
      } else if (e.key === 'ArrowRight' && index > 0) {
        e.preventDefault();
        inputsRef.current[index - 1]?.focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        inputsRef.current[length - 1]?.focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        inputsRef.current[0]?.focus();
      }
    },
    [value, length]
  );

  // Handle change
  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>, index: number) => {
      const input = e.target.value.replace(/\D/g, '').slice(0, 1);
      const newValue = value.slice(0, index) + input + value.slice(index + 1);
      onChange(newValue);

      // Auto-advance
      if (input && index < length - 1) {
        inputsRef.current[index + 1]?.focus();
      } else if (!input && index > 0) {
        inputsRef.current[index - 1]?.focus();
      }

      // Check complete
      if (newValue.length === length && !newValue.includes('')) {
        onComplete?.(newValue);
      }
    },
    [value, length, onChange, onComplete]
  );

  // Auto-focus first input
  useEffect(() => {
    if (autoFocus && inputsRef.current[0]) {
      inputsRef.current[0].focus();
      setFocusedIndex(0);
    }
  }, [autoFocus]);

  // Focus management
  const handleFocus = (index: number) => setFocusedIndex(index);
  const handleBlur = () => setFocusedIndex(-1);

  // Render input boxes
  const boxes = Array.from({ length }, (_, i) => (
    <input
      key={i}
      ref={(el) => (inputsRef.current[i] = el!)}
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={1}
      value={value[i] || ''}
      disabled={disabled}
      onChange={(e) => handleChange(e, i)}
      onKeyDown={(e) => handleKeyDown(e, i)}
      onPaste={(e) => handlePaste(e, i)}
      onFocus={() => handleFocus(i)}
      onBlur={handleBlur}
      className={clsx(
        'w-10 h-12 text-center text-2xl font-medium rounded-lg border-2',
        'bg-[var(--color-bg-elevated)] text-[var(--color-text)]',
        'transition-all duration-fast',
        'focus:outline-none focus:ring-2 focus:ring-[var(--color-primary-focus)] focus:border-transparent',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        error
          ? 'border-[var(--color-danger)] focus:ring-[var(--color-danger-focus)]'
          : focusedIndex === i
          ? 'border-[var(--color-primary)]'
          : value[i]
          ? 'border-[var(--color-success)]'
          : 'border-[var(--color-border)] hover:border-[var(--color-text-muted)]',
        'persian-digits'
      )}
      aria-label={`${ariaLabel} رقم ${i + 1}`}
      aria-invalid={error ? 'true' : 'false'}
      style={{ direction: 'ltr' }} // Keep digits LTR visually
    />
  ));

  return (
    <div className="w-full">
      <div
        className="flex flex-row-reverse justify-center gap-2"
        role="group"
        aria-label={ariaLabel}
        aria-describedby={error ? 'otp-error' : undefined}
      >
        {boxes}
      </div>
      {error && (
        <p id="otp-error" className="mt-2 text-center text-sm text-[var(--color-danger)] flex justify-center items-center gap-1" role="alert">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          {error}
        </p>
      )}
    </div>
  );
}