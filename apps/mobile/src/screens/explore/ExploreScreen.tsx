import React, { useMemo, useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityBadge,
  ActivityIcon,
  Chip,
  ChipRow,
  EmptyState,
  GroupCard,
  PostTile,
  PressableScale,
  RouteThumb,
  SearchBar,
  SectionHeader,
  SimulatedBadge,
  Skeleton,
  Text,
} from '../../components';
import {
  useExplore,
  useGroups,
  usePublicActivities,
} from '../../hooks/queries';
import { useAppNavigation } from '../../navigation/types';
import { useTheme } from '../../theme';
import type { Activity, ContentCategory, Post } from '../../types/models';
import { formatDistance, formatDuration } from '../../utils/format';
import { downsample } from '../../utils/geo';

type Category = ContentCategory | 'all';

const CATEGORIES: { value: Category; label: string }[] = [
  { value: 'all', label: 'For you' },
  { value: 'motorcycle', label: 'Motorcycle' },
  { value: 'car', label: 'Car & road trips' },
  { value: 'cycling', label: 'Cycling' },
  { value: 'running', label: 'Running' },
  { value: 'hiking', label: 'Hiking' },
  { value: 'walking', label: 'Walking' },
];

const GAP = 2;

function JourneyCard({ activity: a }: { activity: Activity }) {
  const t = useTheme();
  const nav = useAppNavigation();
  return (
    <PressableScale
      onPress={() => nav.push('ActivityDetail', { activityId: a.id })}
      scaleTo={0.98}
      accessibilityLabel={`Open journey ${a.title}`}
      style={{ width: 268, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, padding: 14 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <ActivityBadge type={a.type} size={38} />
        <View style={{ flex: 1 }}>
          <Text variant="label" numberOfLines={1}>
            {a.title}
          </Text>
          <Text variant="caption" color="textSecondary" numberOfLines={1}>
            @{a.user.username}
          </Text>
        </View>
      </View>
      <RouteThumb coords={downsample(a.route, 60)} color={t.activityColors[a.type]} width={240} height={96} style={{ marginTop: 12, alignSelf: 'center' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 10 }}>
        <Text variant="statSm" tabular>
          {formatDistance(a.stats.distanceKm)}
          <Text variant="caption" color="textSecondary">
            {' '}
            km
          </Text>
        </Text>
        <Text variant="caption" color="textMuted">
          ·
        </Text>
        <Text variant="caption" color="textSecondary">
          {formatDuration(a.stats.elapsedSec)}
        </Text>
        <Text variant="caption" color="textMuted">
          ·
        </Text>
        <Text variant="caption" color="textSecondary">
          {a.stats.stopCount} stop{a.stats.stopCount === 1 ? '' : 's'}
        </Text>
        <View style={{ flex: 1 }} />
        <SimulatedBadge />
      </View>
    </PressableScale>
  );
}

/** Rows of three tiles; every other row leads or ends with a tall tile for a mosaic feel. */
function buildMosaic(posts: Post[]): { key: string; tall?: Post; tallLeft: boolean; small: Post[] }[] {
  const rows: { key: string; tall?: Post; tallLeft: boolean; small: Post[] }[] = [];
  let i = 0;
  let r = 0;
  while (i < posts.length) {
    const remaining = posts.length - i;
    if (r % 2 === 0 && remaining >= 5) {
      rows.push({ key: `m${r}`, tall: posts[i], tallLeft: r % 4 === 0, small: posts.slice(i + 1, i + 5) });
      i += 5;
    } else {
      rows.push({ key: `m${r}`, tallLeft: false, small: posts.slice(i, i + 3) });
      i += 3;
    }
    r += 1;
  }
  return rows;
}

export function ExploreScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [category, setCategory] = useState<Category>('all');

  const { posts, isLoading } = useExplore(category);
  const { groups } = useGroups();
  const { activities } = usePublicActivities();

  const isAll = category === 'all';
  const publicGroups = useMemo(
    () => groups.filter((g) => g.visibility === 'public' && (isAll || g.activityType === category)),
    [groups, category, isAll],
  );
  const journeys = useMemo(() => (isAll ? activities : activities.filter((a) => a.type === category)), [activities, category, isAll]);
  const gridPosts = useMemo(() => posts.filter((p) => p.kind !== 'reel'), [posts]);
  const rows = useMemo(() => buildMosaic(gridPosts), [gridPosts]);

  const tile = (width - GAP * 2) / 3;
  const hPad = { paddingHorizontal: t.spacing.lg, gap: 12 };

  const header = (
    <View>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: t.spacing.lg }}>
        <Text variant="h1">Explore</Text>
        <SearchBar placeholder="Search people, posts, places, #tags" onPress={() => nav.navigate('Search')} style={{ marginTop: 12 }} />
      </View>
      <ChipRow style={{ marginTop: 14 }}>
        {CATEGORIES.map((c) => (
          <Chip
            key={c.value}
            label={c.label}
            selected={category === c.value}
            onPress={() => setCategory(c.value)}
            leading={c.value !== 'all' && c.value !== 'general' ? <ActivityIcon type={c.value} size={15} color={category === c.value ? t.colors.onPrimary : undefined} /> : undefined}
          />
        ))}
      </ChipRow>

      {publicGroups.length > 0 ? (
        <View style={{ marginTop: t.spacing.xxl }}>
          <SectionHeader title="Public group rides" action="See all" onAction={() => nav.navigate('GroupList')} style={{ paddingHorizontal: t.spacing.lg }} />
          <FlatList
            horizontal
            data={publicGroups}
            keyExtractor={(g) => g.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={hPad}
            renderItem={({ item }) => <GroupCard group={item} width={Math.min(288, width - 64)} />}
          />
        </View>
      ) : null}

      {journeys.length > 0 ? (
        <View style={{ marginTop: t.spacing.xxl }}>
          <SectionHeader title="Public journeys" subtitle="Routes and stops shared by the community" style={{ paddingHorizontal: t.spacing.lg }} />
          <FlatList
            horizontal
            data={journeys}
            keyExtractor={(a) => a.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={hPad}
            renderItem={({ item }) => <JourneyCard activity={item} />}
          />
        </View>
      ) : null}

      <SectionHeader title="Trending posts" style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xxl }} />
      {isLoading ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} width={tile} height={tile} radius={4} />
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <FlatList
        data={isLoading ? [] : rows}
        keyExtractor={(r) => r.key}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: t.spacing.xxl }}
        ListEmptyComponent={
          isLoading ? undefined : <EmptyState icon="compass-outline" title="Nothing here yet" message="No posts in this category right now. Try another one." action="Show everything" onAction={() => setCategory('all')} />
        }
        renderItem={({ item }) => {
          if (item.tall) {
            const smalls = (
              <View style={{ width: tile * 2 + GAP, flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
                {item.small.map((p) => (
                  <PostTile key={p.id} post={p} size={tile} />
                ))}
              </View>
            );
            const tall = <PostTile post={item.tall} size={tile} tall />;
            return (
              <View style={{ flexDirection: 'row', gap: GAP, marginBottom: GAP }}>
                {item.tallLeft ? tall : smalls}
                {item.tallLeft ? smalls : tall}
              </View>
            );
          }
          return (
            <View style={{ flexDirection: 'row', gap: GAP, marginBottom: GAP }}>
              {item.small.map((p) => (
                <PostTile key={p.id} post={p} size={tile} />
              ))}
            </View>
          );
        }}
      />
    </View>
  );
}
