// HiShot Tally — Display API client
//
// Thin wrapper around the shared axios instance (credentials + error
// normalisation) for the public display endpoints described in
// docs/ADMIN_API_CONTRACT.md §2. The display API answers 404 for an invalid
// token (never 401) so the shared auth interceptor is not triggered.

import { AxiosError } from 'axios';
import api from '@shared/hooks/useApi';

export type ElectionState =
  | 'draft'
  | 'configured'
  | 'scheduled'
  | 'open'
  | 'paused'
  | 'closed'
  | 'finalized';

export interface DisplayResolveResponse {
  election_id: string;
  election_slug: string;
  election_title: string;
  state: ElectionState;
}

export interface CandidateResult {
  candidateId: string;
  candidateName: string;
  score: number;
  voteCount: number;
  rank: number;
  isWinner: boolean;
}

export interface LiveResults {
  election: {
    id: string;
    title: string;
    state: ElectionState;
    maxSelections: number;
    winnersCount: number;
  };
  results: CandidateResult[];
  totalVotes: number;
  totalVoters: number;
  participationRate: number;
  lastUpdated: string;
  snapshotId: string | null;
  showLiveResults: boolean;
}

/** Public election status (GET /elections/{slug}/status) used for schedule/countdown info. */
export interface DisplayElectionStatus {
  election_id: string;
  title: string;
  state: ElectionState;
  max_selections: number;
  candidates_count: number;
  voters_count: number;
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
  welcome_message: string | null;
  total_voted: number;
  total_voters: number;
  show_live_results?: boolean;
}

interface ApiErrorDetail {
  code?: string;
  message?: string;
}

function getErrorDetail(error: unknown): ApiErrorDetail | string | null {
  const data = (error as AxiosError<{ detail?: ApiErrorDetail | string }> | undefined)?.response?.data;
  const detail = data && typeof data === 'object' ? data.detail : undefined;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object') return detail;
  return null;
}

/** HTTP status of an axios error (undefined for network / unknown errors). */
export function getApiErrorStatus(error: unknown): number | undefined {
  return (error as AxiosError | undefined)?.response?.status;
}

/** Extract the backend's Persian `detail.message` when present, else a fallback. */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  const detail = getErrorDetail(error);
  if (detail && typeof detail === 'object' && typeof detail.message === 'string' && detail.message.trim()) {
    return detail.message;
  }
  if (typeof detail === 'string' && detail.trim()) return detail;
  return fallback;
}

export function isInvalidDisplayTokenError(error: unknown): boolean {
  return getApiErrorStatus(error) === 404;
}

/** Validate a plain display token and find the election it belongs to. */
export async function resolveDisplayToken(token: string): Promise<DisplayResolveResponse> {
  const response = await api.get<DisplayResolveResponse>('/display/resolve', {
    params: { token },
  });
  return response.data;
}

/** Fetch the live (or final) results for an election using a display token. */
export async function fetchLiveResults(slug: string, token: string): Promise<LiveResults> {
  const response = await api.get<LiveResults>(
    `/display/elections/${encodeURIComponent(slug)}/results/live`,
    { params: { token } }
  );
  return response.data;
}

/** Public election status (no token required) for schedule/countdown information. */
export async function fetchElectionStatus(slug: string): Promise<DisplayElectionStatus> {
  const response = await api.get<DisplayElectionStatus>(
    `/elections/${encodeURIComponent(slug)}/status`
  );
  return response.data;
}

/** Polling cadence for live results and waiting screens. */
export const DISPLAY_POLL_INTERVAL_MS = 5_000;

const STATE_LABELS: Record<string, string> = {
  draft: 'پیش‌نویس',
  configured: 'پیکربندی شده',
  scheduled: 'زمان‌بندی شده',
  open: 'باز',
  paused: 'متوقف',
  closed: 'بسته',
  finalized: 'نهایی',
};

export function electionStateLabel(state: string): string {
  return STATE_LABELS[state] ?? state;
}

/** States in which the hall display should wait instead of showing results. */
export function isPreResultState(state: string): boolean {
  return state === 'draft' || state === 'configured' || state === 'scheduled' || state === 'paused';
}

/** States in which the waiting screen should hand over to the results screen. */
export function isResultsReadyState(state: string): boolean {
  return state === 'open' || state === 'closed' || state === 'finalized';
}
