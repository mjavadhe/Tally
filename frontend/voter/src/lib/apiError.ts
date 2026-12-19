// HiShot Tally — Voter API error helpers
//
// Thin wrappers around the shared `extractApiError` (which normalises FastAPI
// `{"detail":{"code","message"}}`, validation errors and network failures).

import { extractApiError } from '@shared/hooks/useApi';
import type { AxiosError } from 'axios';

/** HTTP status of an axios error (undefined for network / unknown errors). */
export function getApiErrorStatus(error: unknown): number | undefined {
  return (error as AxiosError | undefined)?.response?.status;
}

/** Extract the backend's Persian message, falling back when there is none. */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  const { message } = extractApiError(error);
  if (!message || message === 'خطایی رخ داد') return fallback;
  return message;
}
