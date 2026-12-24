import React, { useState } from 'react';
import { View } from 'react-native';
import { Badge, Banner, Button, Card, ConfirmDialog, EmptyState, Header, ListingImage, LoadingState, PressableScale, Screen, SummaryRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useBooking, useCancelBooking } from '../../hooks/bookings';
import type { ScreenProps } from '../../navigation/types';
import { isHttpError } from '../../services/http';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { bookingCancelState, bookingStatusMeta, holdMinutesLeft, istClock } from '../../utils/booking';
import { formatMoney } from '../../utils/money';
import { BookingFacts, HostContact, Section, useNow } from './shared';

/** One booking: code, listing, dates, money, host contact and cancellation. */
export function BookingDetailScreen({ route, navigation }: ScreenProps<'BookingDetail'>) {
  const t = useTheme();
  const q = useBooking(route.params.bookingId);
  const b = q.data;
  const cancel = useCancelBooking();
  const [confirm, setConfirm] = useState(false);
  const [closedMessage, setClosedMessage] = useState<string | null>(null);
  const now = useNow();

  if (!isLiveMode || !b) {
    return (
      <Screen>
        <Header title="Booking" />
        {!isLiveMode ? (
          <EmptyState icon="calendar-outline" title="Bookings need the live app" message="Stays, experiences and gear orders are available only when the app is connected to the server." />
        ) : q.isLoading ? <LoadingState /> : <EmptyState icon="cloud-offline-outline" title="Couldn't load this booking" message={errorMessage(q.error, "It may have been removed, or you're offline.")} action="Retry" onAction={() => void q.refetch()} />}
      </Screen>
    );
  }

  const status = bookingStatusMeta(b.status);
  const cancelState = closedMessage ? 'closed' : bookingCancelState(b);
  const holdLeft = holdMinutesLeft(b.holdExpiresAt, now);
  const canPay = b.status === 'pendingPayment' && !!b.paymentOrderId && (holdLeft ?? 0) > 0;
  const money = (m: number) => formatMoney(m, { currency: b.currency });
  const openListing = () => {
    if (!b.listing.id) return;
    if (b.kind === 'stay') navigation.navigate('StayDetail', { id: b.listing.id });
    else navigation.navigate('ExperienceDetail', { id: b.listing.id });
  };

  const doCancel = () => {
    setConfirm(false);
    cancel.mutate(
      { id: b.id },
      {
        onSuccess: (updated) => toast(updated.refundMinor > 0 || b.status === 'confirmed' ? `Booking cancelled. ${money(b.amountMinor)} will be refunded in full.` : 'Booking cancelled. Nothing was charged.', 'success'),
        onError: (e) => {
          if (isHttpError(e) && e.code === 'cancellation_closed') {
            setClosedMessage(e.message);
            void q.refetch();
          } else toast(errorMessage(e, 'The booking could not be cancelled. Try again.'), 'danger');
        },
      },
    );
  };

  return (
    <Screen scroll padded onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Header title={`Booking ${b.code}`} subtitle={b.kind === 'stay' ? 'Stay' : 'Experience'} />

      <PressableScale onPress={openListing} disabled={!b.listing.id} scaleTo={0.985} accessibilityLabel={`Open ${b.listing.name}`} style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'center', marginTop: t.spacing.md }}>
        <ListingImage uri={b.listing.image ?? undefined} width={72} height={72} radius={t.radius.sm} icon={b.kind === 'stay' ? 'bed-outline' : 'trail-sign-outline'} />
        <View style={{ flex: 1 }}>
          <Text variant="title" numberOfLines={2}>
            {b.listing.name}
          </Text>
          {b.listing.locationName || b.listing.city ? (
            <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
              {[b.listing.locationName, b.listing.city].filter(Boolean).join(', ')}
            </Text>
          ) : null}
          <Badge label={status.label} tone={status.tone} style={{ marginTop: t.spacing.sm, alignSelf: 'flex-start' }} />
        </View>
      </PressableScale>

      {b.status === 'pendingPayment' ? (
        <Banner
          tone="warning"
          icon="time-outline"
          style={{ marginTop: t.spacing.lg }}
          title="Not paid yet"
          text={canPay && b.holdExpiresAt ? `Held until ${istClock(b.holdExpiresAt)}. Finish paying to confirm it.` : 'The hold has run out. The booking will expire shortly.'}
        />
      ) : null}
      {b.status === 'cancelled' ? (
        <Banner
          tone="neutral"
          icon="close-circle-outline"
          style={{ marginTop: t.spacing.lg }}
          title={b.cancelledBy === 'partner' ? 'Cancelled by the host' : b.cancelledBy === 'system' ? 'Not completed' : 'You cancelled this booking'}
          text={[b.cancelReason ? (/[.!?]$/.test(b.cancelReason.trim()) ? b.cancelReason.trim() : `${b.cancelReason.trim()}.`) : null, b.refundMinor > 0 ? `${money(b.refundMinor)} refunded to the original payment method.` : null].filter(Boolean).join(' ') || 'Nothing is due.'}
        />
      ) : null}

      <Section title="Details">
        <BookingFacts b={b} />
      </Section>

      <Section title="Contact on this booking">
        <Card>
          <SummaryRow label="Name" value={b.contactName} />
          <SummaryRow label="Phone" value={b.contactPhone} />
          {b.note ? <SummaryRow label="Note" value={b.note} /> : null}
        </Card>
      </Section>

      {b.partner ? (
        <Section title="Host">
          <HostContact name={b.partner.name} phone={b.partner.phone} email={b.partner.email} />
          {b.status === 'pendingPayment' ? (
            <Text variant="caption" color="textMuted" style={{ marginTop: t.spacing.sm }}>
              The host&apos;s phone and email are shown once the booking is confirmed.
            </Text>
          ) : null}
        </Section>
      ) : null}

      <View style={{ gap: t.spacing.md, marginTop: t.spacing.xl }}>
        {canPay ? <Button label={`Pay ${money(b.amountMinor)}`} onPress={() => navigation.navigate('BookingPayment', { bookingId: b.id, orderId: b.paymentOrderId! })} full size="lg" /> : null}
        {cancelState === 'refund' ? (
          <>
            <Text variant="caption" color="textMuted">
              Free cancellation with a full refund until 24 hours before the start.
            </Text>
            <Button label="Cancel booking" variant="dangerSoft" onPress={() => setConfirm(true)} loading={cancel.isPending} full />
          </>
        ) : null}
        {cancelState === 'release' ? <Button label="Cancel booking" variant="dangerSoft" onPress={() => setConfirm(true)} loading={cancel.isPending} full /> : null}
        {cancelState === 'closed' ? (
          <Banner tone="warning" title="Free cancellation has ended" text={closedMessage ?? 'Free cancellation ends 24 hours before the start. Please contact the host to change or cancel this booking.'} />
        ) : null}
      </View>

      <ConfirmDialog
        visible={confirm}
        title="Cancel this booking?"
        message={
          cancelState === 'refund'
            ? `${b.listing.name} will be cancelled and ${money(b.amountMinor)} refunded in full to the original payment method. This can't be undone.`
            : `Nothing has been paid. The ${b.kind === 'stay' ? 'rooms' : 'seats'} will be released for others.`
        }
        confirmLabel="Cancel booking"
        cancelLabel="Keep booking"
        danger
        icon="close-circle-outline"
        onConfirm={doCancel}
        onCancel={() => setConfirm(false)}
      />
    </Screen>
  );
}
