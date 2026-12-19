/**
 * Bookings (stays, experiences) and gear orders. Live mode only: in demo mode
 * every query stays disabled and nothing is ever bookable.
 *
 * Query keys: ['availability', stayId, checkIn, checkOut], ['slots', experienceId],
 * ['bookings', when], ['booking', id], ['gearOrders'], ['gearOrder', id].
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { isLiveMode } from '../config/runtime';
import { type BookingDto, type CreateBookingInput, type CreateGearOrderInput, type GearOrderDto, marketplaceApi } from '../services/http/marketplace';
import { paymentsApi } from '../services/http/payments';

export function useStayAvailability(stayId: string, checkIn: string | null, checkOut: string | null) {
  return useQuery({
    queryKey: ['availability', stayId, checkIn, checkOut],
    queryFn: () => marketplaceApi.stayAvailability(stayId, checkIn!, checkOut!),
    enabled: isLiveMode && !!checkIn && !!checkOut,
    staleTime: 15_000,
    retry: false,
  });
}

export function useExperienceSlots(experienceId: string) {
  return useQuery({ queryKey: ['slots', experienceId], queryFn: () => marketplaceApi.experienceSlots(experienceId), enabled: isLiveMode, staleTime: 15_000 });
}

/** A booking; polls while a payment is still being confirmed. */
export function useBooking(id: string, opts: { pollWhilePending?: boolean } = {}) {
  return useQuery({
    queryKey: ['booking', id],
    queryFn: () => marketplaceApi.booking(id),
    enabled: isLiveMode && !!id,
    refetchInterval: (q) => (opts.pollWhilePending && q.state.data?.status === 'pendingPayment' ? 4_000 : false),
  });
}

export function useGearOrder(id: string) {
  return useQuery({ queryKey: ['gearOrder', id], queryFn: () => marketplaceApi.gearOrder(id), enabled: isLiveMode && !!id });
}

export function useMyBookings(when: 'upcoming' | 'past', enabled = true) {
  const q = useInfiniteQuery({
    queryKey: ['bookings', when],
    queryFn: ({ pageParam }) => marketplaceApi.myBookings({ when, cursor: pageParam, limit: 20 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: isLiveMode && enabled,
  });
  const items = useMemo<BookingDto[]>(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  return { ...q, items };
}

export function useMyGearOrders(enabled = true) {
  const q = useInfiniteQuery({
    queryKey: ['gearOrders'],
    queryFn: ({ pageParam }) => marketplaceApi.myGearOrders({ cursor: pageParam, limit: 20 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: isLiveMode && enabled,
  });
  const items = useMemo<GearOrderDto[]>(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  return { ...q, items };
}

/** Refreshes everything a booking change can affect (lists, availability, slots). */
function useBookingRefresh() {
  const qc = useQueryClient();
  return (b?: BookingDto) => {
    if (b) qc.setQueryData(['booking', b.id], b);
    void qc.invalidateQueries({ queryKey: ['bookings'] });
    void qc.invalidateQueries({ queryKey: ['availability'] });
    void qc.invalidateQueries({ queryKey: ['slots'] });
  };
}

export function useCreateBooking() {
  const refresh = useBookingRefresh();
  return useMutation({
    mutationFn: ({ input, key }: { input: CreateBookingInput; key: string }) => marketplaceApi.createBooking(input, key),
    onSuccess: (res) => refresh(res.booking),
  });
}

export function useCancelBooking() {
  const refresh = useBookingRefresh();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason?: string }) => marketplaceApi.cancelBooking(id, reason), onSuccess: (b) => refresh(b) });
}

/**
 * Development payment provider only: stands in for the gateway. The server
 * confirms (or fails) the booking itself; the app then re-reads the booking.
 */
export function useMockPayment() {
  const qc = useQueryClient();
  const refresh = useBookingRefresh();
  return useMutation({
    mutationFn: async ({ orderId, bookingId, outcome }: { orderId: string; bookingId: string; outcome: 'paid' | 'failed' }) => {
      await paymentsApi.mockComplete(orderId, outcome);
      return marketplaceApi.booking(bookingId);
    },
    onSuccess: (b) => {
      refresh(b);
      void qc.invalidateQueries({ queryKey: ['payments'] });
    },
  });
}

function useOrderRefresh() {
  const qc = useQueryClient();
  return (o?: GearOrderDto) => {
    if (o) qc.setQueryData(['gearOrder', o.id], o);
    void qc.invalidateQueries({ queryKey: ['gearOrders'] });
    // Stock changed.
    void qc.invalidateQueries({ queryKey: ['explore', 'gearItem'] });
    void qc.invalidateQueries({ queryKey: ['explore', 'gear'] });
  };
}

export function usePlaceGearOrder() {
  const refresh = useOrderRefresh();
  return useMutation({
    mutationFn: ({ input, key }: { input: CreateGearOrderInput; key: string }) => marketplaceApi.placeGearOrder(input, key),
    onSuccess: (o) => refresh(o),
  });
}

export function useCancelGearOrder() {
  const refresh = useOrderRefresh();
  return useMutation({ mutationFn: ({ id, reason }: { id: string; reason?: string }) => marketplaceApi.cancelGearOrder(id, reason), onSuccess: (o) => refresh(o) });
}
