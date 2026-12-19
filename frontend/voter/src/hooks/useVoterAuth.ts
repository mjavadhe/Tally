// HiShot Tally — Voter Auth Hook

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import api from '@shared/hooks/useApi';

export interface ElectionStatus {
  election_id: string;
  title: string;
  state: string;
  scheduled_open_at: string | null;
  scheduled_close_at: string | null;
  current_date_tehran: string;
  voter_participation?: {
    state: string;
    has_draft: boolean;
    draft_candidate_count: number;
    already_voted: boolean;
    submitted_date: string | null;
  };
  voter_name?: string;
}

export function useElection(slug: string) {
  return useQuery({
    queryKey: ['election-status', slug],
    queryFn: async () => {
      const response = await api.get<ElectionStatus>(`/elections/${slug}/status`);
      return response.data;
    },
    enabled: !!slug,
    staleTime: 30_000,
    refetchInterval: 60_000, // Refetch every minute for countdown updates
  });
}

export function useVoterAuth() {
  // The router strips the /voter basename, so the current route param is the slug.
  const { electionSlug } = useParams<{ electionSlug: string }>();
  return useElection(electionSlug ?? '');
}
