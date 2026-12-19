// HiShot Tally — Voter Layout Component

import { Outlet, useLocation, Navigate, useParams } from 'react-router-dom';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Sun, Moon, LogOut } from 'lucide-react';
import { Button } from '@shared/components';
import api from '@shared/hooks/useApi';
import { useVoterAuth } from '../hooks/useVoterAuth';

export function Layout() {
  const location = useLocation();
  const { electionSlug } = useParams<{ electionSlug: string }>();
  const { data: election, isLoading: electionLoading } = useVoterAuth();
  const queryClient = useQueryClient();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('theme');
    return saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Toggle theme
  const toggleTheme = () => {
    const newTheme = !isDark;
    setIsDark(newTheme);
    localStorage.setItem('theme', newTheme ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', newTheme ? 'dark' : 'light');
  };

  // Logout: revoke the voter session server-side (the session cookie is
  // HttpOnly, so JavaScript cannot clear it directly), then drop cached voter
  // data and return to the login screen.
  const handleLogout = async () => {
    if (isLoggingOut || !electionSlug) return;
    setIsLoggingOut(true);
    try {
      await api.post(`/elections/${electionSlug}/auth/logout`);
    } catch {
      // The endpoint is idempotent; even if the request fails (e.g. offline)
      // clear the local state and send the voter back to the login screen.
    } finally {
      queryClient.clear();
      window.location.href = `${import.meta.env.BASE_URL}${electionSlug}/login`;
    }
  };

  // Protected routes - require authentication
  const protectedPaths = ['/candidates', '/review', '/success'];
  const isProtected = protectedPaths.some((p) => location.pathname.includes(p));

  // Only show the logout control when a voter session is active.
  const showLogout = !!election?.voter_participation && election.voter_participation.state !== 'not_started';

  // Redirect logic
  if (!electionLoading && election && isProtected) {
    const participation = election.voter_participation;
    if (participation?.state === 'submitted' && location.pathname.includes('/candidates')) {
      return <Navigate to={`/${electionSlug}/success`} replace />;
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-[var(--color-border)] bg-[var(--color-bg-elevated)]/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="container px-4 py-3">
          <div className="flex items-center justify-between gap-4">
            {/* Logo & Title */}
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--color-primary)] flex items-center justify-center flex-shrink-0">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              <div className="min-w-0">
                <h1 className="font-semibold text-base text-[var(--color-text)] truncate">
                  HiShot Tally
                </h1>
                {election && (
                  <p className="text-xs text-[var(--color-text-muted)] truncate">
                    {election.title}
                  </p>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 flex-shrink-0">
              {/* Theme Toggle */}
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleTheme}
                aria-label={isDark ? 'حالت روشن' : 'حالت تیره'}
              >
                {isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
              </Button>

              {/* Logout - only show when authenticated */}
              {showLogout && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleLogout}
                  loading={isLoggingOut}
                  aria-label="خروج از حساب"
                  title="خروج"
                >
                  <LogOut className="h-5 w-5" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1" id="main-content">
        <Outlet />
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--color-border)] bg-[var(--color-bg-elevated)]/50">
        <div className="container px-4 py-3">
          <p className="text-center text-sm text-[var(--color-text-muted)]">
            © {new Date().getFullYear()} HiShot Tally — سامانه رای‌دهی وزنی
          </p>
        </div>
      </footer>
    </div>
  );
}