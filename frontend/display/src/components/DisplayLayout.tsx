// HiShot Tally — Display Layout (Hall Display)

import { Outlet } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Shield, RotateCcw, Minimize, Maximize } from 'lucide-react';

export function DisplayLayout() {
  const [fullscreen, setFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [time, setTime] = useState(new Date());

  // Update time every second
  useEffect(() => {
    const interval = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  // Toggle fullscreen
  const toggleFullscreen = async () => {
    if (!fullscreen) {
      try {
        await document.documentElement.requestFullscreen();
        setFullscreen(true);
      } catch (err) {
        console.error('Fullscreen request failed:', err);
      }
    } else {
      try {
        await document.exitFullscreen();
        setFullscreen(false);
      } catch (err) {
        console.error('Exit fullscreen failed:', err);
      }
    }
  };

  // Hide controls after 3 seconds of inactivity
  useEffect(() => {
    const timer = setTimeout(() => setShowControls(false), 3000);
    return () => clearTimeout(timer);
  }, []);

  const handleMouseMove = () => {
    setShowControls(true);
    const timer = setTimeout(() => setShowControls(false), 3000);
    return () => clearTimeout(timer);
  };

  // Persian digits for time
  const formatTime = (date: Date) => {
    return date.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('fa-IR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  };

  return (
    <div
      className="min-h-screen bg-[var(--color-bg)] flex flex-col"
      onMouseMove={handleMouseMove}
    >
      {/* Top Bar - only visible on hover */}
      {showControls && (
        <header className="fixed top-0 left-0 right-0 z-50 bg-[var(--color-surface)]/90 backdrop-blur-sm border-b border-[var(--color-border)] px-4 py-2 animate-slide-down">
          <div className="max-w-full mx-auto flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Shield className="h-8 w-8 text-[var(--color-primary)]" aria-hidden="true" />
              <div>
                <h1 className="font-bold text-lg text-[var(--color-text)]">HiShot Tally</h1>
                <p className="text-xs text-[var(--color-text-muted)]">نمایش زنده نتایج انتخابات</p>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-[var(--color-bg)] rounded-lg">
                <span className="font-mono text-[var(--color-text)] persian-digits">{formatDate(time)}</span>
                <span className="font-mono text-[var(--color-primary)] persian-digits">{formatTime(time)}</span>
              </div>

              <button
                onClick={toggleFullscreen}
                className="p-2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)] rounded-lg transition-colors"
                aria-label={fullscreen ? 'خروج از تمام‌صفحه' : 'ورود به تمام‌صفحه'}
              >
                {fullscreen ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
              </button>

              <button
                onClick={() => window.location.reload()}
                className="p-2 text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-bg)] rounded-lg transition-colors"
                aria-label="بازسازی صفحه"
              >
                <RotateCcw className="h-5 w-5" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col" style={{ paddingTop: showControls ? '60px' : '0' }}>
        <Outlet />
      </main>

      {/* Bottom Bar - only visible on hover */}
      {showControls && (
        <footer className="fixed bottom-0 left-0 right-0 z-50 bg-[var(--color-surface)]/90 backdrop-blur-sm border-t border-[var(--color-border)] px-4 py-2 animate-slide-up">
          <div className="max-w-full mx-auto flex items-center justify-between text-xs text-[var(--color-text-muted)]">
            <span>HiShot Tally v1.0.0</span>
            <span className="font-mono persian-digits">{formatTime(time)}</span>
            <span>قدرت گرفته از انجمن پزشکان</span>
          </div>
        </footer>
      )}
    </div>
  );
}