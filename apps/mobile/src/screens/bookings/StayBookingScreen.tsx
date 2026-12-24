import React, { useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, EmptyState, Header, LoadingState, RangeCalendar, Screen, Stepper, SummaryRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useStay } from '../../hooks/explore';
import { useCreateBooking, useStayAvailability } from '../../hooks/bookings';
import type { ScreenProps } from '../../navigation/types';
import { newIdempotencyKey } from '../../services/http/payments';
import { useAuthStore } from '../../stores/authStore';
import { errorMessage } from '../../stores/socialStore';
import { useTheme } from '../../theme';
import { addDays, clamp, createAttemptKeys, type DateRange, formatDay, maxGuestsFor, nightsBetween, nightsLabel, pickRangeDay, stayTotalMinor, todayIst } from '../../utils/booking';
import { formatMoney } from '../../utils/money';
import { ContactFields, contactErrors, type ContactValues, Section } from './shared';

/** Choose dates, rooms and guests, check live availability, then hold the rooms and pay. */
export function StayBookingScreen({ route, navigation }: ScreenProps<'BookStay'>) {
  const t = useTheme();
  const q = useStay(route.params.id);
  const s = q.data;
  const meName = useAuthStore((st) => st.me.name);
  const mePhone = useAuthStore((st) => st.account?.phone ?? '');
  const [today] = useState(() => todayIst());
  const [range, setRange] = useState<DateRange>({ checkIn: null, checkOut: null });
  const [rooms, setRooms] = useState(1);
  const [guests, setGuests] = useState(1);
  const [contact, setContact] = useState<ContactValues>({ name: meName ?? '', phone: mePhone, note: '' });
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keys] = useState(() => createAttemptKeys(newIdempotencyKey));
  const create = useCreateBooking();
  const avail = useStayAvailability(route.params.id, range.checkIn, range.checkOut);

  if (!isLiveMode) {
    return (
      <Screen>
        <Header title="Book stay" />
        <EmptyState icon="bed-outline" title="Booking needs the live app" message="Stays can be booked only when the app is connected to the server." />
      </Screen>
    );
  }
  if (q.isLoading) {
    return (
      <Screen>
        <Header title="Book stay" />
        <LoadingState />
      </Screen>
    );
  }
  if (!s || !s.bookable) {
    return (
      <Screen>
        <Header title="Book stay" />
        <EmptyState icon="bed-outline" title="This stay can't be booked" message="It may be a sample listing, or the host has paused bookings." action="Back" onAction={() => navigation.goBack()} />
      </Screen>
    );
  }

  const a = avail.data;
  const nights = range.checkIn && range.checkOut ? nightsBetween(range.checkIn, range.checkOut) : 0;
  const maxRooms = Math.max(1, s.units);
  const maxGuests = maxGuestsFor(rooms, s.maxGuestsPerUnit);
  const pricePerNight = a?.pricePerNightMinor ?? s.priceFromMinor;
  const currency = a?.currency ?? s.currency;
  const total = stayTotalMinor(pricePerNight, rooms, nights);
  const notEnough = !!a && a.roomsLeft < rooms;
  const datesReady = nights > 0;
  const canContinue = datesReady && !!a && !notEnough && !avail.isFetching;

  const setRoomCount = (r: number) => {
    setRooms(r);
    setGuests((g) => clamp(g, 1, maxGuestsFor(r, s.maxGuestsPerUnit)));
  };

  const submit = () => {
    setError(null);
    if (contactErrors(contact).length > 0) {
      setShowErrors(true);
      return;
    }
    if (!range.checkIn || !range.checkOut) return;
    const input = {
      kind: 'stay' as const,
      listingId: s.id,
      checkIn: range.checkIn,
      checkOut: range.checkOut,
      rooms,
      guests,
      contactName: contact.name.trim(),
      contactPhone: contact.phone.trim(),
      note: contact.note.trim(),
    };
    create.mutate(
      { input, key: keys.keyFor(input) },
      {
        onSuccess: (res) => {
          keys.reset();
          if (res.booking.status === 'pendingPayment') {
            navigation.replace('BookingPayment', { bookingId: res.booking.id, orderId: res.payment.orderId, testMode: res.payment.testMode });
          } else {
            navigation.replace('BookingConfirmation', { bookingId: res.booking.id });
          }
        },
        onError: (e) => {
          setError(errorMessage(e, 'The booking could not be made. Please try again.'));
          void avail.refetch();
        },
      },
    );
  };

  return (
    <Screen
      scroll
      keyboard
      padded
      footer={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View style={{ flex: 1 }}>
            <Text variant="h3" tabular numberOfLines={1}>
              {datesReady ? formatMoney(total, { currency }) : formatMoney(s.priceFromMinor, { currency: s.currency })}
              {datesReady ? null : <Text variant="bodySm" color="textSecondary">{' / night'}</Text>}
            </Text>
            <Text variant="caption" color="textMuted" numberOfLines={1}>
              {datesReady ? `${nightsLabel(nights)} · ${rooms} room${rooms === 1 ? '' : 's'} · ${guests} guest${guests === 1 ? '' : 's'}` : 'Choose your dates'}
            </Text>
          </View>
          <Button label="Continue to payment" onPress={submit} loading={create.isPending} disabled={!canContinue} />
        </View>
      }
    >
      <Header title="Book stay" subtitle={s.name} />

      <Section title="Dates">
        <Card>
          <RangeCalendar checkIn={range.checkIn} checkOut={range.checkOut} minDate={today} maxDate={addDays(today, 365)} onPick={(day) => setRange((r) => pickRangeDay(r, day))} />
          <View style={{ flexDirection: 'row', gap: t.spacing.md, marginTop: t.spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text variant="caption" color="textMuted">
                Check-in · from {s.checkInTime}
              </Text>
              <Text variant="bodyMedium">{range.checkIn ? formatDay(range.checkIn) : 'Select a day'}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="caption" color="textMuted">
                Check-out · by {s.checkOutTime}
              </Text>
              <Text variant="bodyMedium">{range.checkOut ? formatDay(range.checkOut) : range.checkIn ? 'Select a later day' : '—'}</Text>
            </View>
          </View>
        </Card>
      </Section>

      <Section title="Rooms & guests">
        <Card>
          <Stepper label="Rooms" hint={`This property has ${s.units} room${s.units === 1 ? '' : 's'}`} value={rooms} min={1} max={maxRooms} onChange={setRoomCount} />
          <Stepper label="Guests" hint={`Up to ${s.maxGuestsPerUnit} per room`} value={guests} min={1} max={maxGuests} onChange={setGuests} />
        </Card>
      </Section>

      {datesReady ? (
        <Section title="Availability">
          {avail.isLoading ? (
            <Card>
              <Text variant="bodySm" color="textMuted">
                Checking rooms for these dates…
              </Text>
            </Card>
          ) : avail.isError ? (
            <Banner tone="danger" text={errorMessage(avail.error, "Couldn't check availability.")} action="Try again" onAction={() => void avail.refetch()} />
          ) : a ? (
            <Card>
              <SummaryRow label="Rooms free" value={a.roomsLeft === 0 ? 'None' : `${a.roomsLeft} of ${a.totalRooms}`} tone={a.roomsLeft === 0 ? 'danger' : 'success'} />
              <SummaryRow label={`${formatMoney(a.pricePerNightMinor, { currency: a.currency })} × ${rooms} room${rooms === 1 ? '' : 's'} × ${nightsLabel(a.nights)}`} value={formatMoney(total, { currency })} />
              <SummaryRow label="Total" value={formatMoney(total, { currency })} strong />
              {notEnough ? (
                <Banner
                  tone="warning"
                  style={{ marginTop: t.spacing.sm }}
                  text={a.roomsLeft === 0 ? 'No rooms are free for these dates. Try other dates.' : `Only ${a.roomsLeft} room${a.roomsLeft === 1 ? ' is' : 's are'} free for these dates. Choose fewer rooms.`}
                />
              ) : null}
            </Card>
          ) : null}
        </Section>
      ) : null}

      <Section title="Contact">
        <ContactFields value={contact} onChange={setContact} showErrors={showErrors} />
      </Section>

      <Banner
        tone="info"
        icon="time-outline"
        style={{ marginTop: t.spacing.xl }}
        text="Continuing holds the rooms for about 15 minutes while you pay. Free cancellation with a full refund until 24 hours before check-in."
      />
      {error ? <Banner tone="danger" text={error} style={{ marginTop: t.spacing.md }} /> : null}
    </Screen>
  );
}
