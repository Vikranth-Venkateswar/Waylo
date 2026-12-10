/**
 * Explore marketplace (stays, gear, experiences) and Communities & Events.
 * These sections exist only in live mode; demo mode shows their empty states.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { isLiveMode } from '../config/runtime';
import { sponsoredEventsApi } from '../services/http/ads';
import { communitiesApi } from '../services/http/communities';
import { type ExperienceCategory, type GearCategory, type StayType, exploreApi } from '../services/http/explore';
import { mapPosts } from '../services/http/socialDto';

const LIST_STALE = 60_000;

export function useStays(type?: StayType, limit = 30) {
  return useQuery({ queryKey: ['explore', 'stays', type ?? 'all', limit], queryFn: () => exploreApi.stays({ type, limit }), enabled: isLiveMode, staleTime: LIST_STALE });
}
export function useStay(id: string) {
  return useQuery({ queryKey: ['explore', 'stay', id], queryFn: () => exploreApi.stay(id), enabled: isLiveMode });
}
export function useGear(category?: GearCategory, limit = 30) {
  return useQuery({ queryKey: ['explore', 'gear', category ?? 'all', limit], queryFn: () => exploreApi.gear({ category, limit }), enabled: isLiveMode, staleTime: LIST_STALE });
}
export function useGearItem(id: string) {
  return useQuery({ queryKey: ['explore', 'gearItem', id], queryFn: () => exploreApi.gearItem(id), enabled: isLiveMode });
}
export function useExperiences(category?: ExperienceCategory, limit = 30) {
  return useQuery({
    queryKey: ['explore', 'experiences', category ?? 'all', limit],
    queryFn: () => exploreApi.experiences({ category, limit }),
    enabled: isLiveMode,
    staleTime: LIST_STALE,
  });
}
export function useExperience(id: string) {
  return useQuery({ queryKey: ['explore', 'experience', id], queryFn: () => exploreApi.experience(id), enabled: isLiveMode });
}

/* ───────── Communities ───────── */

export function useCommunities(q?: string) {
  return useQuery({ queryKey: ['communities', 'list', q ?? ''], queryFn: () => communitiesApi.list({ q: q || undefined, limit: 30 }), enabled: isLiveMode, staleTime: 30_000 });
}
export function useMyCommunities() {
  return useQuery({ queryKey: ['communities', 'mine'], queryFn: () => communitiesApi.mine({ limit: 50 }), enabled: isLiveMode, staleTime: 30_000 });
}
export function useCommunity(ref: string) {
  return useQuery({ queryKey: ['community', ref], queryFn: () => communitiesApi.get(ref), enabled: isLiveMode });
}
export function useCommunityPosts(ref: string, enabled = true) {
  const q = useQuery({ queryKey: ['community', ref, 'posts'], queryFn: () => communitiesApi.posts(ref, { limit: 30 }), enabled: isLiveMode && enabled });
  const posts = useMemo(() => mapPosts(q.data?.items ?? []), [q.data]);
  return { posts, isLoading: q.isLoading, isError: q.isError, refetch: q.refetch };
}

export function useCommunityMembership(ref: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['community', ref] });
    void qc.invalidateQueries({ queryKey: ['communities'] });
  };
  const join = useMutation({ mutationFn: () => communitiesApi.join(ref), onSuccess: refresh });
  const leave = useMutation({ mutationFn: () => communitiesApi.leave(ref), onSuccess: refresh });
  return { join, leave };
}

export function useCreateCommunity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: communitiesApi.create,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['communities'] }),
  });
}

/* ───────── Events (sponsored challenges and rides) ───────── */

export function useSponsoredEvents() {
  return useQuery({ queryKey: ['events', 'list'], queryFn: () => sponsoredEventsApi.list({ limit: 30 }), enabled: isLiveMode, staleTime: 30_000 });
}
export function useSponsoredEvent(id: string) {
  return useQuery({ queryKey: ['event', id], queryFn: () => sponsoredEventsApi.get(id), enabled: isLiveMode });
}
export function useEventParticipation(id: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['event', id] });
    void qc.invalidateQueries({ queryKey: ['events'] });
  };
  const join = useMutation({ mutationFn: () => sponsoredEventsApi.join(id), onSuccess: refresh });
  const leave = useMutation({ mutationFn: () => sponsoredEventsApi.leave(id), onSuccess: refresh });
  return { join, leave };
}
