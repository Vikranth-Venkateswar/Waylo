import React, { useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { BookingCard, EmptyState, Header, LoadingState, Screen, Tabs } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useMyBookings, useMyGearOrders } from '../../hooks/bookings';
import type { ScreenProps } from '../../navigation/types';
import type { BookingDto, GearOrderDto } from '../../services/http/marketplace';
import { errorMessage } from '../../stores/socialStore';
import { useTheme } from '../../theme';
import { bookingStatusMeta, formatDateRange, formatShortDay, nightsLabel, orderStatusMeta, todayIst } from '../../utils/booking';
import { formatMoney } from '../../utils/money';

type Tab = 'upcoming' | 'past' | 'orders';

const TABS: { value: Tab; label: string }[] = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'orders', label: 'Orders' },
];

const bookingLines = (b: BookingDto) => [
  b.kind === 'stay' ? `${formatDateRange(b.startDate, b.endDate)} · ${nightsLabel(b.nights)}` : `${formatDateRange(b.startDate, null)}${b.startTime ? `, ${b.startTime}` : ''}`,
  `${b.code} · ${b.guests} ${b.kind === 'stay' ? (b.guests === 1 ? 'guest' : 'guests') : b.guests === 1 ? 'person' : 'people'}`,
];

const orderLines = (o: GearOrderDto) => [`${o.quantity} × ${o.product.brand ? `${o.product.brand} · ` : ''}cash on delivery`, `${o.code} · ordered ${formatShortDay(todayIst(new Date(o.createdAt)))}`];

/** The signed-in user's bookings (upcoming / past) and gear orders. */
export function MyBookingsScreen({ route, navigation }: ScreenProps<'MyBookings'>) {
  const t = useTheme();
  const [tab, setTab] = useState<Tab>(route.params?.tab ?? 'upcoming');
  const upcoming = useMyBookings('upcoming', tab === 'upcoming');
  const past = useMyBookings('past', tab === 'past');
  const orders = useMyGearOrders(tab === 'orders');

  if (!isLiveMode) {
    return (
      <Screen>
        <Header title="My bookings" />
        <EmptyState icon="calendar-outline" title="Bookings need the live app" message="Stays, experiences and gear orders are available only when the app is connected to the server." />
      </Screen>
    );
  }

  const list = tab === 'upcoming' ? upcoming : tab === 'past' ? past : orders;
  const footer = list.isFetchingNextPage ? <ActivityIndicator color={t.colors.accent} style={{ marginVertical: 16 }} /> : undefined;
  const refresh = <RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} tintColor={t.colors.accent} colors={[t.colors.accent]} />;
  const empty = list.isError ? (
    <EmptyState icon="cloud-offline-outline" title="Couldn't load" message={errorMessage(list.error, 'Check your connection and try again.')} action="Retry" onAction={() => void list.refetch()} />
  ) : tab === 'orders' ? (
    <EmptyState icon="bag-handle-outline" title="No orders yet" message="Gear you order from Explore shows up here." action="Browse gear" onAction={() => navigation.navigate('Listings', { section: 'gear' })} />
  ) : tab === 'upcoming' ? (
    <EmptyState icon="calendar-outline" title="No upcoming bookings" message="Stays and experiences you book show up here." action="Explore stays" onAction={() => navigation.navigate('Listings', { section: 'stays' })} />
  ) : (
    <EmptyState icon="time-outline" title="No past bookings" message="Completed and cancelled bookings show up here." />
  );

  return (
    <Screen>
      <Header title="My bookings" />
      <Tabs options={TABS} value={tab} onChange={setTab} />
      {list.isLoading ? (
        <LoadingState />
      ) : tab === 'orders' ? (
        <FlatList
          data={orders.items}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, flexGrow: 1 }}
          refreshControl={refresh}
          onEndReached={() => orders.hasNextPage && !orders.isFetchingNextPage && void orders.fetchNextPage()}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={<View style={{ flex: 1, justifyContent: 'center' }}>{empty}</View>}
          ListFooterComponent={footer}
          renderItem={({ item: o }) => (
            <BookingCard
              image={o.product.image}
              icon="bag-handle-outline"
              title={o.product.name}
              lines={orderLines(o)}
              status={orderStatusMeta(o.status)}
              amount={formatMoney(o.amountMinor, { currency: o.currency })}
              onPress={() => navigation.navigate('GearOrderDetail', { orderId: o.id })}
            />
          )}
        />
      ) : (
        <FlatList
          data={(tab === 'upcoming' ? upcoming : past).items}
          keyExtractor={(b) => b.id}
          contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, flexGrow: 1 }}
          refreshControl={refresh}
          onEndReached={() => {
            const l = tab === 'upcoming' ? upcoming : past;
            if (l.hasNextPage && !l.isFetchingNextPage) void l.fetchNextPage();
          }}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={<View style={{ flex: 1, justifyContent: 'center' }}>{empty}</View>}
          ListFooterComponent={footer}
          renderItem={({ item: b }) => (
            <BookingCard
              image={b.listing.image}
              icon={b.kind === 'stay' ? 'bed-outline' : 'trail-sign-outline'}
              title={b.listing.name}
              lines={bookingLines(b)}
              status={bookingStatusMeta(b.status)}
              amount={formatMoney(b.amountMinor, { currency: b.currency })}
              onPress={() => navigation.navigate('BookingDetail', { bookingId: b.id })}
            />
          )}
        />
      )}
    </Screen>
  );
}
