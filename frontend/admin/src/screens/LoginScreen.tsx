// HiShot Tally — Admin Login Screen

import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useToast } from '@shared/components';
import { Button, Input } from '@shared/components';
import { toEnglishDigits } from '@shared/utils';
import { Shield, AlertCircle, Eye, EyeOff, ArrowRight, KeyRound } from 'lucide-react';
import { normalizeApiError, useLogin, useMe } from '../api';
import { clearAdminReturnTo, peekAdminReturnTo } from '../returnTo';
import { FullPageLoader } from '../components/ui';

interface LoginLocationState {
  from?: { pathname?: string; search?: string };
}

const DEV_EMAIL = 'admin@test.local';
const DEV_PASSWORD = 'TestPass123!';

export function LoginScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [step, setStep] = useState<'password' | 'totp'>('password');

  const loginMutation = useLogin();
  const meQuery = useMe();
  const isSubmitting = loginMutation.isPending;

  const stateFrom = (location.state as LoginLocationState | null)?.from;
  const stateFromPath =
    stateFrom?.pathname &&
    stateFrom.pathname.startsWith('/admin') &&
    !stateFrom.pathname.startsWith('/admin/login')
      ? `${stateFrom.pathname}${stateFrom.search ?? ''}`
      : null;
  // AdminLayout remembers the attempted deep link in sessionStorage because the
  // shared 401 interceptor reloads the page and drops router state.
  const fromPath = stateFromPath ?? peekAdminReturnTo() ?? '/admin';

  // Already authenticated (e.g. visiting /admin/login with a valid session).
  if (!meQuery.isLoading && meQuery.data) {
    return <Navigate to="/admin" replace />;
  }

  if (meQuery.isLoading) {
    return <FullPageLoader label="در حال بررسی نشست..." />;
  }

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      showToast({ type: 'error', title: 'خطا', message: 'ایمیل و رمز عبور را وارد کنید' });
      return;
    }
    try {
      const result = await loginMutation.mutateAsync({ email: trimmedEmail, password });
      if (result.requires_totp) {
        setStep('totp');
        setTotp('');
        showToast({ type: 'info', title: 'کد تایید دو مرحله‌ای', message: result.message || 'کد تایید دو مرحله‌ای را وارد کنید' });
        return;
      }
      clearAdminReturnTo();
      showToast({ type: 'success', title: result.message || 'ورود موفق' });
      navigate(fromPath, { replace: true });
    } catch (error) {
      const { code, message } = normalizeApiError(error, 'ورود ناموفق بود');
      if (code === 'TOTP_REQUIRED') {
        setStep('totp');
        setTotp('');
        showToast({ type: 'info', title: 'کد تایید دو مرحله‌ای', message });
        return;
      }
      showToast({ type: 'error', title: 'ورود ناموفق بود', message });
    }
  };

  const handleTotpSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const code = toEnglishDigits(totp.trim()).replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) {
      showToast({ type: 'error', title: 'کد تایید نامعتبر است', message: 'کد ۶ رقمی تایید دو مرحله‌ای را وارد کنید' });
      return;
    }
    try {
      const result = await loginMutation.mutateAsync({ email: email.trim(), password, totp_code: code });
      if (result.requires_totp) {
        showToast({ type: 'error', title: 'کد تایید پذیرفته نشد', message: result.message || 'کد تایید را دوباره بررسی کنید' });
        return;
      }
      clearAdminReturnTo();
      showToast({ type: 'success', title: result.message || 'ورود موفق' });
      navigate(fromPath, { replace: true });
    } catch (error) {
      const { message } = normalizeApiError(error, 'ورود ناموفق بود');
      showToast({ type: 'error', title: 'ورود ناموفق بود', message });
    }
  };

  const backToPassword = () => {
    setStep('password');
    setTotp('');
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--color-bg)]">
      <div className="w-full max-w-md">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-2 mb-4">
            <Shield className="h-12 w-12 text-[var(--color-primary)]" aria-hidden="true" />
            <span className="font-bold text-2xl text-[var(--color-text)]">HiShot Tally</span>
          </div>
          <h1 className="text-xl font-semibold text-[var(--color-text)]">ورود به پنل مدیریت</h1>
          <p className="mt-2 text-[var(--color-text-muted)]">
            {step === 'password'
              ? 'لطفاً اطلاعات کاربری خود را وارد کنید'
              : 'کد تایید دو مرحله‌ای را وارد کنید'}
          </p>
        </div>

        {/* Login Form */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6">
          {step === 'password' ? (
            <form onSubmit={handlePasswordSubmit} className="space-y-5" noValidate>
              <Input
                id="email"
                label="ایمیل"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@organization.ir"
                autoComplete="username"
                required
                disabled={isSubmitting}
                dir="ltr"
                className="text-left"
              />

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                  رمز عبور
                </label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    required
                    disabled={isSubmitting}
                    style={{ paddingLeft: '2.5rem' }}
                  />
                  <button
                    type="button"
                    className="absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>

              <Button type="submit" fullWidth loading={isSubmitting}>
                {isSubmitting ? 'در حال ورود...' : 'ورود'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleTotpSubmit} className="space-y-5" noValidate>
              <div className="flex items-center gap-3 p-3 rounded-xl bg-[var(--color-info)]/10 border border-[var(--color-info)]/20">
                <KeyRound className="h-5 w-5 text-[var(--color-info)] flex-shrink-0" aria-hidden="true" />
                <p className="text-sm text-[var(--color-text-muted)]">
                  این حساب به احراز هویت دو مرحله‌ای مجهز است. کد ۶ رقمی برنامه احراز هویت را وارد کنید.
                </p>
              </div>

              <Input
                id="totp"
                label="کد تایید دو مرحله‌ای (TOTP)"
                type="text"
                inputMode="numeric"
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                placeholder="۱۲۳۴۵۶"
                autoComplete="one-time-code"
                required
                disabled={isSubmitting}
                maxLength={6}
                autoFocus
                dir="ltr"
                className="text-center text-2xl tracking-widest font-mono"
              />

              <Button type="submit" fullWidth loading={isSubmitting} iconLeft={<KeyRound className="h-4 w-4" />}>
                {isSubmitting ? 'در حال تایید...' : 'تایید و ورود'}
              </Button>

              <button
                type="button"
                onClick={backToPassword}
                disabled={isSubmitting}
                className="flex items-center justify-center gap-1.5 w-full text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] disabled:opacity-50"
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                بازگشت به مرحله ایمیل و رمز عبور
              </button>
            </form>
          )}

          {/* Seeded local credentials are only shown in development builds. */}
          {import.meta.env.DEV && step === 'password' && (
            <div className="mt-6 p-4 bg-[var(--color-bg)] rounded-xl border border-[var(--color-border)]">
              <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-2">
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
                <span className="font-medium">اطلاعات ورود نمونه (فقط محیط توسعه):</span>
              </div>
              <div className="text-sm font-mono text-[var(--color-text)] space-y-1" dir="ltr">
                <div>
                  <span className="text-[var(--color-text-muted)]">Email: </span>
                  <span className="text-[var(--color-primary)]">{DEV_EMAIL}</span>
                </div>
                <div>
                  <span className="text-[var(--color-text-muted)]">Password: </span>
                  <span className="text-[var(--color-primary)]">{DEV_PASSWORD}</span>
                </div>
              </div>
              <button
                type="button"
                className="mt-3 text-xs font-medium text-[var(--color-primary)] hover:underline"
                onClick={() => {
                  setEmail(DEV_EMAIL);
                  setPassword(DEV_PASSWORD);
                }}
              >
                پر کردن خودکار اطلاعات نمونه
              </button>
            </div>
          )}
        </div>

        <p className="mt-6 text-center text-sm text-[var(--color-text-muted)]">
          <a href="/voter/" className="text-[var(--color-primary)] hover:underline">
            بازگشت به سایت رأی‌دهندگان
          </a>
        </p>
      </div>
    </div>
  );
}
