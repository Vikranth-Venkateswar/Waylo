import React, { useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityCard, ActivityIcon, Chip, ChipRow, EmptyState, Header, Screen, SegmentedControl, Skeleton, Text } from '../../components';
import { useUser, useUserActivities } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useActivityStore } from '../../stores/activityStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Activity, ActivityType } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels, formatDistance, formatDuration } from '../../utils/format';
import { VisibilitySheet } from './components/shared';
import { getMyId, isMe } from '../../stores/authStore';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

interface Section {
  title: string;
  subtitle: string;
  data: Activity[];
}

export function ActivityHistoryScreen({ navigation, route }: ScreenProps<'ActivityHistory'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const userId = route.params?.userId ?? getMyId();
  const isMine = isMe(userId);
  const { user } = useUser(userId);
  const { activities, isLoading } = useUserActivities(userId);
  const setVisibility = useActivityStore((s) => s.setVisibility);
  const [type, setType] = useState<ActivityType | 'all'>('all');
  const [sort, setSort] = useState<'newest' | 'longest'>('newest');
  const [editing, setEditing] = useState<Activity | null>(null);

  const typesPresent = useMemo(() => ACTIVITY_TYPES.filter((a) => activities.some((x) => x.type === a)), [activities]);
  const filtered = useMemo(() => (type === 'all' ? activities : activities.filter((a) => a.type === type)), [activities, type]);

  const sections = useMemo<Section[]>(() => {
    if (filtered.length === 0) return [];
    if (sort === 'longest') {
      const data = [...filtered].sort((a, b) => b.stats.distanceKm - a.stats.distanceKm);
      const km = data.reduce((s, a) => s + a.stats.distanceKm, 0);
      return [{ title: 'Longest first', subtitle: `${data.length} activities · ${formatDistance(km, 0)} km`, data }];
    }
    const map = new Map<string, Section>();
    for (const a of filtered) {
      const d = new Date(a.startedAt);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      let s = map.get(key);
      if (!s) {
        s = { title: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`, subtitle: '', data: [] };
        map.set(key, s);
      }
      s.data.push(a);
    }
    return [...map.values()].map((s) => {
      const km = s.data.reduce((sum, a) => sum + a.stats.distanceKm, 0);
      const sec = s.data.reduce((sum, a) => sum + a.stats.movingSec, 0);
      return { ...s, subtitle: `${s.data.length} ${s.data.length === 1 ? 'activity' : 'activities'} · ${formatDistance(km, 0)} km · ${formatDuration(sec)}` };
    });
  }, [filtered, sort]);

  const title = isMine ? 'Activity history' : `${user?.name.split(' ')[0] ?? 'Their'}'s activities`;

  return (
    <Screen>
      <Header
        title={title}
        subtitle={isLoading ? undefined : `${activities.length} ${activities.length === 1 ? 'activity' : 'activities'}${isMine ? '' : ' · public only'}`}
        actions={isMine ? [{ icon: 'stats-chart-outline', label: 'Analytics', onPress: () => navigation.navigate('Analytics') }] : undefined}
      />
      <SectionList
        sections={sections}
        keyExtractor={(a) => a.id}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + t.spacing.xxl }}
        ListHeaderComponent={
          <View style={{ paddingBottom: t.spacing.xs }}>
            <ChipRow>
              <Chip label="All" selected={type === 'all'} onPress={() => setType('all')} />
              {typesPresent.map((a) => (
                <Chip
                  key={a}
                  label={activityLabels[a]}
                  selected={type === a}
                  color={t.activityColors[a]}
                  leading={<ActivityIcon type={a} size={15} color={type === a ? t.colors.onPrimary : undefined} />}
                  onPress={() => setType(a)}
                />
              ))}
            </ChipRow>
            <SegmentedControl
              style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.md }}
              value={sort}
              onChange={setSort}
              options={[
                { value: 'newest', label: 'Newest', icon: 'calendar-outline' },
                { value: 'longest', label: 'Longest', icon: 'swap-vertical' },
              ]}
            />
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xl, paddingBottom: t.spacing.sm }}>
            <Text variant="h3">{section.title}</Text>
            <Text variant="caption" color="textSecondary">
              {section.subtitle}
            </Text>
          </View>
        )}
        renderItem={({ item }) => (
          <ActivityCard
            activity={item}
            showVisibility={isMine}
            onVisibilityPress={isMine ? () => setEditing(item) : undefined}
            style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md }}
          />
        )}
        ListEmptyComponent={
          isLoading ? (
            <View style={{ padding: t.spacing.lg, gap: t.spacing.md }}>
              <Skeleton height={170} radius={t.radius.lg} />
              <Skeleton height={170} radius={t.radius.lg} />
              <Skeleton height={170} radius={t.radius.lg} />
            </View>
          ) : (
            <EmptyState
              icon="navigate-outline"
              title={type === 'all' ? 'No activities yet' : `No ${activityLabels[type].toLowerCase()} activities`}
              message={isMine ? 'Record a ride, run or walk and it will appear here.' : 'This person has not shared any public activities.'}
              action={isMine ? 'Start an activity' : type !== 'all' ? 'Show all types' : undefined}
              onAction={isMine ? () => navigation.navigate('ActivitySetup', type === 'all' ? undefined : { type }) : () => setType('all')}
            />
          )
        }
      />
      <VisibilitySheet
        visible={!!editing}
        onClose={() => setEditing(null)}
        value={editing?.visibility ?? 'public'}
        onChange={(v) => {
          if (editing) setVisibility(editing.id, v);
          toast('Visibility updated', 'success');
        }}
      />
    </Screen>
  );
}
