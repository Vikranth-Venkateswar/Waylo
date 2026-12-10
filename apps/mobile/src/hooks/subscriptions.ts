/**
 * Data hooks for creator subscriptions. They only run in live mode: demo mode
 * has no subscribers, revenue or payments, and none are invented.
 */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { isLiveMode } from '../config/runtime';
import { queryClient } from '../services/queryClient';
import { subscriptionsApi } from '../services/http/subscriptions';
import { isMe } from '../stores/authStore';

const flat = <T,>(pages: { items: T[] }[] | undefined): T[] => (pages ?? []).flatMap((p) => p.items);
const nextCursor = (last: { nextCursor: string | null }) => last.nextCursor ?? undefined;

/** A creator's plan and the viewer's own subscription to it (profile, locked posts). */
export function usePlanSummary(creatorId: string | undefined) {
  const enabled = isLiveMode && !!creatorId && !isMe(creatorId);
  const q = useQuery({ queryKey: ['subscriptionPlan', creatorId], queryFn: () => subscriptionsApi.planFor(creatorId!), enabled, staleTime: 30_000 });
  return { summary: q.data, isLoading: enabled && q.isLoading, refetch: q.refetch };
}

/** The signed-in creator's own plan, limits and eligibility. */
export function useOwnPlan(enabled = true) {
  const q = useQuery({ queryKey: ['subscriptions', 'ownPlan'], queryFn: subscriptionsApi.ownPlan, enabled: isLiveMode && enabled, staleTime: 30_000 });
  return { plan: q.data, isLoading: isLiveMode && enabled && q.isLoading, error: q.error, refetch: q.refetch };
}

export function useSubscriberStats(enabled = true) {
  const q = useQuery({ queryKey: ['subscriptions', 'stats'], queryFn: subscriptionsApi.stats, enabled: isLiveMode && enabled });
  return { stats: q.data, isLoading: isLiveMode && enabled && q.isLoading, refetch: q.refetch };
}

export function useSubscribers(status: 'active' | 'cancelling' | 'ended') {
  const q = useInfiniteQuery({
    queryKey: ['subscriptions', 'subscribers', status],
    queryFn: ({ pageParam }) => subscriptionsApi.subscribers({ status, cursor: pageParam, limit: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursor,
    enabled: isLiveMode,
  });
  const subscribers = useMemo(() => flat(q.data?.pages), [q.data]);
  return { subscribers, isLoading: isLiveMode && q.isLoading, error: q.error, hasMore: !!q.hasNextPage, loadMore: () => void q.fetchNextPage(), refetch: q.refetch, isRefetching: q.isRefetching };
}

export function useSubscriptionEarnings() {
  const q = useInfiniteQuery({
    queryKey: ['subscriptions', 'earnings'],
    queryFn: ({ pageParam }) => subscriptionsApi.earnings({ cursor: pageParam, limit: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursor,
    enabled: isLiveMode,
  });
  const entries = useMemo(() => flat(q.data?.pages), [q.data]);
  return { entries, isLoading: isLiveMode && q.isLoading, error: q.error, hasMore: !!q.hasNextPage, loadMore: () => void q.fetchNextPage(), refetch: q.refetch, isRefetching: q.isRefetching };
}

export function useMySubscriptions() {
  const q = useInfiniteQuery({
    queryKey: ['subscriptions', 'mine'],
    queryFn: ({ pageParam }) => subscriptionsApi.mine({ cursor: pageParam, limit: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursor,
    enabled: isLiveMode,
  });
  const subscriptions = useMemo(() => flat(q.data?.pages), [q.data]);
  return { subscriptions, isLoading: isLiveMode && q.isLoading, error: q.error, hasMore: !!q.hasNextPage, loadMore: () => void q.fetchNextPage(), refetch: q.refetch, isRefetching: q.isRefetching };
}

export function useMySubscriptionPayments(enabled = true) {
  const q = useInfiniteQuery({
    queryKey: ['subscriptions', 'payments'],
    queryFn: ({ pageParam }) => subscriptionsApi.myPayments({ cursor: pageParam, limit: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: nextCursor,
    enabled: isLiveMode && enabled,
  });
  const payments = useMemo(() => flat(q.data?.pages), [q.data]);
  return { payments, isLoading: isLiveMode && enabled && q.isLoading, error: q.error, hasMore: !!q.hasNextPage, loadMore: () => void q.fetchNextPage(), refetch: q.refetch, isRefetching: q.isRefetching };
}

/**
 * After anything that may have changed what the viewer can see (subscribed,
 * cancelled, payment settled): re-read the plan, the lists and every cached
 * post, because locked posts unlock (or lock) on the server.
 */
export function refreshSubscriptionData(creatorId?: string) {
  const keys: unknown[][] = [['subscriptions'], ['feed'], ['posts'], ['post'], ['search']];
  if (creatorId) keys.push(['subscriptionPlan', creatorId]);
  else keys.push(['subscriptionPlan']);
  for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
}
