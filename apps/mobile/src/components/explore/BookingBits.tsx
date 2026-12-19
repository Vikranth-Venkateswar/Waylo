import React, { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme';
import { monthGrid, monthOf, monthTitle, shiftMonth, type Tone } from '../../utils/booking';
import { Button, IconButton, PressableScale } from '../ui/Buttons';
import { Badge } from '../ui/Controls';
import { Icon, type IconName } from '../ui/Icon';
import { Text } from '../ui/Text';
import { ListingImage } from './ExploreBits';

/** Bottom price bar with a working Book / Buy action (real partner listings in live mode). */
export function BookBar({
  price,
  priceSuffix,
  note,
  actionLabel,
  onPress,
  disabled,
}: {
  price: string;
  priceSuffix?: string;
  note?: string;
  actionLabel: string;
  onPress?: () => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: t.spacing.lg,
        paddingTop: 12,
        paddingBottom: Math.max(insets.bottom, 12),
        backgroundColor: t.colors.surface,
        borderTopWidth: 1,
        borderTopColor: t.colors.border,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text variant="h3" numberOfLines={1}>
          {price}
          {priceSuffix ? <Text variant="bodySm" color="textSecondary">{` ${priceSuffix}`}</Text> : null}
        </Text>
        {note ? (
          <Text variant="caption" color="textMuted" numberOfLines={2}>
            {note}
          </Text>
        ) : null}
      </View>
      <Button label={actionLabel} onPress={onPress} disabled={disabled} size="md" variant={disabled ? 'secondary' : 'primary'} />
    </View>
  );
}

/** − value + control with a label. */
export function Stepper({
  label,
  hint,
  value,
  min,
  max,
  onChange,
  style,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const canDown = value > min;
  const canUp = value < max;
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, style]}>
      <View style={{ flex: 1 }}>
        <Text variant="bodyMedium">{label}</Text>
        {hint ? (
          <Text variant="caption" color="textMuted">
            {hint}
          </Text>
        ) : null}
      </View>
      <IconButton
        icon="remove"
        onPress={() => canDown && onChange(value - 1)}
        disabled={!canDown}
        accessibilityLabel={`Fewer ${label.toLowerCase()}`}
        background={t.colors.surfaceAlt}
        color={canDown ? 'text' : 'textMuted'}
        size={36}
      />
      <Text variant="title" tabular style={{ minWidth: 28, textAlign: 'center' }} accessibilityLabel={`${label}: ${value}`}>
        {value}
      </Text>
      <IconButton
        icon="add"
        onPress={() => canUp && onChange(value + 1)}
        disabled={!canUp}
        accessibilityLabel={`More ${label.toLowerCase()}`}
        background={t.colors.surfaceAlt}
        color={canUp ? 'text' : 'textMuted'}
        size={36}
      />
    </View>
  );
}

const WEEK_HEAD = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * In-app month calendar for choosing check-in and check-out (no native date
 * picker needed). Days before `minDate` or after `maxDate` are disabled.
 */
export function RangeCalendar({
  checkIn,
  checkOut,
  minDate,
  maxDate,
  onPick,
}: {
  checkIn: string | null;
  checkOut: string | null;
  minDate: string;
  maxDate: string;
  onPick: (day: string) => void;
}) {
  const t = useTheme();
  const [view, setView] = useState(() => monthOf(checkIn ?? minDate));
  const min = monthOf(minDate);
  const max = monthOf(maxDate);
  const atMin = view.year * 12 + view.month <= min.year * 12 + min.month;
  const atMax = view.year * 12 + view.month >= max.year * 12 + max.month;
  const rows = monthGrid(view.year, view.month);
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <IconButton icon="chevron-back" onPress={() => !atMin && setView(shiftMonth(view.year, view.month, -1))} disabled={atMin} accessibilityLabel="Previous month" color={atMin ? 'textMuted' : 'text'} size={36} />
        <Text variant="title" style={{ flex: 1, textAlign: 'center' }}>
          {monthTitle(view.year, view.month)}
        </Text>
        <IconButton icon="chevron-forward" onPress={() => !atMax && setView(shiftMonth(view.year, view.month, 1))} disabled={atMax} accessibilityLabel="Next month" color={atMax ? 'textMuted' : 'text'} size={36} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEK_HEAD.map((d, i) => (
          <Text key={`${d}${i}`} variant="caption" color="textMuted" style={{ flex: 1, textAlign: 'center', marginBottom: 4 }}>
            {d}
          </Text>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri} style={{ flexDirection: 'row' }}>
          {row.map((day, ci) => {
            if (!day) return <View key={ci} style={{ flex: 1, height: 42 }} />;
            const disabled = day < minDate || day > maxDate;
            const isEdge = day === checkIn || day === checkOut;
            const inside = !!checkIn && !!checkOut && day > checkIn && day < checkOut;
            return (
              <View key={day} style={{ flex: 1, height: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: inside ? t.colors.accentSoft : 'transparent' }}>
                <PressableScale
                  onPress={() => onPick(day)}
                  disabled={disabled}
                  scaleTo={0.92}
                  accessibilityLabel={`${day}${day === checkIn ? ', check-in' : day === checkOut ? ', check-out' : ''}`}
                  accessibilityState={{ disabled, selected: isEdge }}
                  style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: isEdge ? t.colors.primary : 'transparent' }}
                >
                  <Text variant="bodyMedium" style={{ color: isEdge ? t.colors.onPrimary : disabled ? t.colors.textMuted : t.colors.text, opacity: disabled ? 0.5 : 1 }}>
                    {Number(day.slice(8))}
                  </Text>
                </PressableScale>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** "Label ........ value" line for price breakdowns and booking facts. */
export function SummaryRow({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'success' | 'danger' | 'textMuted' }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, paddingVertical: 5 }}>
      <Text variant={strong ? 'title' : 'body'} color={strong ? 'text' : 'textSecondary'} style={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Text variant={strong ? 'title' : 'bodyMedium'} color={tone ?? 'text'} tabular style={{ textAlign: 'right', flexShrink: 1 }}>
        {value}
      </Text>
    </View>
  );
}

/** Vertical progress steps (gear order: placed → confirmed → shipped → delivered). */
export function StatusSteps({ steps }: { steps: { key: string; label: string; done: boolean; current: boolean; detail?: string }[] }) {
  const t = useTheme();
  return (
    <View>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <View key={s.key} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ alignItems: 'center', width: 22 }}>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: s.done ? t.colors.success : t.colors.surfaceAlt,
                  borderWidth: s.done ? 0 : 1.5,
                  borderColor: t.colors.borderStrong,
                }}
              >
                {s.done ? <Icon name="checkmark" size={14} color="#FFFFFF" /> : null}
              </View>
              {!last ? <View style={{ width: 2, flex: 1, minHeight: 18, backgroundColor: steps[i + 1]?.done ? t.colors.success : t.colors.border }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: last ? 0 : 14 }}>
              <Text variant={s.current ? 'title' : 'bodyMedium'} color={s.done ? 'text' : 'textMuted'}>
                {s.label}
              </Text>
              {s.detail ? (
                <Text variant="caption" color="textMuted">
                  {s.detail}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** A booking or order in a list: photo, title, lines, status and amount. */
export function BookingCard({
  image,
  icon,
  title,
  lines,
  status,
  amount,
  onPress,
}: {
  image?: string | null;
  icon: IconName;
  title: string;
  lines: string[];
  status: { label: string; tone: Tone };
  amount: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      scaleTo={0.985}
      accessibilityLabel={`${title}, ${status.label}`}
      style={{ flexDirection: 'row', gap: 12, padding: 12, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}
    >
      <ListingImage uri={image ?? undefined} width={72} height={72} radius={t.radius.sm} icon={icon} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="title" numberOfLines={1}>
          {title}
        </Text>
        {lines.map((l) => (
          <Text key={l} variant="bodySm" color="textSecondary" numberOfLines={1}>
            {l}
          </Text>
        ))}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <Badge label={status.label} tone={status.tone} />
          <Text variant="label" tabular>
            {amount}
          </Text>
        </View>
      </View>
    </PressableScale>
  );
}
