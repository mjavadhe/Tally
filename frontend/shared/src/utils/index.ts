// HiShot Tally — Shared Utilities

import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format } from 'date-fns-jalali';
import { faIR } from 'date-fns-jalali/locale/fa-IR';

/**
 * Combine class names with tailwind-merge
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format date in Jalali (Persian) calendar
 */
export function formatJalali(date: Date | string | number, pattern: string = 'yyyy/MM/dd'): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  return format(d, pattern, { locale: faIR });
}

/**
 * Format time in 24-hour format
 */
export function formatTime(date: Date | string | number): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  return format(d, 'HH:mm', { locale: faIR });
}

/**
 * Format date and time in Jalali
 */
export function formatJalaliDateTime(date: Date | string | number): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  return `${formatJalali(d, 'yyyy/MM/dd')} ${formatTime(d)}`;
}

/**
 * Convert English/Arabic digits to Persian digits
 */
export function toPersianDigits(str: string | number): string {
  const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(str).replace(/\d/g, (d) => persianDigits[parseInt(d, 10)]);
}

/**
 * Convert Persian/Arabic digits to English digits
 */
export function toEnglishDigits(str: string): string {
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const englishDigits = '0123456789';
  let result = str;
  for (let i = 0; i < persianDigits.length; i++) {
    result = result.replace(new RegExp(persianDigits[i], 'g'), englishDigits[i]);
    result = result.replace(new RegExp(arabicDigits[i], 'g'), englishDigits[i]);
  }
  return result;
}

/**
 * Normalize Iranian mobile number
 */
export function normalizeIranianMobile(phone: string): string | null {
  if (!phone) return null;

  // Convert to English digits
  let cleaned = toEnglishDigits(phone);
  // Remove non-digits except +
  cleaned = cleaned.replace(/[^\d+]/g, '');

  // Handle prefixes
  if (cleaned.startsWith('+98')) {
    cleaned = '0' + cleaned.slice(3);
  } else if (cleaned.startsWith('0098')) {
    cleaned = '0' + cleaned.slice(4);
  } else if (cleaned.startsWith('98') && cleaned.length === 12) {
    cleaned = '0' + cleaned.slice(2);
  }

  // Validate: 09XXXXXXXXX (11 digits)
  if (cleaned.length === 11 && cleaned.startsWith('09')) {
    return cleaned;
  }
  // Also accept 9XXXXXXXXX (10 digits)
  if (cleaned.length === 10 && cleaned.startsWith('9')) {
    return '0' + cleaned;
  }

  return null;
}

/**
 * Format mobile for display: 09XX XXX XXXX
 */
export function formatMobileForDisplay(phone: string): string {
  const normalized = normalizeIranianMobile(phone);
  if (!normalized) return phone;
  return `${normalized.slice(0, 4)} ${normalized.slice(4, 7)} ${normalized.slice(7)}`;
}

/**
 * Generate random ID
 */
export function generateId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Debounce function
 */
export function debounce<T extends (...args: unknown[]) => unknown>(
  fn: T,
  delay: number
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

/**
 * Throttle function
 */
export function throttle<T extends (...args: unknown[]) => unknown>(
  fn: T,
  limit: number
): (...args: Parameters<T>) => void {
  let inThrottle = false;
  return (...args: Parameters<T>) => {
    if (!inThrottle) {
      fn(...args);
      inThrottle = true;
      setTimeout(() => (inThrottle = false), limit);
    }
  };
}

/**
 * Sleep utility
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Format number with Persian digits and thousand separators
 */
export function formatNumber(num: number): string {
  return toPersianDigits(num.toLocaleString('fa-IR'));
}

/**
 * Truncate text with ellipsis
 */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 1) + '…';
}

/**
 * Get initials from name
 */
export function getInitials(name: string, max: number = 2): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, max)
    .toUpperCase();
}

/**
 * Generate consistent color from string
 */
export function stringToColor(str: string): string {
  const colors = [
    'bg-emerald-500', 'bg-blue-500', 'bg-purple-500', 'bg-amber-500',
    'bg-rose-500', 'bg-teal-500', 'bg-indigo-500', 'bg-orange-500',
    'bg-cyan-500', 'bg-pink-500', 'bg-lime-500', 'bg-violet-500',
  ];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

/**
 * Check if running in an in-app browser (Telegram, WhatsApp, etc.)
 */
export function isInAppBrowser(): boolean {
  const ua = navigator.userAgent.toLowerCase();
  return (
    ua.includes('telegram') ||
    ua.includes('whatsapp') ||
    ua.includes('instagram') ||
    ua.includes('bale') ||
    ua.includes('eitaa') ||
    ua.includes('rubika') ||
    ua.includes('sorush')
  );
}

/**
 * Get app name for display
 */
export function getAppName(): string {
  return import.meta.env.VITE_APP_NAME || 'HiShot Tally';
}