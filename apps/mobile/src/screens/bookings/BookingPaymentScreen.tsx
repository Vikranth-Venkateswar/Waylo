import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, ConfirmDialog, EmptyState, Header, LoadingState, Screen, SummaryRow, Text, usePaymentsConfig } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useBooking, useCancelBooking, useMockPayment } from '../../hooks/bookings';
import type { ScreenProps } from '../../navigation/types';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatDateRange, holdMinutesLeft, istClock, nightsLabel } from '../../utils/booking';
import { formatMoney } from '../../utils/money';
import { useNow } from './shared';

/**
 * The payment step for a held booking. This build has no payment gateway: with
 * the server's development provider (`testMode`) it offers a clearly labelled
 * test payment; otherwise it says online payment isn't available. Whether the
 * booking is confirmed is always read back from the server.
 */
export function BookingPaymentScreen({ route, navigation }: ScreenProps<'BookingPayment'>) {
  const t = useTheme();
  const { bookingId, orderId } = route.params;
  const q = useBooking(bookingId);
  const b = q.data;
  const { config, isLoading: configLoading } = usePaymentsConfig();
  const testMode = route.params.testMode ?? config?.testMode ?? false;
  const pay = useMockPayment();
  const cancel = useCancelBooking();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const now = useNow(15_000);

  // Paid, failed or released elsewhere (another device, a webhook, the hold ran out): show the outcome.
  const settled = !!b && b.status !== 'pendingPayment';
  useEffect(() => {
    if (settled) navigation.replace('BookingConfirmation', { bookingId });
  }, [settled, navigation, bookingId]);

  if (!isLiveMode) {
    return (
      <Screen>
        <Header title="Payment" />
        <EmptyState icon="card-outline" title="Payments need the live app" message="Bookings and payments are available only when the app is connected to the server." />
      </Screen>
    );
  }
  if (q.isLoading || !b || (route.params.testMode === undefined && configLoading)) {
    return (
      <Screen>
        <Header title="Payment" />
        {q.isError ? <EmptyState icon="cloud-offline-outline" title="Couldn't load this booking" message={errorMessage(q.error, 'Check your connection and try again.')} action="Retry" onAction={() => void q.refetch()} /> : <LoadingState />}
      </Screen>
    );
  }

  const minutes = holdMinutesLeft(b.holdExpiresAt, now);
  const expired = minutes === 0;
  const amount = formatMoney(b.amountMinor, { currency: b.currency });
  const busy = pay.isPending || cancel.isPending;

  const complete = (outcome: 'paid' | 'failed') =>
    pay.mutate(
      { orderId, bookingId, outcome },
      {
        // A settled booking moves on through the effect above; one still awaiting the server's confirmation shows it there too.
        onSuccess: (latest) => {
          if (latest.status === 'pendingPayment') navigation.replace('BookingConfirmation', { bookingId });
        },
        onError: (e) => toast(errorMessage(e, 'The payment could not be completed. Try again.'), 'danger'),
      },
    );

  return (
    <Screen scroll padded>
      <Header title="Payment" subtitle={`Booking ${b.code}`} />

      <Card style={{ marginTop: t.spacing.md }}>
        <Text variant="title" numberOfLines={2}>
          {b.listing.name}
        </Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
          {b.kind === 'stay' ? `${formatDateRange(b.startDate, b.endDate)} · ${nightsLabel(b.nights)}` : `${formatDateRange(b.startDate, null)}${b.startTime ? `, ${b.startTime}` : ''}`}
        </Text>
        <View style={{ marginTop: t.spacing.md }}>
          {b.kind === 'stay' ? (
            <SummaryRow label={`${formatMoney(b.unitPriceMinor, { currency: b.currency })} × ${b.rooms} room${b.rooms === 1 ? '' : 's'} × ${nightsLabel(b.nights)}`} value={amount} />
          ) : (
            <SummaryRow label={`${formatMoney(b.unitPriceMinor, { currency: b.currency })} × ${b.guests} ${b.guests === 1 ? 'person' : 'people'}`} value={amount} />
          )}
          <SummaryRow label="Total" value={amount} strong />
        </View>
      </Card>

      {b.holdExpiresAt ? (
        <Banner
          tone={expired ? 'danger' : 'warning'}
          icon="time-outline"
          style={{ marginTop: t.spacing.md }}
          text={
            expired
              ? 'The hold on this booking has run out. If you pay now it is confirmed only if the place is still free; otherwise you are refunded in full.'
              : `${b.kind === 'stay' ? 'Rooms' : 'Seats'} held until ${istClock(b.holdExpiresAt)} (about ${minutes} min). You can leave and finish from My bookings.`
          }
        />
      ) : null}

      {testMode ? (
        <View style={{ marginTop: t.spacing.xl, gap: t.spacing.md }}>
          <Banner tone="warning" icon="flask-outline" title="Test payment (no real money)" text="This server uses the development payment provider. Nothing is charged. The server confirms the booking just as it would after a real payment." />
          <Button label={`Pay ${amount} (test)`} onPress={() => complete('paid')} loading={pay.isPending && pay.variables?.outcome === 'paid'} disabled={busy} full size="lg" />
          <Button label="Simulate failure" variant="outline" onPress={() => complete('failed')} loading={pay.isPending && pay.variables?.outcome === 'failed'} disabled={busy} full />
        </View>
      ) : (
        <View style={{ marginTop: t.spacing.xl, gap: t.spacing.md }}>
          <Banner
            tone="info"
            icon="card-outline"
            title="Online payment isn't available in this version yet"
            text="Nothing was charged and this booking is not confirmed. The hold is released automatically, or you can cancel it now."
          />
        </View>
      )}

      <Button label="Cancel booking" variant="ghost" onPress={() => setConfirmCancel(true)} disabled={busy} full style={{ marginTop: t.spacing.md }} />

      <ConfirmDialog
        visible={confirmCancel}
        title="Cancel this booking?"
        message={`Nothing has been paid. The ${b.kind === 'stay' ? 'rooms' : 'seats'} will be released for others.`}
        confirmLabel="Cancel booking"
        cancelLabel="Keep"
        danger
        icon="close-circle-outline"
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => {
          setConfirmCancel(false);
          cancel.mutate(
            { id: b.id },
            {
              onSuccess: () => toast('Booking cancelled. Nothing was charged.'),
              onError: (e) => toast(errorMessage(e, 'The booking could not be cancelled.'), 'danger'),
            },
          );
        }}
      />
    </Screen>
  );
}
