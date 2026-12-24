import React, { useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import {
  ActionSheet,
  Badge,
  BottomSheet,
  Button,
  Card,
  Chip,
  Icon,
  Input,
  MciIcon,
  PressableScale,
  StopBadge,
  Text,
  VISIBILITY_ICONS,
  type MciName,
} from '../../../components';
import { BRAND } from '../../../constants/brand';
import { useTheme } from '../../../theme';
import type { ActivityType, StopCategory, Visibility } from '../../../types/models';
import { STOP_CATEGORIES, stopCategoryLabels } from '../../../utils/format';

const VISIBILITY_HELP: Record<Visibility, string> = {
  public: `Anyone on ${BRAND.name} can see this activity and its route`,
  followers: 'Only people who follow you',
  private: 'Visible only to you',
};

/** Sheet for choosing who can see an activity. */
export function VisibilitySheet({
  visible,
  onClose,
  value,
  onChange,
}: {
  visible: boolean;
  onClose: () => void;
  value: Visibility;
  onChange: (v: Visibility) => void;
}) {
  return (
    <ActionSheet
      visible={visible}
      onClose={onClose}
      title="Who can see this activity?"
      subtitle="Applies to the route, stats, stops and photos"
      options={(['public', 'followers', 'private'] as Visibility[]).map((v) => ({
        label: v === 'public' ? 'Public' : v === 'followers' ? 'Followers' : 'Only me',
        subtitle: VISIBILITY_HELP[v],
        icon: VISIBILITY_ICONS[v],
        selected: v === value,
        onPress: () => onChange(v),
      }))}
    />
  );
}

export interface StopDraft {
  name: string;
  category: StopCategory;
  note?: string;
}

/** Name + category + note editor used for confirming, adding and editing stops. */
export function StopEditorSheet({
  visible,
  onClose,
  title,
  subtitle,
  initial,
  submitLabel = 'Save stop',
  onSubmit,
  onRemove,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  initial?: StopDraft;
  submitLabel?: string;
  onSubmit: (draft: StopDraft) => void;
  onRemove?: () => void;
}) {
  const t = useTheme();
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState<StopCategory>(initial?.category ?? 'rest');
  const [note, setNote] = useState(initial?.note ?? '');

  // Reset the fields each time the sheet opens.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setName(initial?.name ?? '');
      setCategory(initial?.category ?? 'rest');
      setNote(initial?.note ?? '');
    }
  }

  return (
    <BottomSheet visible={visible} onClose={onClose} title={title} subtitle={subtitle} scroll>
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm, gap: t.spacing.md }}>
        <View>
          <Text variant="label" color="textSecondary" style={{ marginBottom: t.spacing.sm }}>
            Category
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm }}>
            {STOP_CATEGORIES.map((c) => {
              const active = c === category;
              return (
                <PressableScale
                  key={c}
                  onPress={() => setCategory(c)}
                  haptic
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={stopCategoryLabels[c]}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingRight: 12,
                    paddingLeft: 4,
                    height: 40,
                    borderRadius: t.radius.pill,
                    backgroundColor: active ? t.colors.accentSoft : t.colors.surfaceAlt,
                    borderWidth: 1.5,
                    borderColor: active ? t.colors.accent : 'transparent',
                  }}
                >
                  <StopBadge category={c} size={30} />
                  <Text variant="label">{stopCategoryLabels[c]}</Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
        <Input label="Stop name" value={name} onChangeText={setName} placeholder={`${stopCategoryLabels[category]} stop`} icon="location-outline" maxLength={60} />
        <Input label="Note (optional)" value={note} onChangeText={setNote} placeholder="Anything worth remembering" multiline maxLength={200} />
        <Button
          label={submitLabel}
          full
          size="lg"
          icon="checkmark"
          onPress={() => {
            onSubmit({ name: name.trim() || `${stopCategoryLabels[category]} stop`, category, note: note.trim() || undefined });
            onClose();
          }}
        />
        {onRemove ? (
          <Button
            label="Remove stop"
            variant="dangerSoft"
            full
            icon="trash-outline"
            onPress={() => {
              onRemove();
              onClose();
            }}
          />
        ) : null}
      </View>
    </BottomSheet>
  );
}

export const SIM_RATES = [1, 10, 20, 60];

/** Simulator speed selector (how many simulated seconds pass per real second). */
export function SimRateChips({ value, onChange, style }: { value: number; onChange: (rate: number) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }, style]}>
      {SIM_RATES.map((r) => (
        <Chip key={r} label={`×${r}`} size="sm" selected={value === r} onPress={() => onChange(r)} />
      ))}
    </View>
  );
}

const SENSORS: { label: string; unit: string; icon: MciName }[] = [
  { label: 'Heart rate', unit: 'bpm', icon: 'heart-pulse' },
  { label: 'Cadence', unit: 'spm', icon: 'shoe-print' },
  { label: 'Power', unit: 'W', icon: 'lightning-bolt' },
];

/**
 * Sensor tiles in their empty state. Sensor pairing is not available yet,
 * so no readings are ever shown or invented.
 */
export function SensorCard({ type, style }: { type: ActivityType; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const sensors = SENSORS.map((s) => (s.label === 'Cadence' ? { ...s, unit: type === 'cycling' ? 'rpm' : 'spm', icon: (type === 'cycling' ? 'rotate-right' : 'shoe-print') as MciName } : s));
  return (
    <Card style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm, marginBottom: t.spacing.md }}>
        <Text variant="title" style={{ flexShrink: 1 }} numberOfLines={1}>
          Sensor data
        </Text>
        <Badge label="No sensor connected" icon="bluetooth-outline" />
      </View>
      <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
        {sensors.map((s) => (
          <View key={s.label} style={{ flex: 1, padding: t.spacing.md, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, alignItems: 'flex-start', gap: t.spacing.xs }}>
            <MciIcon name={s.icon} size={18} color="textMuted" />
            <Text variant="stat" color="textMuted">
              –
            </Text>
            <Text variant="caption" color="textMuted" numberOfLines={1}>
              {s.label} · {s.unit}
            </Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md, alignItems: 'flex-start' }}>
        <Icon name="information-circle-outline" size={15} color="textMuted" />
        <Text variant="caption" color="textMuted" style={{ flex: 1 }}>
          Readings appear here once a Bluetooth heart-rate strap, cadence or power sensor is paired. Sensor pairing is not available yet, so no values are shown.
        </Text>
      </View>
    </Card>
  );
}
