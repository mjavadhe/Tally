// HiShot Tally — Display Entry Screen

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '@shared/components';
import { Button, Input } from '@shared/components';
import { Shield, Lock, ArrowRight, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { getApiErrorMessage, getApiErrorStatus, resolveDisplayToken } from '../api';

export function EntryScreen() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [displayToken, setDisplayToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const token = displayToken.trim();
    if (!token) {
      setErrorMessage('لطفاً توکن نمایش را وارد کنید.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const resolved = await resolveDisplayToken(token);
      showToast({ type: 'success', title: 'توکن معتبر است' });
      // Always go through the results route: it renders the waiting view for
      // pre-open/paused states and shows results once they are available.
      navigate(`/display/results/${resolved.election_slug}/${encodeURIComponent(token)}`);
    } catch (error) {
      const status = getApiErrorStatus(error);
      if (status === 404) {
        setErrorMessage('توکن نمایش نامعتبر یا منقضی شده است. لطفاً توکن جدید را از پنل مدیریت دریافت کنید.');
      } else {
        setErrorMessage(
          getApiErrorMessage(error, 'خطا در بررسی توکن نمایش. لطفاً اتصال به سرور را بررسی کرده و دوباره تلاش کنید.')
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-24 h-24 rounded-2xl bg-[var(--color-primary)]/10 flex items-center justify-center mx-auto mb-6">
            <Shield className="h-12 w-12 text-[var(--color-primary)]" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold text-[var(--color-text)] mb-2">نمایش سالن</h1>
          <p className="text-[var(--color-text-muted)]">توکن نمایش را وارد کنید تا نتایج زنده را مشاهده کنید</p>
        </div>

        {/* Token Input */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6 mb-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="displayToken" className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                توکن نمایش
              </label>
              <div className="relative">
                <Lock className="absolute top-1/2 right-3 -translate-y-1/2 h-5 w-5 text-[var(--color-text-muted)]" aria-hidden="true" />
                <Input
                  id="displayToken"
                  type={showToken ? 'text' : 'password'}
                  value={displayToken}
                  onChange={(e) => {
                    setDisplayToken(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="display-token-xxxxx"
                  className="pr-10 pl-10 text-center text-lg font-mono tracking-widest"
                  disabled={isLoading}
                  autoFocus
                  autoComplete="off"
                  aria-invalid={errorMessage ? 'true' : 'false'}
                  aria-describedby={errorMessage ? 'display-token-error' : undefined}
                />
                <button
                  type="button"
                  className="absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                  onClick={() => setShowToken(!showToken)}
                  aria-label={showToken ? 'مخفی کردن توکن' : 'نمایش توکن'}
                >
                  {showToken ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              <p className="mt-1 text-xs text-[var(--color-text-muted)] text-center">توکن را از پنل مدیریت دریافت کنید</p>
            </div>

            {errorMessage && (
              <div
                id="display-token-error"
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[var(--color-danger)]/30 bg-[var(--color-danger)]/10 p-3 text-sm text-[var(--color-danger)]"
              >
                <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5" aria-hidden="true" />
                <span className="text-right leading-6">{errorMessage}</span>
              </div>
            )}

            <Button type="submit" fullWidth loading={isLoading} iconRight={<ArrowRight className="h-4 w-4" />}>
              ورود به نمایش
            </Button>
          </form>
        </div>

        {/* Info */}
        <div className="mt-6 p-4 bg-[var(--color-bg)] rounded-xl border border-[var(--color-border)]">
          <h4 className="font-medium text-[var(--color-text)] mb-3 flex items-center gap-2">
            <Shield className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
            راهنمای استفاده
          </h4>
          <ul className="text-sm text-[var(--color-text-muted)] space-y-2">
            <li className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center text-[var(--color-primary)] text-xs">۱</span>
              در پنل مدیریت، به انتخاب مورد نظر بروید
            </li>
            <li className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center text-[var(--color-primary)] text-xs">۲</span>
              روی دکمه «نمایش سالن» کلیک کنید
            </li>
            <li className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center text-[var(--color-primary)] text-xs">۳</span>
              توکن نمایش را کپی و در اینجا وارد کنید
            </li>
            <li className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center text-[var(--color-primary)] text-xs">۴</span>
              صفحه را در حالت تمام‌صفحه (F11) نمایش دهید
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
