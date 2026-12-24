import React from 'react';
import { View } from 'react-native';
import { Banner, Button, EmptyState, Header, Icon, LoadingState, Screen, Text, type IconName } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useBooking } from '../../hooks/bookings';
import type { ScreenProps } from '../../navigation/types';
import type { BookingDto } from '../../services/http/marketplace';
import { useTheme, type ThemeColors } from '../../theme';
import { errorMessage } from '../../stores/socialStore';
import { holdMinutesLeft } from '../../utils/booking';
import { BookingFacts, HostContact } from './shared';

function outcome(b: BookingDto): { icon: IconName; fg: keyof ThemeColors; bg: keyof ThemeColors; title: string; text: string } {
  switch (b.status) {
    case 'confirmed':
    case 'completed':
      return { icon: 'checkmark-circle', fg: 'success', bg: 'successSoft', title: 'Booking confirmed', text: `Your reference is ${b.code}. The host has been told you're coming.` };
    case 'pendingPayment':
      return { icon: 'hourglass-outline', fg: 'warning', bg: 'warningSoft', title: 'Waiting for the payment', text: 'The booking is confirmed as soon as the server confirms your payment. This page updates by itself.' };
    case 'expired':
      return { icon: 'time-outline', fg: 'textMuted', bg: 'surfaceAlt', title: 'The hold ran out', text: 'The booking was not paid in time, so nothing was booked or charged.' };
    default:
      return b.cancelledBy === 'guest'
        ? { icon: 'close-circle', fg: 'textMuted', bg: 'surfaceAlt', title: 'Booking cancelled', text: b.refundMinor > 0 ? 'Your payment is being refunded in full.' : 'Nothing was charged.' }
        : { icon: 'alert-circle', fg: 'danger', bg: 'dangerSoft', title: "The payment didn't go through", text: b.cancelReason ?? 'The booking was not made. You can try again.' };
  }
}

/** Result of the payment step: confirmed, failed or still waiting (polled). */
export function BookingConfirmationScreen({ route, navigation }: ScreenProps<'BookingConfirmation'>) {
  const t = useTheme();
  const q = useBooking(route.params.bookingId, { pollWhilePending: true });
  const b = q.data;

  if (!isLiveMode || !b) {
    return (
      <Screen>
        <Header title="Booking" />
        {!isLiveMode ? (
          <EmptyState icon="calendar-outline" title="Bookings need the live app" message="Stays, experiences and gear orders are available only when the app is connected to the server." />
        ) : q.isLoading ? (
          <LoadingState />
        ) : (
          <EmptyState icon="cloud-offline-outline" title="Couldn't load this booking" message={errorMessage(q.error, 'Check your connection and try again.')} action="Retry" onAction={() => void q.refetch()} />
        )}
      </Screen>
    );
  }

  const o = outcome(b);
  const ok = b.status === 'confirmed' || b.status === 'completed';
  const failed = b.status === 'cancelled' && b.cancelledBy !== 'guest';
  const canResume = b.status === 'pendingPayment' && !!b.paymentOrderId && (holdMinutesLeft(b.holdExpiresAt) ?? 0) > 0;
  const openListing = () => {
    if (!b.listing.id) return navigation.navigate('MyBookings', { tab: 'upcoming' });
    return b.kind === 'stay' ? navigation.replace('BookStay', { id: b.listing.id }) : navigation.replace('BookExperience', { id: b.listing.id });
  };

  return (
    <Screen scroll padded>
      <Header title={ok ? 'Confirmed' : 'Booking'} close onBack={() => navigation.goBack()} />
      <View style={{ alignItems: 'center', paddingTop: t.spacing.lg, paddingBottom: t.spacing.xl }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.colors[o.bg], alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={o.icon} size={38} color={o.fg} />
        </View>
        <Text variant="h2" align="center" style={{ marginTop: t.spacing.md }}>
          {o.title}
        </Text>
        <Text variant="body" color="textSecondary" align="center" style={{ marginTop: t.spacing.sm, paddingHorizontal: t.spacing.sm }}>
          {o.text}
        </Text>
      </View>

      <Text variant="title" numberOfLines={2} style={{ marginBottom: t.spacing.sm }}>
        {b.listing.name}
      </Text>
      <BookingFacts b={b} />

      {ok && b.partner ? (
        <View style={{ marginTop: t.spacing.lg }}>
          <HostContact name={b.partner.name} phone={b.partner.phone} email={b.partner.email} />
        </View>
      ) : null}
      {ok && b.freeCancellation ? <Banner tone="info" style={{ marginTop: t.spacing.md }} text="Free cancellation with a full refund until 24 hours before the start. Cancel from My bookings." /> : null}

      <View style={{ gap: t.spacing.md, marginTop: t.spacing.xl }}>
        {canResume ? <Button label="Back to payment" onPress={() => navigation.replace('BookingPayment', { bookingId: b.id, orderId: b.paymentOrderId! })} full size="lg" /> : null}
        {failed || b.status === 'expired' ? <Button label="Try again" icon="refresh" onPress={openListing} full size="lg" /> : null}
        {ok ? <Button label="View booking" onPress={() => navigation.replace('BookingDetail', { bookingId: b.id })} full size="lg" /> : null}
        <Button label="My bookings" icon="calendar-outline" variant="outline" onPress={() => navigation.navigate('MyBookings', { tab: ok ? 'upcoming' : 'past' })} full />
      </View>
    </Screen>
  );
}
