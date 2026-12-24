import React, { useMemo } from 'react';
import { isLiveMode } from '../../config/runtime';
import { View } from 'react-native';
import {
  ActivityBadge,
  Banner,
  Card,
  Divider,
  EmptyState,
  Header,
  Icon,
  LoadingState,
  PressableScale,
  Screen,
  SectionHeader,
  Text,
  type IconName,
} from '../../components';
import { useMyActivities, usePersonalRecords } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useTheme } from '../../theme';
import type { Activity, ActivityType, PersonalRecord } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels, formatDate, formatDistance, formatDuration, formatNumber } from '../../utils/format';

interface Best {
  label: string;
  value: string;
  unit: string;
  icon: IconName;
  activity: Activity;
}

function RecordRow({ label, sub, value, unit, icon, onPress }: { label: string; sub: string; value: string; unit: string; icon: IconName; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.99} accessibilityLabel={`${label}: ${value} ${unit}. Open activity.`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.lg }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color="warning" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyMedium" numberOfLines={1}>
          {label}
        </Text>
        <Text variant="caption" color="textSecondary" numberOfLines={1}>
          {sub}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3, flexShrink: 0 }}>
        <Text variant="stat" tabular numberOfLines={1}>
          {value}
        </Text>
        <Text variant="caption" color="textSecondary">
          {unit}
        </Text>
      </View>
      <Icon name="chevron-forward" size={14} color="textMuted" />
    </PressableScale>
  );
}

export function PersonalRecordsScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const { records, isLoading } = usePersonalRecords();
  const { activities } = useMyActivities();

  const grouped = useMemo(() => {
    const out: { type: ActivityType; records: PersonalRecord[] }[] = [];
    for (const type of ACTIVITY_TYPES) {
      const list = records.filter((r) => r.type === type);
      if (list.length > 0) out.push({ type, records: list });
    }
    return out;
  }, [records]);

  const bests = useMemo<Best[]>(() => {
    if (activities.length === 0) return [];
    const max = (fn: (a: Activity) => number) => activities.reduce((b, a) => (fn(a) > fn(b) ? a : b), activities[0]);
    const dist = max((a) => a.stats.distanceKm);
    const time = max((a) => a.stats.movingSec);
    const climb = max((a) => a.stats.elevationGainM);
    const stops = max((a) => a.stats.stopCount);
    return [
      { label: 'Longest distance', value: formatDistance(dist.stats.distanceKm), unit: 'km', icon: 'navigate', activity: dist },
      { label: 'Longest moving time', value: formatDuration(time.stats.movingSec), unit: '', icon: 'time', activity: time },
      { label: 'Most elevation gained', value: formatNumber(climb.stats.elevationGainM), unit: 'm', icon: 'trending-up', activity: climb },
      { label: 'Most stops in one journey', value: String(stops.stats.stopCount), unit: 'stops', icon: 'location', activity: stops },
    ];
  }, [activities]);

  const open = (activityId: string) => nav.navigate('ActivityDetail', { activityId });

  return (
    <Screen scroll contentStyle={{ paddingBottom: t.spacing.huge }}>
      <Header title="Personal records" />
      {isLoading ? (
        <LoadingState />
      ) : grouped.length === 0 && bests.length === 0 ? (
        <EmptyState icon="trophy-outline" title="No records yet" message="Complete an activity to set your first personal record." action="Start an activity" onAction={() => nav.navigate('ActivitySetup')} />
      ) : (
        <View style={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.xl }}>
          <View style={{ borderRadius: t.radius.lg, padding: t.spacing.lg, backgroundColor: t.colors.warningSoft, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.colors.warning, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="trophy" size={24} color={t.dark ? t.colors.bg : t.colors.onPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="statLg" tabular>
                {records.length + bests.length}
              </Text>
              <Text variant="bodySm" color="textSecondary">
                records and all-time bests across {activities.length} activities
              </Text>
            </View>
          </View>

          {grouped.map((g) => (
            <View key={g.type}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginBottom: t.spacing.md }}>
                <ActivityBadge type={g.type} size={34} />
                <Text variant="h3">{activityLabels[g.type]}</Text>
              </View>
              <Card padded={false}>
                {g.records.map((r, i) => (
                  <View key={r.id}>
                    {i > 0 ? <Divider inset={68} /> : null}
                    <RecordRow label={r.label} sub={`Set on ${formatDate(r.achievedAt)}`} value={r.value} unit={r.unit} icon="trophy" onPress={() => open(r.activityId)} />
                  </View>
                ))}
              </Card>
            </View>
          ))}

          {bests.length > 0 ? (
            <View>
              <SectionHeader title="All-time bests" subtitle="Calculated from your full history" />
              <Card padded={false}>
                {bests.map((b, i) => (
                  <View key={b.label}>
                    {i > 0 ? <Divider inset={68} /> : null}
                    <RecordRow label={b.label} sub={`${b.activity.title} · ${formatDate(b.activity.startedAt)}`} value={b.value} unit={b.unit} icon={b.icon} onPress={() => open(b.activity.id)} />
                  </View>
                ))}
              </Card>
            </View>
          ) : null}

          {isLiveMode ? null : <Banner tone="warning" icon="flask-outline" text="Records are based on demo activities with simulated GPS data." />}
        </View>
      )}
    </Screen>
  );
}
