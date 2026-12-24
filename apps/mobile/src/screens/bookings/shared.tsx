import React, { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { Card, Input, ListRow, SummaryRow, Text } from '../../components';
import type { BookingDto } from '../../services/http/marketplace';
import { useTheme } from '../../theme';
import { checkName, checkPhone, formatDay, nightsLabel } from '../../utils/booking';
import { formatMoney } from '../../utils/money';

export interface ContactValues {
  name: string;
  phone: string;
  note: string;
}

/** Contact name, phone and an optional note for the host. */
export function ContactFields({
  value,
  onChange,
  showErrors,
  noteLabel = 'Note for the host (optional)',
}: {
  value: ContactValues;
  onChange: (v: ContactValues) => void;
  showErrors: boolean;
  noteLabel?: string;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.spacing.md }}>
      <Input
        label="Contact name"
        value={value.name}
        onChangeText={(name) => onChange({ ...value, name })}
        autoCapitalize="words"
        autoComplete="name"
        maxLength={80}
        error={showErrors ? checkName(value.name) : undefined}
      />
      <Input
        label="Phone"
        value={value.phone}
        onChangeText={(phone) => onChange({ ...value, phone })}
        keyboardType="phone-pad"
        autoComplete="tel"
        maxLength={20}
        placeholder="+91 98765 43210"
        error={showErrors ? checkPhone(value.phone) : undefined}
      />
      <Input label={noteLabel} value={value.note} onChangeText={(note) => onChange({ ...value, note })} multiline maxLength={500} placeholder="Arrival time, special requests…" />
    </View>
  );
}

export const contactErrors = (c: ContactValues) => [checkName(c.name), checkPhone(c.phone)].filter(Boolean) as string[];

/** Host or seller contact, with tap-to-call / mail. */
export function HostContact({ name, phone, email, label = 'Host' }: { name: string; phone?: string | null; email?: string | null; label?: string }) {
  return (
    <Card padded={false}>
      <ListRow title={name} subtitle={label} icon="business-outline" />
      {phone ? <ListRow title={phone} subtitle="Call" icon="call-outline" onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`)} /> : null}
      {email ? <ListRow title={email} subtitle="Email" icon="mail-outline" onPress={() => void Linking.openURL(`mailto:${email}`)} /> : null}
    </Card>
  );
}

/** Re-renders every 30 s so hold countdowns stay current. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** A small titled block on booking screens. */
export function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: t.spacing.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginBottom: t.spacing.sm }}>
        <Text variant="h3" style={{ flex: 1 }}>
          {title}
        </Text>
        {right}
      </View>
      {children}
    </View>
  );
}

/** Dates, people and money of a booking. */
export function BookingFacts({ b }: { b: BookingDto }) {
  const money = (m: number) => formatMoney(m, { currency: b.currency });
  return (
    <Card>
      {b.kind === 'stay' ? (
        <>
          <SummaryRow label="Check-in" value={`${formatDay(b.startDate, true)}${b.startTime ? `, from ${b.startTime}` : ''}`} />
          {b.endDate ? <SummaryRow label="Check-out" value={`${formatDay(b.endDate, true)}${b.endTime ? `, by ${b.endTime}` : ''}`} /> : null}
          <SummaryRow label="Stay" value={`${nightsLabel(b.nights)} · ${b.rooms} room${b.rooms === 1 ? '' : 's'}`} />
        </>
      ) : (
        <SummaryRow label="Date & time" value={`${formatDay(b.startDate, true)}${b.startTime ? `, ${b.startTime}` : ''}`} />
      )}
      <SummaryRow label={b.kind === 'stay' ? 'Guests' : 'People'} value={String(b.guests)} />
      <SummaryRow label="Amount" value={money(b.amountMinor)} strong />
      {b.refundMinor > 0 ? <SummaryRow label="Refunded" value={money(b.refundMinor)} tone="success" /> : null}
    </Card>
  );
}
