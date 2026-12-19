// HiShot Tally — Admin Layout (auth guard + shell)

import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@shared/utils';
import {
  LayoutDashboard,
  Users,
  Vote,
  FileSpreadsheet,
  Settings,
  LogOut,
  Menu,
  X,
  ChevronDown,
  Shield,
  Building2,
} from 'lucide-react';
import { useToast } from '@shared/components';
import { useAdminLogout, useMe, normalizeApiError } from '../api';
import { rememberAdminReturnTo, clearAdminReturnTo } from '../returnTo';
import { adminRoleLabel, ErrorState, FullPageLoader } from './ui';

const navigation = [
  { name: 'داشبورد', href: '/admin', icon: LayoutDashboard },
  { name: 'انتخابات', href: '/admin/elections', icon: Vote },
  { name: 'رأی‌دهندگان', href: '/admin/voters', icon: Users },
  { name: 'کاندیداها', href: '/admin/candidates', icon: Vote },
  { name: 'صادرات', href: '/admin/exports', icon: FileSpreadsheet },
  { name: 'تنظیمات', href: '/admin/settings', icon: Settings },
];

export function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Auth guard: resolve the current admin. A 401 is redirected to /admin/login
  // by the shared axios interceptor; non-auth errors are shown with a retry.
  const meQuery = useMe();
  const logoutMutation = useAdminLogout();

  // Remember where an unauthenticated deep link was headed. The shared axios
  // interceptor redirects to /admin/login with a full page load on 401, which
  // discards location.state; LoginScreen reads this memory instead.
  useLayoutEffect(() => {
    rememberAdminReturnTo(`${location.pathname}${location.search}`);
  }, [location.pathname, location.search]);

  useEffect(() => {
    setSidebarOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    setUserMenuOpen(false);
    setLoggingOut(true);
    try {
      await logoutMutation.mutateAsync();
      showToast({ type: 'success', title: 'با موفقیت خارج شدید' });
    } catch (error) {
      const { message } = normalizeApiError(error, 'خروج از حساب انجام نشد');
      showToast({ type: 'error', title: 'خروج', message });
    } finally {
      clearAdminReturnTo();
      queryClient.clear();
      setLoggingOut(false);
      navigate('/admin/login', { replace: true });
    }
  };

  if (meQuery.isLoading) {
    return <FullPageLoader label="در حال بررسی احراز هویت..." />;
  }

  if (meQuery.isError) {
    const { code, message, status } = normalizeApiError(meQuery.error, 'بررسی نشست مدیریت ناموفق بود');
    if (status === 401 || code === 'NOT_AUTHENTICATED' || code === 'INVALID_SESSION') {
      return <Navigate to="/admin/login" replace state={{ from: location }} />;
    }
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[var(--color-bg)] p-4">
        <ErrorState title="ارتباط با سرور برقرار نشد" message={message} onRetry={() => meQuery.refetch()} />
        <Link to="/admin/login" className="text-sm text-[var(--color-primary)] hover:underline">
          رفتن به صفحه ورود
        </Link>
      </div>
    );
  }

  const admin = meQuery.data;
  if (!admin) {
    return <Navigate to="/admin/login" replace state={{ from: location }} />;
  }

  const roleLabel = adminRoleLabel(admin.role, admin.is_superadmin);

  return (
    <div className="min-h-screen bg-[var(--color-bg)] flex">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[var(--color-surface)] border-l border-[var(--color-border)] transform transition-transform duration-300 ease-out lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
        aria-label="منوی اصلی"
      >
        <div className="flex flex-col h-full">
          {/* Logo */}
          <div className="flex items-center justify-between h-16 px-4 border-b border-[var(--color-border)]">
            <Link to="/admin" className="flex items-center gap-2">
              <Shield className="h-8 w-8 text-[var(--color-primary)]" aria-hidden="true" />
              <span className="font-bold text-xl text-[var(--color-text)]">HiShot Tally</span>
            </Link>
            <button
              className="lg:hidden p-2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] rounded-lg"
              onClick={() => setSidebarOpen(false)}
              aria-label="بستن منو"
            >
              <X className="h-6 w-6" />
            </button>
          </div>

          {/* Navigation */}
          <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="منوی ناوبری">
            {navigation.map((item) => (
              <NavLink
                key={item.href}
                to={item.href}
                end={item.href === '/admin'}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-[var(--color-primary)]/10 text-[var(--color-primary)]'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]'
                  )
                }
              >
                <item.icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
                {item.name}
              </NavLink>
            ))}
          </nav>

          {/* Footer */}
          <div className="p-4 border-t border-[var(--color-border)]">
            <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)] mb-2">
              <Building2 className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
              <span className="truncate" title={admin.organization_name}>
                {admin.organization_name}
              </span>
            </div>
            <div className="text-xs text-[var(--color-text-muted)] text-center">نسخه ۱.۰.۰</div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 lg:ml-0">
        {/* Top bar */}
        <header className="sticky top-0 z-30 h-16 bg-[var(--color-surface)]/80 backdrop-blur-sm border-b border-[var(--color-border)] flex items-center justify-between px-4 lg:px-6">
          <button
            className="lg:hidden p-2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] rounded-lg"
            onClick={() => setSidebarOpen(true)}
            aria-label="باز کردن منو"
          >
            <Menu className="h-6 w-6" />
          </button>

          <div className="flex-1 flex items-center justify-end gap-4">
            {/* User menu */}
            <div className="relative">
              <button
                className="flex items-center gap-2 p-2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] rounded-lg transition-colors"
                onClick={() => setUserMenuOpen((open) => !open)}
                aria-expanded={userMenuOpen}
                aria-haspopup="true"
                aria-label="منوی کاربر"
              >
                <div className="w-8 h-8 rounded-full bg-[var(--color-primary)]/10 flex items-center justify-center">
                  <Shield className="h-5 w-5 text-[var(--color-primary)]" aria-hidden="true" />
                </div>
                <span className="hidden sm:block font-medium text-[var(--color-text)] max-w-[180px] truncate" dir="ltr">
                  {admin.email}
                </span>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              </button>

              {userMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setUserMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute top-full right-0 mt-2 w-64 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl shadow-lg py-2 z-50 animate-fade-in">
                    <div className="px-4 py-2 border-b border-[var(--color-border)]">
                      <p className="font-medium text-[var(--color-text)] truncate" dir="ltr">
                        {admin.email}
                      </p>
                      <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{roleLabel}</p>
                      <p className="text-xs text-[var(--color-text-muted)] mt-0.5 truncate">{admin.organization_name}</p>
                    </div>
                    <Link
                      to="/admin/settings"
                      className="flex items-center gap-2 px-4 py-2 text-sm text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)]"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Settings className="h-4 w-4" aria-hidden="true" />
                      تنظیمات
                    </Link>
                    <button
                      type="button"
                      className="flex items-center gap-2 w-full px-4 py-2 text-sm text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10 disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={handleLogout}
                      disabled={loggingOut}
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      {loggingOut ? 'در حال خروج...' : 'خروج'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page content */}
        <main className="flex-1 p-4 lg:p-6 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
