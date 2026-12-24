import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  Card,
  CommunityCard,
  CommunityRow,
  EmptyState,
  EventCard,
  GroupCard,
  Icon,
  IconButton,
  SectionHeader,
  StatusBarStrip,
  SegmentedControl,
  Skeleton,
  Text,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useCommunities, useMyCommunities, useSponsoredEvents } from '../../hooks/explore';
import { useGroups } from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useTheme } from '../../theme';

type Tab = 'communities' | 'events';

function ListSkeleton() {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <Skeleton width={64} height={64} radius={t.radius.md} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width="60%" height={14} />
            <Skeleton width="40%" height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function CommunitiesScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>('communities');

  const all = useCommunities();
  const mine = useMyCommunities();
  const events = useSponsoredEvents();
  const { groups } = useGroups();

  const myIds = useMemo(() => new Set((mine.data?.items ?? []).map((c) => c.id)), [mine.data]);
  const discover = useMemo(() => (all.data?.items ?? []).filter((c) => !myIds.has(c.id)), [all.data, myIds]);
  const rides = useMemo(() => groups.filter((g) => g.visibility === 'public' && (g.status === 'upcoming' || g.status === 'live')), [groups]);

  const refreshing = all.isRefetching || mine.isRefetching || events.isRefetching;
  const refresh = () => {
    void all.refetch();
    void mine.refetch();
    void events.refetch();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
    <ScrollView
      style={{ flex: 1, backgroundColor: t.colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.colors.accent} />}
    >
      <View style={{ paddingHorizontal: t.spacing.lg, flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text variant="h1">Communities</Text>
          <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
            Riding clubs, travel crews, meetups and events
          </Text>
        </View>
        {tab === 'communities' ? (
          <IconButton icon="add" onPress={() => nav.push('CommunityCreate')} accessibilityLabel="Start a community" background={t.colors.primary} color={t.colors.onPrimary} />
        ) : (
          <IconButton icon="add" onPress={() => nav.push('GroupCreate')} accessibilityLabel="Create group ride" background={t.colors.primary} color={t.colors.onPrimary} />
        )}
      </View>
      <SegmentedControl
        options={[
          { value: 'communities', label: 'Communities', icon: 'people-outline' },
          { value: 'events', label: 'Events & rides', icon: 'calendar-outline' },
        ]}
        value={tab}
        onChange={setTab}
        style={{ marginHorizontal: t.spacing.lg, marginTop: 16 }}
      />

      {!isLiveMode ? (
        <EmptyState icon="people-outline" title="Connect to see communities" message="Communities and events need the app to be connected to the server." />
      ) : tab === 'communities' ? (
        <>
          {(mine.data?.items.length ?? 0) > 0 ? (
            <>
              <SectionHeader title="Your communities" style={{ paddingHorizontal: t.spacing.lg, marginTop: 24 }} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
                {mine.data!.items.map((c) => (
                  <CommunityCard key={c.id} community={c} width={180} />
                ))}
              </ScrollView>
            </>
          ) : null}
          <SectionHeader title="Discover" subtitle="Clubs and crews to ride and travel with" style={{ paddingHorizontal: t.spacing.lg, marginTop: 24 }} />
          {all.isLoading ? (
            <ListSkeleton />
          ) : all.isError ? (
            <EmptyState icon="cloud-offline-outline" title="Couldn't load communities" action="Retry" onAction={() => void all.refetch()} />
          ) : discover.length === 0 ? (
            <EmptyState
              icon="people-outline"
              title={(mine.data?.items.length ?? 0) > 0 ? "You've seen them all" : 'No communities yet'}
              message="Start one for your riding club or travel crew."
              action="Start a community"
              onAction={() => nav.push('CommunityCreate')}
            />
          ) : (
            <View style={{ paddingHorizontal: t.spacing.lg }}>
              {discover.map((c) => (
                <CommunityRow key={c.id} community={c} />
              ))}
              {discover.length < 4 ? (
                <Card onPress={() => nav.push('CommunityCreate')} style={{ marginTop: t.spacing.lg, backgroundColor: t.colors.heroWash, borderColor: t.colors.accentSoft }}>
                  <Icon name="add-circle" size={30} color="accent" />
                  <Text variant="h3" style={{ marginTop: 10 }}>
                    Start your own community
                  </Text>
                  <Text variant="bodySm" color="textSecondary" style={{ marginTop: 4 }}>
                    Bring your riding club or travel crew together: plan rides, share routes and post updates in one place.
                  </Text>
                  <Text variant="label" color="accent" style={{ marginTop: 12 }}>
                    Create a community
                  </Text>
                </Card>
              ) : null}
            </View>
          )}
        </>
      ) : (
        <>
          <SectionHeader title="Events & challenges" subtitle="Festivals, expeditions and sponsored challenges" style={{ paddingHorizontal: t.spacing.lg, marginTop: 24 }} />
          {events.isLoading ? (
            <ListSkeleton />
          ) : events.isError ? (
            <EmptyState icon="cloud-offline-outline" title="Couldn't load events" action="Retry" onAction={() => void events.refetch()} />
          ) : (events.data?.items.length ?? 0) === 0 ? (
            <Text variant="bodySm" color="textMuted" style={{ paddingHorizontal: t.spacing.lg }}>
              No events published right now. Check back soon.
            </Text>
          ) : (
            <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
              {events.data!.items.map((e) => (
                <EventCard key={e.id} event={e} width={width - t.spacing.lg * 2} />
              ))}
            </View>
          )}

          <SectionHeader title="Group rides" subtitle="Public rides you can join" action="All rides" onAction={() => nav.push('GroupList')} style={{ paddingHorizontal: t.spacing.lg, marginTop: 28 }} />
          {rides.length === 0 ? (
            <View style={{ paddingHorizontal: t.spacing.lg, gap: 10 }}>
              <Text variant="bodySm" color="textMuted">
                No public rides planned. Plan one and invite your crew.
              </Text>
              <Button label="Create group ride" icon="add" variant="secondary" onPress={() => nav.push('GroupCreate')} style={{ alignSelf: 'flex-start' }} />
            </View>
          ) : (
            <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
              {rides.map((g) => (
                <GroupCard key={g.id} group={g} />
              ))}
            </View>
          )}
        </>
      )}
    </ScrollView>
      <StatusBarStrip />
    </View>
  );
}
