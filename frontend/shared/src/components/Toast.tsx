// HiShot Tally — Toast Component & Provider

import { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { clsx } from 'clsx';
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  toasts: Toast[];
  showToast: (toast: Omit<Toast, 'id'>) => string;
  hideToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = Math.random().toString(36).slice(2, 9);
    const newToast = { ...toast, id };
    setToasts((prev) => [...prev, newToast]);

    // Auto-dismiss
    if (toast.duration !== 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, toast.duration ?? 5000);
    }

    return id;
  }, []);

  const hideToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, showToast, hideToast }}>
      {children}
      <ToastContainer toasts={toasts} onClose={hideToast} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
}

function ToastContainer({ toasts, onClose }: { toasts: Toast[]; onClose: (id: string) => void }) {
  if (toasts.length === 0) return null;

  const icons: Record<ToastType, React.ReactNode> = {
    success: <CheckCircle className="h-5 w-5 text-[var(--color-success)]" />,
    error: <AlertCircle className="h-5 w-5 text-[var(--color-danger)]" />,
    warning: <AlertTriangle className="h-5 w-5 text-[var(--color-warning)]" />,
    info: <Info className="h-5 w-5 text-[var(--color-info)]" />,
  };

  const bgColors: Record<ToastType, string> = {
    success: 'bg-[var(--color-success)]/10 border-[var(--color-success)]',
    error: 'bg-[var(--color-danger)]/10 border-[var(--color-danger)]',
    warning: 'bg-[var(--color-warning)]/10 border-[var(--color-warning)]',
    info: 'bg-[var(--color-info)]/10 border-[var(--color-info)]',
  };

  return (
    <div
      className="fixed bottom-4 left-4 z-[var(--z-toast)] flex flex-col gap-2 pointer-events-none"
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={clsx(
            'pointer-events-auto w-full max-w-md p-4 rounded-xl border shadow-xl',
            'animate-slide-up',
            bgColors[toast.type],
            'bg-[var(--color-bg-elevated)]'
          )}
          role="alert"
        >
          <div className="flex gap-3">
            <div className="flex-shrink-0 mt-0.5">{icons[toast.type]}</div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-[var(--color-text)]">{toast.title}</p>
              {toast.message && (
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">{toast.message}</p>
              )}
            </div>
            <button
              onClick={() => onClose(toast.id)}
              className="flex-shrink-0 p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text)] rounded-lg hover:bg-[var(--color-surface)] transition-colors"
              aria-label="بستن"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          {toast.action && (
            <div className="mt-3 pt-3 border-t border-[var(--color-border)]">
              <button
                onClick={() => {
                  toast.action?.onClick();
                  onClose(toast.id);
                }}
                className="text-sm font-medium text-[var(--color-primary)] hover:underline"
              >
                {toast.action.label}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// Helper functions for common toast types (pattern reference - use useToast hook instead)
export function showSuccess(_title: string, _message?: string, _options?: Partial<Toast>) {
  // This would need to be used within a component that has access to useToast
  // Provided as a pattern reference
}

export function showError(_title: string, _message?: string, _options?: Partial<Toast>) {}
export function showWarning(_title: string, _message?: string, _options?: Partial<Toast>) {}
export function showInfo(_title: string, _message?: string, _options?: Partial<Toast>) {}