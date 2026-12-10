import React, { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, EmptyState, GroupCard, Header, LoadingState, Screen, SearchBar, Tabs } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useGroups } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../theme';
import type { Group } from '../../types/models';
import { isMe } from '../../stores/authStore';
import { useGroupStore } from '../../stores/groupStore';
import { toast } from '../../stores/toastStore';

type TabKey = 'mine' | 'discover' | 'past';

export function GroupListScreen({ navigation }: ScreenProps<'GroupList'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { groups, isLoading } = useGroups();
  const [tab, setTab] = useState<TabKey>('mine');
  const [query, setQuery] = useState('');

  const buckets = useMemo(() => {
    // Live mode: rides you were invited to or asked to join are yours too.
    const isMine = (g: Group) => g.participants.some((p) => isMe(p.user.id)) || !!g.myMembership;
    const over = (g: Group) => g.status === 'completed' || g.status === 'cancelled';
    const order = (a: Group, b: Group) => (a.status === 'live' ? -1 : b.status === 'live' ? 1 : new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
    return {
      mine: groups.filter((g) => isMine(g) && !over(g)).sort(order),
      discover: groups.filter((g) => !isMine(g) && g.visibility === 'public' && !over(g)).sort(order),
      past: groups.filter((g) => over(g) && (isMine(g) || g.visibility === 'public')),
    };
  }, [groups]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = buckets[tab];
    if (!q) return base;
    return base.filter((g) => [g.name, g.startName, g.destinationName, g.organiser.name, g.activityType].some((s) => s.toLowerCase().includes(q)));
  }, [buckets, tab, query]);

  // Live mode: a search that looks like an invite code can be used to join that ride.
  const code = query.trim();
  const looksLikeCode = isLiveMode && /^[A-Za-z0-9-]{4,16}$/.test(code) && /[0-9-]/.test(code);
  const [joining, setJoining] = useState(false);
  const joinWithCode = async () => {
    if (joining) return;
    setJoining(true);
    try {
      const g = await useGroupStore.getState().joinByCode(code);
      setQuery('');
      toast(`You joined ${g.name}`, 'success');
      navigation.push('GroupDashboard', { groupId: g.id });
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : 'No ride found for that code', 'danger');
    } finally {
      setJoining(false);
    }
  };

  const empty: Record<TabKey, { title: string; message: string; action: string; onAction: () => void }> = {
    mine: { title: 'No group rides yet', message: 'Create a ride or join a public one to see it here.', action: 'Create group ride', onAction: () => navigation.push('GroupCreate') },
    discover: { title: 'Nothing to discover right now', message: 'Public rides near you will show up here.', action: 'Create group ride', onAction: () => navigation.push('GroupCreate') },
    past: { title: 'No completed rides', message: 'Finished group rides and their summaries are kept here.', action: 'See my groups', onAction: () => setTab('mine') },
  };

  return (
    <Screen>
      <Header title="Group rides" actions={[{ icon: 'add-circle-outline', label: 'Create group ride', onPress: () => navigation.push('GroupCreate') }]} />
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 10 }}>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search rides, places, organisers" />
      </View>
      <Tabs<TabKey>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'mine', label: 'My groups', count: buckets.mine.length },
          { value: 'discover', label: 'Discover', count: buckets.discover.length },
          { value: 'past', label: 'Past', count: buckets.past.length },
        ]}
      />
      {isLoading && groups.length === 0 ? (
        <LoadingState />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(g) => g.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: t.spacing.lg, gap: 14, paddingBottom: insets.bottom + 96 }}
          renderItem={({ item }) => <GroupCard group={item} />}
          ListEmptyComponent={
            query.trim() ? (
              looksLikeCode ? (
                <EmptyState icon="key-outline" title="Join with an invite code?" message={`No ride in your lists matches “${code}”. If it is an invite code, you can join that ride now.`} action={joining ? 'Joining…' : `Join with code ${code.toUpperCase()}`} onAction={() => void joinWithCode()} />
              ) : (
                <EmptyState icon="search-outline" title="No matching rides" message={`Nothing matches “${query.trim()}”.`} action="Clear search" onAction={() => setQuery('')} />
              )
            ) : (
              <EmptyState icon="people-outline" {...empty[tab]} />
            )
          }
        />
      )}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: Math.max(insets.bottom, 12) + 8, alignItems: 'center' }}>
        <Button label="Create group ride" icon="add" onPress={() => navigation.push('GroupCreate')} style={[{ alignSelf: 'center' }, t.shadow.floating]} />
      </View>
    </Screen>
  );
}
