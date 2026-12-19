// HiShot Tally — API Hooks

import { useQuery, useMutation, useQueryClient, QueryKey } from '@tanstack/react-query';
import axios, { AxiosError } from 'axios';
import { useToast } from '../components';

// API Client
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor for CSRF
api.interceptors.request.use((config) => {
  const csrfToken = document.cookie
    .split('; ')
    .find((row) => row.startsWith('csrf_token='))
    ?.split('=')[1];
  if (csrfToken && config.method !== 'get') {
    config.headers['X-CSRF-Token'] = csrfToken;
  }
  return config;
});

// Send the user to the login screen of the app they are currently using.
// Each app is served under its own Vite base (e.g. /voter/, /admin/, /display/).
function redirectToLogin() {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '') || '/';
  const pathname = window.location.pathname;

  // Already on a login screen — avoid a reload loop.
  if (pathname.endsWith('/login')) return;

  if (base === '/voter') {
    // /voter/<electionSlug>/... -> /voter/<electionSlug>/login
    const rest = pathname.slice(base.length).split('/').filter(Boolean);
    const slug = rest[0];
    window.location.href = slug ? `${base}/${slug}/login` : `${base}/`;
    return;
  }

  window.location.href = base === '/admin' ? `${base}/login` : `${base}/`;
}

// Response interceptor for auth errors
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      redirectToLogin();
    }
    return Promise.reject(error);
  }
);

// Types
export interface ApiError {
  code: string;
  message: string;
  request_id: string;
  details?: Record<string, unknown>;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

/**
 * Normalise the error shapes the backend can produce:
 *  - HTTPException(detail={"code","message"})  -> {"detail": {"code","message"}}
 *  - FastAPI validation errors                 -> {"detail": [{...}, ...]}
 *  - Global 500 handler                        -> {"code","message","request_id"}
 *  - network failure                           -> no response at all
 */
export function extractApiError(error: unknown): ApiError {
  const axiosError = error as AxiosError<any> | undefined;
  const response = axiosError?.response;
  const data = response?.data;
  const headerRequestId =
    (response?.headers?.['x-request-id'] as string | undefined) ??
    (response?.headers?.['X-Request-ID'] as string | undefined) ??
    '';

  const detail = data?.detail;
  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    return {
      code: detail.code || data?.code || 'ERROR',
      message: detail.message || data?.message || 'خطایی رخ داد',
      request_id: data?.request_id || headerRequestId,
      details: detail.details,
    };
  }
  if (Array.isArray(detail)) {
    return {
      code: data?.code || 'VALIDATION_ERROR',
      message: 'اطلاعات ارسالی نامعتبر است',
      request_id: data?.request_id || headerRequestId,
      details: { validation: detail },
    };
  }
  if (typeof detail === 'string') {
    return {
      code: data?.code || 'ERROR',
      message: detail,
      request_id: data?.request_id || headerRequestId,
    };
  }
  if (data && typeof data.message === 'string') {
    return {
      code: data.code || 'ERROR',
      message: data.message,
      request_id: data.request_id || headerRequestId,
      details: data.details,
    };
  }
  return {
    code: 'NETWORK_ERROR',
    message: axiosError?.message ? 'خطا در برقراری ارتباط با سرور' : 'خطایی رخ داد',
    request_id: headerRequestId,
  };
}

export interface ElectionStatus {
  election_id: string;
  title: string;
  state: string;
  max_selections: number;
  winners_count?: number;
  candidates_count: number;
  voters_count: number;
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
  current_date_tehran: string;
  welcome_message: string | null;
  description?: string | null;
  total_voted: number;
  total_voters: number;
  show_live_results?: boolean;
  voter_participation?: VoterParticipation | null;
}

export interface ElectionDetail {
  id: string;
  title: string;
  slug: string;
  state: string;
  max_selections: number;
  candidates_count: number;
  voters_count: number;
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
}

export interface VoterParticipation {
  state: string;
  has_draft: boolean;
  draft_candidate_count: number;
  already_voted: boolean;
  submitted_date: string | null;
}

export interface VoterDashboardData {
  voter_name: string;
  mobile: string;
  weight: number;
  state: string;
  has_draft: boolean;
  draft_candidate_count: number;
  already_voted: boolean;
  submitted_date: string | null;
  election_state: string;
}

export interface Candidate {
  id: string;
  name: string;
  photo_path: string | null;
  description: string | null;
  display_order: number;
}

export interface DraftResponse {
  candidate_ids: string[];
  updated_at: string;
}

// Generic query hook
export function useApiQuery<T>(
  key: QueryKey,
  url: string,
  options?: { enabled?: boolean; params?: Record<string, unknown> }
) {
  return useQuery({
    queryKey: key,
    queryFn: async () => {
      const response = await api.get<T>(url, { params: options?.params });
      return response.data;
    },
    enabled: options?.enabled ?? true,
    staleTime: 30_000,
    retry: 1,
  });
}

// Generic mutation hook
export function useApiMutation<TData, TVariables>(
  url: string,
  method: 'post' | 'put' | 'patch' | 'delete' = 'post',
  options?: {
    onSuccess?: (data: TData) => void;
    onError?: (error: ApiError) => void;
    invalidateKeys?: QueryKey[];
  }
) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (variables: TVariables) => {
      const response = await api.request<TData>({
        url,
        method,
        data: variables,
      });
      return response.data;
    },
    onSuccess: (data) => {
      options?.onSuccess?.(data);
      if (options?.invalidateKeys) {
        options.invalidateKeys.forEach((key) => queryClient.invalidateQueries({ queryKey: key }));
      }
    },
    onError: (error: AxiosError) => {
      const apiError = extractApiError(error);
      showToast({
        type: 'error',
        title: apiError.message || 'خطایی رخ داد',
        message: apiError.code,
      });
      options?.onError?.(apiError);
    },
  });
}

// Election-specific hooks
export function useElection(slug: string) {
  return useApiQuery<ElectionStatus>(['election', slug], `/elections/${slug}/status`);
}

export function useCandidates(electionSlug: string) {
  return useApiQuery<Candidate[]>(['candidates', electionSlug], `/elections/${electionSlug}/candidates`);
}

export function useVoterDashboard(electionSlug: string) {
  return useApiQuery<VoterDashboardData>(['voter-dashboard', electionSlug], `/elections/${electionSlug}/me`);
}

export function useDraft(electionSlug: string) {
  return useApiQuery<DraftResponse>(['draft', electionSlug], `/elections/${electionSlug}/draft`);
}

export function useParticipation(electionSlug: string) {
  return useApiQuery(['participation', electionSlug], `/admin/elections/${electionSlug}/participation`);
}

export function useLiveResults(electionSlug: string) {
  return useApiQuery(['live-results', electionSlug], `/admin/elections/${electionSlug}/results/live`);
}

// Auth mutations
export function useRequestOtp(electionSlug: string) {
  return useApiMutation<{ message: string; resend_cooldown: number; dev_code?: string | null }, { phone: string }>(
    `/elections/${electionSlug}/auth/request-otp`,
    'post'
  );
}

export function useVerifyOtp(electionSlug: string) {
  return useApiMutation<{ message: string; voter_name: string; has_draft: boolean; already_voted: boolean }, { code: string }>(
    `/elections/${electionSlug}/auth/verify-otp`,
    'post'
  );
}

export function useSaveDraft(electionSlug: string) {
  return useApiMutation<{ candidate_ids: string[]; updated_at: string }, { candidate_ids: string[] }>(
    `/elections/${electionSlug}/draft`,
    'post'
  );
}

export function useFinalizeBallot(electionSlug: string) {
  return useApiMutation<{ receipt_code: string; submitted_date: string; message: string }, { candidate_ids: string[]; idempotency_key: string; confirm_empty?: boolean }>(
    `/elections/${electionSlug}/ballots/finalize`,
    'post'
  );
}

// Receipt verification
export function useVerifyReceipt(electionSlug: string) {
  return useApiMutation<{ verified: boolean; submitted_date: string; selections: Array<{ candidate_name: string; weight: number }>; total_weight: number }, { receipt_code: string }>(
    `/elections/${electionSlug}/receipts/verify`,
    'post'
  );
}

export default api;