import React, { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, EmptyState, FollowButton, Header, SearchBar, Skeleton, Tabs, UserRow } from '../../components';
import { useFollowers, useFollowingList, useUser } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { User } from '../../types/models';
import { isMe } from '../../stores/authStore';

type ListTab = 'followers' | 'following';

export function FollowListScreen({ route }: ScreenProps<'FollowList'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { userId } = route.params;
  const isOwn = isMe(userId);
  const [tab, setTab] = useState<ListTab>(route.params.tab);
  const [query, setQuery] = useState('');
  const [removed, setRemoved] = useState<Record<string, boolean>>({});

  const { user } = useUser(userId);
  const followers = useFollowers(userId);
  const following = useFollowingList(userId);
  const source = tab === 'followers' ? followers : following;

  const followerList = useMemo(() => followers.users.filter((u) => !removed[u.id]), [followers.users, removed]);
  const list: User[] = useMemo(() => {
    const base = tab === 'followers' ? followerList : following.users;
    const q = query.trim().toLowerCase();
    return q ? base.filter((u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q)) : base;
  }, [tab, followerList, following.users, query]);

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <Header title={user ? `@${user.username}` : 'Connections'} />
      <Tabs<ListTab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'followers', label: 'Followers', count: followers.isLoading ? undefined : followerList.length },
          { value: 'following', label: 'Following', count: following.isLoading ? undefined : following.users.length },
        ]}
      />
      <SearchBar value={query} onChangeText={setQuery} placeholder={`Search ${tab}`} style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.md, marginBottom: t.spacing.xs }} />
      {source.isLoading ? (
        <View style={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <View key={i} style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'center' }}>
              <Skeleton width={46} height={46} radius={23} />
              <View style={{ flex: 1, gap: t.spacing.sm }}>
                <Skeleton width="45%" />
                <Skeleton width="65%" height={12} />
              </View>
            </View>
          ))}
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(u) => u.id}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: insets.bottom + t.spacing.xxl }}
          renderItem={({ item }) => (
            <UserRow
              user={item}
              right={
                <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
                  <FollowButton user={item} />
                  {isOwn && tab === 'followers' ? (
                    <Button
                      label="Remove"
                      size="sm"
                      variant="outline"
                      accessibilityLabel={`Remove ${item.name} from followers`}
                      onPress={() => {
                        setRemoved((r) => ({ ...r, [item.id]: true }));
                        useSocialStore.getState().removeFollower(item.id);
                        toast(`${item.name} removed from your followers`);
                      }}
                    />
                  ) : null}
                </View>
              }
            />
          )}
          ListEmptyComponent={
            query.trim() ? (
              <EmptyState icon="search-outline" title="No matches" message={`Nobody in this list matches "${query.trim()}".`} />
            ) : tab === 'followers' ? (
              <EmptyState icon="people-outline" title="No followers yet" message="When people follow this account they will appear here." />
            ) : (
              <EmptyState icon="person-add-outline" title="Not following anyone" message="Accounts followed from Explore or the feed will appear here." />
            )
          }
        />
      )}
    </View>
  );
}
