import React, { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Chip,
  EmptyState,
  Icon,
  IconButton,
  PostTile,
  PressableScale,
  SearchBar,
  SectionHeader,
  Skeleton,
  Tabs,
  Text,
  UserRow,
} from '../../components';
import { useHashtags, useSearch, useSuggestedUsers } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useSocialStore } from '../../stores/socialStore';
import { useTheme } from '../../theme';
import type { Hashtag, Post } from '../../types/models';
import { formatCount } from '../../utils/format';

type ResultTab = 'top' | 'accounts' | 'posts' | 'tags';
const GAP = 2;

export function SearchScreen({ navigation, route }: ScreenProps<'Search'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState(route.params?.query ?? '');
  const [tab, setTab] = useState<ResultTab>('top');
  const recent = useSocialStore((s) => s.recentSearches);
  const addRecent = useSocialStore((s) => s.addRecentSearch);
  const clearRecent = useSocialStore((s) => s.clearRecentSearches);
  const { users, posts, hashtags, isLoading } = useSearch(query);
  const { users: suggested } = useSuggestedUsers();
  const { hashtags: trending } = useHashtags();

  const term = query.trim();
  const tile = (width - GAP * 2) / 3;
  const remember = () => addRecent(term);

  const tagRow = (h: Hashtag) => (
    <PressableScale
      key={h.tag}
      scaleTo={0.99}
      onPress={() => {
        remember();
        navigation.push('Hashtag', { tag: h.tag });
      }}
      accessibilityRole="button"
      accessibilityLabel={`#${h.tag}, ${formatCount(h.postCount)} posts`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}
    >
      <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Text variant="h3" color="accent">
          #
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="title">#{h.tag}</Text>
        <Text variant="bodySm" color="textSecondary">
          {formatCount(h.postCount)} posts
        </Text>
      </View>
      <Icon name="chevron-forward" size={16} color="textMuted" />
    </PressableScale>
  );

  const grid = (list: Post[]) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }} onTouchEnd={remember}>
      {list.map((p) => (
        <PostTile key={p.id} post={p} size={tile} />
      ))}
    </View>
  );

  const noResults = (what: string) => <EmptyState icon="search-outline" title={`No ${what} found`} message={`Nothing matches "${term}". Check the spelling or try a broader search.`} />;

  let body: React.ReactNode;
  if (!term) {
    body = (
      <>
        {recent.length > 0 ? (
          <View style={{ marginTop: t.spacing.lg }}>
            <SectionHeader title="Recent" action="Clear all" onAction={clearRecent} style={{ paddingHorizontal: t.spacing.lg }} />
            {recent.map((r) => (
              <PressableScale key={r} scaleTo={0.99} onPress={() => setQuery(r)} accessibilityRole="button" accessibilityLabel={`Search for ${r}`} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, height: 48 }}>
                <Icon name="time-outline" size={18} color="textMuted" />
                <Text style={{ flex: 1 }} numberOfLines={1}>
                  {r}
                </Text>
                <Icon name="arrow-up-outline" size={16} color="textMuted" />
              </PressableScale>
            ))}
          </View>
        ) : null}
        <SectionHeader title="Trending tags" style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xl }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm, paddingHorizontal: t.spacing.lg }}>
          {trending.slice(0, 8).map((h) => (
            <Chip key={h.tag} label={`#${h.tag}`} onPress={() => navigation.push('Hashtag', { tag: h.tag })} />
          ))}
        </View>
        <SectionHeader title="Suggested accounts" style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xxl }} />
        {suggested.slice(0, 5).map((u) => (
          <UserRow key={u.id} user={u} showFollow />
        ))}
      </>
    );
  } else if (isLoading) {
    body = (
      <View style={{ padding: t.spacing.lg, gap: 16 }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Skeleton width={46} height={46} radius={23} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width="50%" />
              <Skeleton width="75%" height={12} />
            </View>
          </View>
        ))}
      </View>
    );
  } else if (tab === 'accounts') {
    body = users.length ? users.map((u) => <UserRow key={u.id} user={u} showFollow onPress={() => { remember(); navigation.push('UserProfile', { userId: u.id }); }} />) : noResults('accounts');
  } else if (tab === 'posts') {
    body = posts.length ? grid(posts) : noResults('posts');
  } else if (tab === 'tags') {
    body = hashtags.length ? hashtags.map(tagRow) : noResults('tags');
  } else {
    const empty = users.length + posts.length + hashtags.length === 0;
    body = empty ? (
      noResults('results')
    ) : (
      <>
        {users.length > 0 ? (
          <>
            <SectionHeader title="Accounts" action={users.length > 3 ? 'See all' : undefined} onAction={() => setTab('accounts')} style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.lg }} />
            {users.slice(0, 3).map((u) => (
              <UserRow key={u.id} user={u} showFollow onPress={() => { remember(); navigation.push('UserProfile', { userId: u.id }); }} />
            ))}
          </>
        ) : null}
        {hashtags.length > 0 ? (
          <>
            <SectionHeader title="Tags" action={hashtags.length > 3 ? 'See all' : undefined} onAction={() => setTab('tags')} style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.lg }} />
            {hashtags.slice(0, 3).map(tagRow)}
          </>
        ) : null}
        {posts.length > 0 ? (
          <>
            <SectionHeader title="Posts" action={posts.length > 6 ? 'See all' : undefined} onAction={() => setTab('posts')} style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.lg }} />
            {grid(posts.slice(0, 6))}
          </>
        ) : null}
      </>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <View style={{ paddingTop: insets.top + 6, paddingRight: t.spacing.lg, paddingLeft: 2, flexDirection: 'row', alignItems: 'center', paddingBottom: 8 }}>
        <IconButton icon="chevron-back" onPress={() => navigation.goBack()} accessibilityLabel="Go back" size={44} />
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search people, posts, #tags" autoFocus onSubmit={remember} style={{ flex: 1 }} />
      </View>
      {term ? (
        <Tabs<ResultTab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'top', label: 'Top' },
            { value: 'accounts', label: 'Accounts' },
            { value: 'posts', label: 'Posts' },
            { value: 'tags', label: 'Tags' },
          ]}
        />
      ) : null}
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + t.spacing.xxl, paddingTop: term ? 6 : 0 }}>
        {body}
      </ScrollView>
    </View>
  );
}
