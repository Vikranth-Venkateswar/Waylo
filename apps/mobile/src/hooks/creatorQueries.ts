/**
 * Data hooks for the creator screens (hub, wallet, ledger, KYC, payouts).
 * Live mode only: in demo mode every query is disabled and returns nothing,
 * because balances, earnings and payouts are never invented on the device.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isLiveMode } from '../config/runtime';
import { creatorApi, type KycSubmission, type LedgerSource } from '../services/http/creator';

export const creatorKeys = {
  status: ['creator', 'status'] as const,
  wallet: ['creator', 'wallet'] as const,
  ledger: (source?: LedgerSource) => ['creator', 'ledger', source ?? 'all'] as const,
  payouts: ['creator', 'payouts'] as const,
};

export function useCreatorStatus() {
  return useQuery({ queryKey: creatorKeys.status, queryFn: creatorApi.me, enabled: isLiveMode });
}

export function useWallet() {
  return useQuery({ queryKey: creatorKeys.wallet, queryFn: creatorApi.wallet, enabled: isLiveMode, staleTime: 5_000 });
}

export function useLedger(source?: LedgerSource) {
  return useInfiniteQuery({
    queryKey: creatorKeys.ledger(source),
    queryFn: ({ pageParam }) => creatorApi.ledger({ source, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: isLiveMode,
  });
}

export function usePayouts() {
  return useInfiniteQuery({
    queryKey: creatorKeys.payouts,
    queryFn: ({ pageParam }) => creatorApi.payouts({ cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: isLiveMode,
  });
}

export function useApplyForMonetisation() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: creatorApi.apply, onSuccess: (status) => qc.setQueryData(creatorKeys.status, status) });
}

/**
 * Submits KYC. The raw PAN / account number exist only in the request: the
 * mutation is given `gcTime: 0` so its variables are dropped as soon as it
 * settles, and only the masked response reaches the cache (by refetch).
 */
export function useSubmitKyc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: KycSubmission) => creatorApi.submitKyc(body),
    gcTime: 0,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: creatorKeys.status });
      void qc.invalidateQueries({ queryKey: creatorKeys.wallet });
    },
  });
}

function useRefreshMoney() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: creatorKeys.wallet });
    void qc.invalidateQueries({ queryKey: creatorKeys.payouts });
    void qc.invalidateQueries({ queryKey: ['creator', 'ledger'] });
  };
}

export function useRequestPayout() {
  const refresh = useRefreshMoney();
  // Refresh on failure too: the server's view (balance, open payout) is what matters.
  return useMutation({ mutationFn: (amountMinor: number) => creatorApi.requestPayout(amountMinor), onSettled: refresh });
}

export function useCancelPayout() {
  const refresh = useRefreshMoney();
  return useMutation({ mutationFn: (id: string) => creatorApi.cancelPayout(id), onSettled: refresh });
}
