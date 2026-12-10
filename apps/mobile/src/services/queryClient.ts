import { QueryClient } from '@tanstack/react-query';
import { isLiveMode } from '../config/runtime';

/** Shared so stores and the tracking engine can refresh cached server data. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: isLiveMode
      ? { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false }
      : // Demo data never goes stale.
        { staleTime: Infinity, retry: false, refetchOnWindowFocus: false },
  },
});
