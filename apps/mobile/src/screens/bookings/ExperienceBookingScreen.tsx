import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, Chip, ChipRow, EmptyState, Header, LoadingState, PressableScale, Screen, Stepper, SummaryRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useCreateBooking, useExperienceSlots } from '../../hooks/bookings';
import { useExperience } from '../../hooks/explore';
import type { ScreenProps } from '../../navigation/types';
import { newIdempotencyKey } from '../../services/http/payments';
import { useAuthStore } from '../../stores/authStore';
import { errorMessage } from '../../stores/socialStore';
import { useTheme } from '../../theme';
import { clamp, createAttemptKeys, experienceTotalMinor, formatDay, slotsByDate } from '../../utils/booking';
import { formatMoney } from '../../utils/money';
import { ContactFields, contactErrors, type ContactValues, Section } from './shared';

/** The server caps one booking at 50 people. */
const MAX_PEOPLE = 50;

/** Pick a date and time slot, the number of people, then hold the seats and pay. */
export function ExperienceBookingScreen({ route, navigation }: ScreenProps<'BookExperience'>) {
  const t = useTheme();
  const q = useExperience(route.params.id);
  const e = q.data;
  const slotsQ = useExperienceSlots(route.params.id);
  const meName = useAuthStore((st) => st.me.name);
  const mePhone = useAuthStore((st) => st.account?.phone ?? '');
  const [day, setDay] = useState<string | undefined>(route.params.date);
  const [time, setTime] = useState<string | undefined>(route.params.time);
  const [people, setPeople] = useState(1);
  const [contact, setContact] = useState<ContactValues>({ name: meName ?? '', phone: mePhone, note: '' });
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keys] = useState(() => createAttemptKeys(newIdempotencyKey));
  const create = useCreateBooking();
  const days = useMemo(() => slotsByDate(slotsQ.data?.slots ?? []), [slotsQ.data]);

  if (!isLiveMode) {
    return (
      <Screen>
        <Header title="Book experience" />
        <EmptyState icon="trail-sign-outline" title="Booking needs the live app" message="Experiences can be booked only when the app is connected to the server." />
      </Screen>
    );
  }
  if (q.isLoading || slotsQ.isLoading) {
    return (
      <Screen>
        <Header title="Book experience" />
        <LoadingState />
      </Screen>
    );
  }
  if (!e || !e.bookable) {
    return (
      <Screen>
        <Header title="Book experience" />
        <EmptyState icon="trail-sign-outline" title="This experience can't be booked" message="It may be a sample listing, or the operator has paused bookings." action="Back" onAction={() => navigation.goBack()} />
      </Screen>
    );
  }

  const selectedDay = days.find((d) => d.date === day) ?? days.find((d) => d.seatsLeft > 0) ?? days[0];
  const slot = selectedDay?.slots.find((s) => s.time === time && s.seatsLeft > 0);
  const maxPeople = slot ? Math.min(slot.seatsLeft, MAX_PEOPLE) : MAX_PEOPLE;
  const count = clamp(people, 1, maxPeople);
  const price = slotsQ.data?.priceMinor ?? e.priceMinor;
  const currency = slotsQ.data?.currency ?? e.currency;
  const total = experienceTotalMinor(price, count);

  const submit = () => {
    setError(null);
    if (contactErrors(contact).length > 0) {
      setShowErrors(true);
      return;
    }
    if (!selectedDay || !slot) return;
    const input = {
      kind: 'experience' as const,
      listingId: e.id,
      date: selectedDay.date,
      time: slot.time,
      people: count,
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
        onError: (err) => {
          setError(errorMessage(err, 'The booking could not be made. Please try again.'));
          void slotsQ.refetch();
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
              {formatMoney(slot ? total : price, { currency })}
              {slot ? null : <Text variant="bodySm" color="textSecondary">{' / person'}</Text>}
            </Text>
            <Text variant="caption" color="textMuted" numberOfLines={1}>
              {slot && selectedDay ? `${formatDay(selectedDay.date)}, ${slot.time} · ${count} ${count === 1 ? 'person' : 'people'}` : 'Choose a time slot'}
            </Text>
          </View>
          <Button label="Continue to payment" onPress={submit} loading={create.isPending} disabled={!slot} />
        </View>
      }
    >
      <Header title="Book experience" subtitle={e.name} />

      <Section title="Date & time">
        {slotsQ.isError ? (
          <Banner tone="danger" text={errorMessage(slotsQ.error, "Couldn't load the time slots.")} action="Try again" onAction={() => void slotsQ.refetch()} />
        ) : days.length === 0 ? (
          <Card>
            <Text variant="bodySm" color="textMuted">
              No upcoming time slots. The operator hasn&apos;t published new dates yet.
            </Text>
          </Card>
        ) : (
          <>
            <ChipRow style={{ marginHorizontal: -t.spacing.lg }}>
              {days.map((d) => (
                <Chip
                  key={d.date}
                  label={d.seatsLeft > 0 ? formatDay(d.date) : `${formatDay(d.date)} · full`}
                  selected={selectedDay?.date === d.date}
                  onPress={() => {
                    setDay(d.date);
                    setTime(undefined);
                  }}
                />
              ))}
            </ChipRow>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm, marginTop: t.spacing.md }}>
              {(selectedDay?.slots ?? []).map((s) => {
                const full = s.seatsLeft <= 0;
                const selected = slot?.time === s.time;
                return (
                  <PressableScale
                    key={s.time}
                    onPress={() => setTime(s.time)}
                    disabled={full}
                    accessibilityLabel={`${s.time}, ${full ? 'full' : `${s.seatsLeft} seats left`}`}
                    accessibilityState={{ disabled: full, selected }}
                    style={{
                      minWidth: 96,
                      minHeight: 56,
                      paddingVertical: t.spacing.sm + 2,
                      paddingHorizontal: t.spacing.md,
                      borderRadius: t.radius.md,
                      borderWidth: 1.5,
                      borderColor: selected ? t.colors.accent : t.colors.border,
                      backgroundColor: selected ? t.colors.accentSoft : t.colors.surface,
                      opacity: full ? 0.5 : 1,
                    }}
                  >
                    <Text variant="title" color={full ? 'textMuted' : 'text'}>
                      {s.time}
                    </Text>
                    <Text variant="caption" color={full ? 'danger' : s.seatsLeft <= 3 ? 'warning' : 'textSecondary'}>
                      {full ? 'Full' : `${s.seatsLeft} left`}
                    </Text>
                  </PressableScale>
                );
              })}
            </View>
          </>
        )}
      </Section>

      <Section title="People">
        <Card>
          <Stepper label="People" hint={slot ? `${slot.seatsLeft} seat${slot.seatsLeft === 1 ? '' : 's'} left in this slot` : `Up to ${e.capacity} per slot`} value={count} min={1} max={maxPeople} onChange={setPeople} />
          {slot ? (
            <>
              <SummaryRow label={`${formatMoney(price, { currency })} × ${count}`} value={formatMoney(total, { currency })} />
              <SummaryRow label="Total" value={formatMoney(total, { currency })} strong />
            </>
          ) : null}
        </Card>
      </Section>

      <Section title="Contact">
        <ContactFields value={contact} onChange={setContact} showErrors={showErrors} noteLabel="Note for the operator (optional)" />
      </Section>

      <Banner
        tone="info"
        icon="time-outline"
        style={{ marginTop: t.spacing.xl }}
        text="Continuing holds your seats for about 15 minutes while you pay. Free cancellation with a full refund until 24 hours before the start."
      />
      {error ? <Banner tone="danger" text={error} style={{ marginTop: t.spacing.md }} /> : null}
    </Screen>
  );
}
