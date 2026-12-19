import React from 'react';
import { RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommunityCard, EventCard, Icon, ListingCard, PressableScale, SearchBar, SectionHeader, Skeleton, StatusBarStrip, Text } from '../../components';
import { EXPLORE_SECTIONS, type ExploreSection, STAY_TIER_LABELS, experienceCategoryLabel, formatMinutes, gearCategoryLabel, stayTypeLabel } from '../../constants/explore';
import { isLiveMode } from '../../config/runtime';
import { useMyBookings, useMyGearOrders } from '../../hooks/bookings';
import { useCommunities, useExperiences, useGear, useSponsoredEvents, useStays } from '../../hooks/explore';
import { useAppNavigation } from '../../navigation/types';
import { useTheme } from '../../theme';
import { bookingsShortcut } from '../../utils/booking';
import { formatMoney } from '../../utils/money';

const CARD_W = 220;

/** Horizontal row with loading, error and empty states. */
function Row<T>({ query, render, empty }: { query: { data?: { items: T[] }; isLoading: boolean; isError: boolean; refetch: () => unknown }; render: (item: T) => React.ReactNode; empty: string }) {
  const t = useTheme();
  const pad = { paddingHorizontal: t.spacing.lg, gap: 14 };
  if (query.isLoading) {
    return (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={pad}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ width: CARD_W, gap: 8 }}>
            <Skeleton height={CARD_W * 0.72} radius={t.radius.md} />
            <Skeleton width="70%" height={14} />
            <Skeleton width="45%" height={12} />
          </View>
        ))}
      </ScrollView>
    );
  }
  if (query.isError) {
    return (
      <PressableScale onPress={() => void query.refetch()} style={{ marginHorizontal: t.spacing.lg, padding: 14, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="cloud-offline-outline" size={18} color="textSecondary" />
        <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
          Couldn&apos;t load this section. Tap to retry.
        </Text>
      </PressableScale>
    );
  }
  const items = query.data?.items ?? [];
  if (items.length === 0) {
    return (
      <Text variant="bodySm" color="textMuted" style={{ paddingHorizontal: t.spacing.lg }}>
        {empty}
      </Text>
    );
  }
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={pad}>
      {items.map(render)}
    </ScrollView>
  );
}

export function ExploreScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const stays = useStays(undefined, 10);
  const gear = useGear(undefined, 10);
  const experiences = useExperiences(undefined, 10);
  const communities = useCommunities();
  const events = useSponsoredEvents();
  const myBookings = useMyBookings('upcoming');
  const myOrders = useMyGearOrders();
  const shortcut = bookingsShortcut(myBookings.items, myOrders.items);

  const openSection = (key: ExploreSection) => (key === 'communities' ? nav.navigate('Main', { screen: 'Communities' }) : nav.push('Listings', { section: key }));
  const refreshing = stays.isRefetching || gear.isRefetching || experiences.isRefetching;
  const refresh = () => {
    void stays.refetch();
    void gear.refetch();
    void experiences.refetch();
    void communities.refetch();
    void events.refetch();
    void myBookings.refetch();
    void myOrders.refetch();
  };

  const tileW = (width - t.spacing.lg * 2 - 12) / 2;
  const notLive = !isLiveMode;

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
    <ScrollView
      style={{ flex: 1, backgroundColor: t.colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 32 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.colors.accent} />}
    >
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        <Text variant="h1">Explore</Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
          Stays, gear and experiences for your next journey
        </Text>
        <SearchBar placeholder="Search people, posts, #tags" onPress={() => nav.navigate('Search')} style={{ marginTop: 14 }} />

        {shortcut ? (
          <PressableScale
            onPress={() => nav.navigate('MyBookings', { tab: shortcut.tab })}
            scaleTo={0.98}
            accessibilityRole="button"
            accessibilityLabel={`${shortcut.title}. ${shortcut.lines.join('. ')}`}
            style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.colors.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="calendar-outline" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="title">{shortcut.title}</Text>
              {shortcut.lines.map((line) => (
                <Text key={line} variant="bodySm" color="textSecondary" numberOfLines={1} style={{ marginTop: 2 }}>
                  {line}
                </Text>
              ))}
            </View>
            <Icon name="chevron-forward" size={18} color={t.colors.textMuted} />
          </PressableScale>
        ) : null}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 18 }}>
          {EXPLORE_SECTIONS.map((s) => (
            <PressableScale
              key={s.key}
              onPress={() => openSection(s.key)}
              scaleTo={0.97}
              accessibilityLabel={s.title}
              style={{ width: tileW, height: 96, borderRadius: t.radius.lg, padding: 14, backgroundColor: t.dark ? t.colors.surface : '#0B1530', justifyContent: 'space-between', overflow: 'hidden' }}
            >
              <View style={{ position: 'absolute', right: -18, bottom: -22, width: 96, height: 96, borderRadius: 48, backgroundColor: 'rgba(47,123,255,0.28)' }} />
              <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(47,123,255,0.9)', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={s.icon} size={18} color="#FFFFFF" />
              </View>
              <View>
                <Text style={{ fontFamily: t.fonts.displaySemi, fontSize: 16, color: '#FFFFFF' }} numberOfLines={1}>
                  {s.title}
                </Text>
                <Text style={{ fontFamily: t.fonts.body, fontSize: 11.5, color: 'rgba(255,255,255,0.72)' }} numberOfLines={1}>
                  {s.subtitle}
                </Text>
              </View>
            </PressableScale>
          ))}
        </View>
      </View>

      {notLive ? (
        <Text variant="bodySm" color="textMuted" style={{ paddingHorizontal: t.spacing.lg, marginTop: 24 }}>
          Stays, gear, experiences and communities are available when the app is connected to the server.
        </Text>
      ) : null}

      <SectionHeader title="Stays" subtitle="Hotels, homestays, camps and glamping" action="See all" onAction={() => openSection('stays')} style={{ paddingHorizontal: t.spacing.lg, marginTop: 28 }} />
      <Row
        query={stays}
        empty="No stays listed yet."
        render={(s) => (
          <ListingCard
            key={s.id}
            width={CARD_W}
            image={s.images[0]}
            title={s.name}
            subtitle={`${stayTypeLabel(s.type)} · ${s.city}`}
            price={formatMoney(s.priceFromMinor, { currency: s.currency })}
            priceSuffix="/ night"
            rating={s.rating}
            reviewCount={s.reviewCount}
            tag={s.tier ? STAY_TIER_LABELS[s.tier] : undefined}
            sample={s.isSample}
            icon="bed-outline"
            onPress={() => nav.push('StayDetail', { id: s.id })}
          />
        )}
      />

      <SectionHeader title="WAYLO Gear" subtitle="Helmets, jackets, luggage and more" action="See all" onAction={() => openSection('gear')} style={{ paddingHorizontal: t.spacing.lg, marginTop: 28 }} />
      <Row
        query={gear}
        empty="No gear listed yet."
        render={(g) => (
          <ListingCard
            key={g.id}
            width={170}
            imageHeight={170}
            image={g.images[0]}
            title={g.name}
            subtitle={`${g.brand} · ${gearCategoryLabel(g.category)}`}
            price={formatMoney(g.priceMinor, { currency: g.currency })}
            rating={g.rating}
            reviewCount={g.reviewCount}
            tag={g.isWayloBrand ? 'WAYLO' : undefined}
            sample={g.isSample}
            icon="bag-handle-outline"
            onPress={() => nav.push('GearDetail', { id: g.id })}
          />
        )}
      />

      <SectionHeader title="Experiences" subtitle="Treks, adventure, tours and local culture" action="See all" onAction={() => openSection('experiences')} style={{ paddingHorizontal: t.spacing.lg, marginTop: 28 }} />
      <Row
        query={experiences}
        empty="No experiences listed yet."
        render={(e) => (
          <ListingCard
            key={e.id}
            width={CARD_W}
            image={e.images[0]}
            title={e.name}
            subtitle={`${experienceCategoryLabel(e.category)} · ${formatMinutes(e.durationMinutes)}`}
            price={formatMoney(e.priceMinor, { currency: e.currency })}
            priceSuffix="/ person"
            rating={e.rating}
            reviewCount={e.reviewCount}
            sample={e.isSample}
            icon="trail-sign-outline"
            onPress={() => nav.push('ExperienceDetail', { id: e.id })}
          />
        )}
      />

      <SectionHeader title="Communities & Events" subtitle="Riding clubs, meetups and challenges" action="See all" onAction={() => openSection('communities')} style={{ paddingHorizontal: t.spacing.lg, marginTop: 28 }} />
      <Row query={communities} empty="No communities yet. Start one from the Communities tab." render={(c) => <CommunityCard key={c.id} community={c} width={CARD_W} />} />
      {(events.data?.items.length ?? 0) > 0 ? (
        <View style={{ marginTop: 14 }}>
          <Row query={events} empty="" render={(e) => <EventCard key={e.id} event={e} width={260} />} />
        </View>
      ) : null}
    </ScrollView>
      <StatusBarStrip />
    </View>
  );
}
