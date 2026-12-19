// HiShot Tally — Admin API client, DTOs and React Query hooks
//
// Every request goes through the shared axios instance (admin session cookie +
// CSRF header + 401 redirect). Endpoints and payload shapes follow
// docs/ADMIN_API_CONTRACT.md §1.

import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AxiosError } from 'axios';
import api, { type PaginatedResponse } from '@shared/hooks/useApi';

// ---------------------------------------------------------------------------
// DTOs (docs/ADMIN_API_CONTRACT.md §1.2)
// ---------------------------------------------------------------------------
export type ElectionState =
  | 'draft'
  | 'configured'
  | 'scheduled'
  | 'open'
  | 'paused'
  | 'closed'
  | 'finalized';

export const ELECTION_STATES: ElectionState[] = [
  'draft',
  'configured',
  'scheduled',
  'open',
  'paused',
  'closed',
  'finalized',
];

export interface AdminUserDTO {
  id: string;
  email: string;
  role: string;
  is_superadmin: boolean;
  organization_id: string;
  organization_name: string;
}

export interface AdminElection {
  id: string;
  organization_id: string;
  title: string;
  slug: string;
  description: string | null;
  welcome_message: string | null;
  state: ElectionState;
  max_selections: number;
  winners_count: number;
  empty_ballot_allowed: boolean;
  tiebreak_rule: string;
  ballot_order: string;
  show_live_results: boolean;
  timezone: string;
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
  created_at: string;
  updated_at: string;
  finalized_at: string | null;
  finalized_hash: string | null;
  candidates_count: number;
  voters_count: number;
  total_voted: number;
  display_token_active: boolean;
}

export interface AdminCandidate {
  id: string;
  election_id: string;
  name: string;
  description: string | null;
  photo_path: string | null;
  display_order: number;
}

export type VoterStatus = 'active' | 'blocked';

export interface AdminVoter {
  id: string;
  election_id: string;
  display_name: string;
  mobile: string;
  national_code: string | null;
  weight: number;
  status: VoterStatus;
  voted: boolean;
  participation_state: string;
  submitted_date: string | null;
  has_draft: boolean;
  created_at: string;
}

export interface AdminDashboard {
  elections_total: number;
  active_elections: number;
  scheduled_elections: number;
  voters_total: number;
  votes_total: number;
  participation_rate: number;
  finalized_elections: number;
  recent_elections: AdminElection[];
}

export interface LiveResults {
  election: {
    id: string;
    title: string;
    state: ElectionState;
    maxSelections: number;
    winnersCount: number;
  };
  results: Array<{
    candidateId: string;
    candidateName: string;
    score: number;
    voteCount: number;
    rank: number;
    isWinner: boolean;
  }>;
  totalVotes: number;
  totalVoters: number;
  participationRate: number;
  lastUpdated: string;
  snapshotId: string | null;
  showLiveResults: boolean;
}

export type ExportType = 'results' | 'participation' | 'audit';
// The voters list export uses its own endpoint but is also recorded in the
// export history, so history rows can carry the extra `voters` type.
export type ExportHistoryType = ExportType | 'voters';

export interface ExportRecord {
  id: string;
  type: ExportHistoryType;
  format: string;
  filename: string;
  created_at: string;
  created_by: string | null;
}

export interface OrganizationDTO {
  id: string;
  name: string;
  slug: string;
  settings_json: Record<string, unknown>;
}

export interface AdminSettingsResponse {
  organization: OrganizationDTO;
  admin: AdminUserDTO;
}

export interface UpdateSettingsPayload {
  organization_name?: string;
  settings_json?: Record<string, unknown>;
}

export interface LoginPayload {
  email: string;
  password: string;
  totp_code?: string;
}

export interface LoginResponse {
  requires_totp: boolean;
  admin?: AdminUserDTO;
  message?: string;
}

export type StateAction = 'configure' | 'schedule' | 'open' | 'pause' | 'resume' | 'close' | 'finalize';

export interface StateActionResponse {
  message: string;
  election: AdminElection;
}

export interface DisplayTokenResponse {
  token: string;
  election_id: string;
  slug: string;
  label: string;
  created_at: string;
}

export interface DisplayTokenStatus {
  active: boolean;
  label: string | null;
  created_at: string | null;
}

export interface ElectionPayload {
  title?: string;
  slug?: string;
  description?: string | null;
  welcome_message?: string | null;
  timezone?: string;
  scheduled_open_at?: string | null;
  scheduled_close_at?: string | null;
  max_selections?: number;
  winners_count?: number;
  empty_ballot_allowed?: boolean;
  show_live_results?: boolean;
  tiebreak_rule?: string;
  ballot_order?: string;
}

export interface CandidatePayload {
  name?: string;
  description?: string | null;
  photo_path?: string | null;
  display_order?: number | null;
}

export interface VotersQuery {
  search?: string;
  status?: VoterStatus;
  voted?: boolean;
  page: number;
  page_size: number;
}

export interface VotersListResponse extends PaginatedResponse<AdminVoter> {}

export interface VotersImportResult {
  created: number;
  skipped: number;
  errors: Array<{ row: number; message: string }>;
}

export interface CreateVoterPayload {
  display_name: string;
  mobile: string;
  national_code?: string;
  weight: number;
}

export interface UpdateVoterPayload {
  display_name?: string;
  national_code?: string | null;
  weight?: number;
  status?: VoterStatus;
}

export const DEFAULT_TIMEZONE = 'Asia/Tehran';
export const TIMEZONE_OPTIONS = [
  { value: 'Asia/Tehran', label: 'آسیا/تهران (UTC+3:30)' },
  { value: 'UTC', label: 'UTC' },
];

// ---------------------------------------------------------------------------
// Error normalisation
// ---------------------------------------------------------------------------
interface ApiErrorBody {
  detail?:
    | string
    | { code?: string; message?: string; details?: unknown }
    | Array<{ msg?: string }>;
  code?: string;
  message?: string;
}

export interface NormalizedApiError {
  code: string | null;
  message: string;
  status: number | null;
}

const FALLBACK_ERROR_MESSAGE = 'خطایی رخ داد. لطفاً دوباره تلاش کنید.';

export function normalizeApiError(error: unknown, fallback: string = FALLBACK_ERROR_MESSAGE): NormalizedApiError {
  const axiosError = error as AxiosError<ApiErrorBody> | undefined;
  const status = axiosError?.response?.status ?? null;
  const data = axiosError?.response?.data;

  if (data) {
    const { detail } = data;
    if (typeof detail === 'string' && detail.trim()) {
      return { code: data.code ?? null, message: detail, status };
    }
    if (Array.isArray(detail)) {
      const msgs = detail
        .map((item) => (item && typeof item === 'object' && typeof item.msg === 'string' ? item.msg : ''))
        .filter(Boolean);
      if (msgs.length > 0) {
        return { code: 'VALIDATION_ERROR', message: msgs.join('، '), status };
      }
    }
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
      return {
        code: detail.code ?? data.code ?? null,
        message: detail.message || data.message || fallback,
        status,
      };
    }
    if (typeof data.message === 'string' && data.message.trim()) {
      return { code: data.code ?? null, message: data.message, status };
    }
  }

  if (typeof axiosError?.message === 'string' && !axiosError.response && status === null) {
    const isTimeout = /timeout/i.test(axiosError.message);
    return {
      code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: isTimeout
        ? 'زمان پاسخ سرور به پایان رسید. دوباره تلاش کنید.'
        : 'ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی کنید.',
      status,
    };
  }

  return { code: null, message: fallback, status };
}

/**
 * Like normalizeApiError, but also understands error bodies returned as a Blob
 * (downloads request `responseType: 'blob'`).
 */
export async function toApiError(error: unknown, fallback: string = FALLBACK_ERROR_MESSAGE): Promise<NormalizedApiError> {
  const axiosError = error as AxiosError<unknown> | undefined;
  const data = axiosError?.response?.data;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text()) as ApiErrorBody;
      return normalizeApiError({ response: { status: axiosError?.response?.status, data: parsed } }, fallback);
    } catch {
      // Not JSON — fall through to the generic normalisation.
    }
  }
  return normalizeApiError(error, fallback);
}

// ---------------------------------------------------------------------------
// Download helpers
// ---------------------------------------------------------------------------
function parseFilename(disposition: string | undefined): string | null {
  if (!disposition) return null;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(disposition);
  return plainMatch?.[1]?.trim() || null;
}

/**
 * Authenticated blob download (GET through the shared axios instance). Uses the
 * server's Content-Disposition filename when present, otherwise fallbackName.
 */
export async function downloadFile(url: string, fallbackName: string): Promise<string> {
  const response = await api.get<Blob>(url, { responseType: 'blob' });
  const header = response.headers?.['content-disposition'];
  const filename = parseFilename(typeof header === 'string' ? header : undefined) || fallbackName;
  const blob = response.data instanceof Blob ? response.data : new Blob([response.data as unknown as BlobPart]);
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  return filename;
}

// ---------------------------------------------------------------------------
// Datetime helpers (schedule)
// ---------------------------------------------------------------------------
/**
 * Convert a timezone-aware ISO timestamp (as returned by the API) into the
 * `YYYY-MM-DDTHH:mm` value expected by <input type="datetime-local">, expressed
 * in the election's timezone. Naive values are interpreted in that timezone by
 * the backend, so the raw value is submitted back as-is.
 */
export function isoToLocalInput(iso: string | null | undefined, timeZone: string = DEFAULT_TIMEZONE): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const tz = timeZone || DEFAULT_TIMEZONE;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
  } catch {
    // Unknown timezone: fall back to the browser's local time.
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
}

/** Read a string setting out of organization.settings_json. */
export function readSettingString(settings: Record<string, unknown> | undefined, key: string): string {
  const value = settings?.[key];
  return typeof value === 'string' ? value : '';
}

export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

// ---------------------------------------------------------------------------
// Query keys
// ---------------------------------------------------------------------------
export const adminKeys = {
  me: ['admin', 'me'] as const,
  dashboard: ['admin', 'dashboard'] as const,
  elections: ['admin', 'elections-list'] as const,
  election: (id: string) => ['admin', 'election', id] as const,
  candidates: (electionId: string) => ['admin', 'election', electionId, 'candidates'] as const,
  votersRoot: (electionId: string) => ['admin', 'election', electionId, 'voters'] as const,
  voters: (electionId: string, query: VotersQuery) => ['admin', 'election', electionId, 'voters', query] as const,
  exportsHistory: (electionId: string) => ['admin', 'election', electionId, 'exports', 'history'] as const,
  displayToken: (electionId: string) => ['admin', 'election', electionId, 'display-token'] as const,
  settings: ['admin', 'settings'] as const,
};

async function getJson<T>(url: string): Promise<T> {
  const response = await api.get<T>(url);
  return response.data;
}

// ---------------------------------------------------------------------------
// Auth hooks
// ---------------------------------------------------------------------------
export function useMe(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: adminKeys.me,
    queryFn: () => getJson<AdminUserDTO>('/admin/auth/me'),
    enabled: options?.enabled ?? true,
    staleTime: 30_000,
    retry: false,
  });
}

export function useLogin() {
  // Deliberately does not seed the `me` query cache: seeding it inside the
  // mutation's onSuccess would notify the mounted LoginScreen (whose `useMe`
  // query then has data) *before* the navigate() in the submit handler runs, so
  // the "already authenticated" redirect could race with the deep-link target.
  // AdminLayout refetches /admin/auth/me on mount instead.
  return useMutation({
    mutationFn: async (payload: LoginPayload) => {
      const response = await api.post<LoginResponse>('/admin/auth/login', payload);
      return response.data;
    },
  });
}

export function useAdminLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const response = await api.post<{ message: string }>('/admin/auth/logout');
      return response.data;
    },
    onSettled: () => {
      // Clear every cached admin query (identity, lists, settings, ...).
      queryClient.clear();
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: async (payload: { current_password: string; new_password: string }) => {
      const response = await api.post<{ message: string }>('/admin/auth/change-password', payload);
      return response.data;
    },
  });
}

// ---------------------------------------------------------------------------
// Dashboard / elections hooks
// ---------------------------------------------------------------------------
export function useDashboard() {
  return useQuery({
    queryKey: adminKeys.dashboard,
    queryFn: () => getJson<AdminDashboard>('/admin/dashboard'),
    staleTime: 10_000,
  });
}

export function useElections() {
  return useQuery({
    queryKey: adminKeys.elections,
    queryFn: () => getJson<AdminElection[]>('/admin/elections'),
    staleTime: 10_000,
  });
}

export function useElection(id: string) {
  return useQuery({
    queryKey: adminKeys.election(id),
    queryFn: () => getJson<AdminElection>(`/admin/elections/${id}`),
    enabled: !!id,
    staleTime: 10_000,
    retry: false,
  });
}

export function useCreateElection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ElectionPayload) => {
      const response = await api.post<AdminElection>('/admin/elections', payload);
      return response.data;
    },
    onSuccess: (election) => {
      queryClient.setQueryData(adminKeys.election(election.id), election);
      queryClient.invalidateQueries({ queryKey: adminKeys.elections });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
    },
  });
}

export function useUpdateElection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: ElectionPayload }) => {
      const response = await api.patch<AdminElection>(`/admin/elections/${id}`, payload);
      return response.data;
    },
    onSuccess: (election) => {
      queryClient.setQueryData(adminKeys.election(election.id), election);
      queryClient.invalidateQueries({ queryKey: adminKeys.elections });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
    },
  });
}

export function useDeleteElection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete<{ message: string }>(`/admin/elections/${id}`);
      return response.data;
    },
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: adminKeys.election(id) });
      queryClient.invalidateQueries({ queryKey: adminKeys.elections });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
    },
  });
}

export function useStateAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, action }: { id: string; action: StateAction }) => {
      const response = await api.post<StateActionResponse>(`/admin/elections/${id}/state`, { action });
      return response.data;
    },
    onSuccess: (data) => {
      if (data.election) {
        queryClient.setQueryData(adminKeys.election(data.election.id), data.election);
      }
      queryClient.invalidateQueries({ queryKey: adminKeys.elections });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
    },
  });
}

// ---------------------------------------------------------------------------
// Display token hooks
// ---------------------------------------------------------------------------
export function useDisplayTokenStatus(electionId: string, enabled = true) {
  return useQuery({
    queryKey: adminKeys.displayToken(electionId),
    queryFn: () => getJson<DisplayTokenStatus>(`/admin/elections/${electionId}/display-token`),
    enabled: !!electionId && enabled,
    staleTime: 5_000,
    retry: false,
  });
}

export function useGenerateDisplayToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (electionId: string) => {
      const response = await api.post<DisplayTokenResponse>(`/admin/elections/${electionId}/display-token`, {});
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: adminKeys.displayToken(data.election_id) });
      queryClient.invalidateQueries({ queryKey: adminKeys.elections });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
    },
  });
}

// ---------------------------------------------------------------------------
// Candidate hooks
// ---------------------------------------------------------------------------
export function useCandidates(electionId: string) {
  return useQuery({
    queryKey: adminKeys.candidates(electionId),
    queryFn: () => getJson<AdminCandidate[]>(`/admin/elections/${electionId}/candidates`),
    enabled: !!electionId,
    staleTime: 10_000,
  });
}

export function useCreateCandidate(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CandidatePayload) => {
      const response = await api.post<AdminCandidate>(`/admin/elections/${electionId}/candidates`, payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminKeys.candidates(electionId) });
      queryClient.invalidateQueries({ queryKey: adminKeys.elections });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
    },
  });
}

export function useUpdateCandidate(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: CandidatePayload }) => {
      const response = await api.patch<AdminCandidate>(`/admin/candidates/${id}`, payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminKeys.candidates(electionId) });
    },
  });
}

export function useDeleteCandidate(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete<{ message: string }>(`/admin/candidates/${id}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminKeys.candidates(electionId) });
      queryClient.invalidateQueries({ queryKey: adminKeys.elections });
      queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
    },
  });
}

export function useReorderCandidates(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (candidateIds: string[]) => {
      const response = await api.post<AdminCandidate[]>(`/admin/elections/${electionId}/candidates/reorder`, {
        candidate_ids: candidateIds,
      });
      return response.data;
    },
    onSuccess: (data) => {
      if (Array.isArray(data)) {
        queryClient.setQueryData(adminKeys.candidates(electionId), data);
      }
      queryClient.invalidateQueries({ queryKey: adminKeys.candidates(electionId) });
    },
  });
}

// ---------------------------------------------------------------------------
// Voter hooks
// ---------------------------------------------------------------------------
export function useVoters(electionId: string, query: VotersQuery) {
  return useQuery({
    queryKey: adminKeys.voters(electionId, query),
    queryFn: async () => {
      const params: Record<string, unknown> = {
        page: query.page,
        page_size: query.page_size,
      };
      if (query.search) params.search = query.search;
      if (query.status) params.status = query.status;
      if (typeof query.voted === 'boolean') params.voted = query.voted;
      const response = await api.get<VotersListResponse>(`/admin/elections/${electionId}/voters`, { params });
      return response.data;
    },
    enabled: !!electionId,
    staleTime: 5_000,
    placeholderData: keepPreviousData,
  });
}

function invalidateVoterData(
  queryClient: ReturnType<typeof useQueryClient>,
  electionId: string,
  alsoElectionCounts: boolean
) {
  queryClient.invalidateQueries({ queryKey: adminKeys.votersRoot(electionId) });
  if (alsoElectionCounts) {
    queryClient.invalidateQueries({ queryKey: adminKeys.elections });
    queryClient.invalidateQueries({ queryKey: adminKeys.dashboard });
  }
}

export function useCreateVoter(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateVoterPayload) => {
      const response = await api.post<AdminVoter>(`/admin/elections/${electionId}/voters`, payload);
      return response.data;
    },
    onSuccess: () => invalidateVoterData(queryClient, electionId, true),
  });
}

export function useUpdateVoter(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: UpdateVoterPayload }) => {
      const response = await api.patch<AdminVoter>(`/admin/voters/${id}`, payload);
      return response.data;
    },
    onSuccess: () => invalidateVoterData(queryClient, electionId, false),
  });
}

export function useDeleteVoter(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.delete<{ message: string }>(`/admin/voters/${id}`);
      return response.data;
    },
    onSuccess: () => invalidateVoterData(queryClient, electionId, true),
  });
}

export function useImportVoters(electionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      // The shared instance defaults to JSON; override so axios leaves the
      // FormData untouched and the browser sets the multipart boundary.
      const response = await api.post<VotersImportResult>(`/admin/elections/${electionId}/voters/import`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    },
    onSuccess: () => invalidateVoterData(queryClient, electionId, true),
  });
}

// ---------------------------------------------------------------------------
// Exports / live results hooks
// ---------------------------------------------------------------------------
export function useExportHistory(electionId: string) {
  return useQuery({
    queryKey: adminKeys.exportsHistory(electionId),
    queryFn: async () => {
      const response = await api.get<{ items: ExportRecord[] }>(`/admin/elections/${electionId}/exports/history`);
      return response.data.items ?? [];
    },
    enabled: !!electionId,
    staleTime: 5_000,
  });
}

export function useLiveResults(electionId: string, enabled = true) {
  return useQuery({
    queryKey: ['admin', 'election', electionId, 'live-results'] as const,
    queryFn: () => getJson<LiveResults>(`/admin/elections/${electionId}/results/live`),
    enabled: !!electionId && enabled,
    staleTime: 5_000,
  });
}

// ---------------------------------------------------------------------------
// Settings hooks
// ---------------------------------------------------------------------------
export function useSettings() {
  return useQuery({
    queryKey: adminKeys.settings,
    queryFn: () => getJson<AdminSettingsResponse>('/admin/settings'),
    staleTime: 30_000,
  });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: UpdateSettingsPayload) => {
      const response = await api.patch<AdminSettingsResponse>('/admin/settings', payload);
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(adminKeys.settings, data);
      queryClient.setQueryData(adminKeys.me, data.admin);
    },
  });
}
