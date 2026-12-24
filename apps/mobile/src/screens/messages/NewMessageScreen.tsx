import React, { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import {
  Avatar,
  Button,
  EmptyState,
  Header,
  Icon,
  Input,
  LoadingState,
  PressableScale,
  Screen,
  SearchBar,
  SegmentedControl,
  Text,
  UserName,
} from '../../components';
import { useConversations, useUsers } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { toSummary } from '../../stores/authStore';
import { useMessageStore } from '../../stores/messageStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { User } from '../../types/models';

type Mode = 'direct' | 'group';

export function NewMessageScreen({ navigation }: ScreenProps<'NewMessage'>) {
  const t = useTheme();
  const { users, isLoading } = useUsers();
  const { all } = useConversations();
  const following = useSocialStore((s) => s.following);
  const blocked = useSettingsStore((s) => s.blockedUserIds);
  const startDirect = useMessageStore((s) => s.startDirect);
  const startGroup = useMessageStore((s) => s.startGroup);

  const [mode, setMode] = useState<Mode>('direct');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = users.filter((u) => !blocked.includes(u.id));
    if (q) return visible.filter((u) => u.name.toLowerCase().includes(q) || u.username.toLowerCase().includes(q));
    // Suggested: people you follow first.
    return [...visible].sort((a, b) => Number(!!following[b.id]) - Number(!!following[a.id]));
  }, [users, query, following, blocked]);

  const selectedUsers = useMemo(() => users.filter((u) => selected.includes(u.id)), [users, selected]);

  const onPick = (u: User) => {
    if (mode === 'direct') {
      const id = startDirect(toSummary(u), all);
      navigation.replace('Chat', { conversationId: id });
      return;
    }
    setSelected((s) => (s.includes(u.id) ? s.filter((x) => x !== u.id) : [...s, u.id]));
  };

  const createGroup = () => {
    if (selectedUsers.length < 2) {
      toast('Pick at least two people for a group', 'info');
      return;
    }
    const name = groupName.trim() || selectedUsers.map((u) => u.name.split(' ')[0]).join(', ');
    const id = startGroup(name, selectedUsers.map(toSummary));
    toast('Group created', 'success');
    navigation.replace('Chat', { conversationId: id });
  };

  return (
    <Screen
      keyboard
      footer={
        mode === 'group' ? (
          <Button
            label={selectedUsers.length < 2 ? 'Select at least 2 people' : `Create group (${selectedUsers.length})`}
            full
            disabled={selectedUsers.length < 2}
            onPress={createGroup}
          />
        ) : undefined
      }
    >
      <Header title="New message" close />
      <View style={{ paddingHorizontal: t.spacing.lg, gap: 12 }}>
        <SegmentedControl<Mode>
          value={mode}
          onChange={(m) => {
            setMode(m);
            setSelected([]);
          }}
          options={[
            { value: 'direct', label: 'Direct', icon: 'person-outline' },
            { value: 'group', label: 'New group', icon: 'people-outline' },
          ]}
        />
        {mode === 'group' ? <Input value={groupName} onChangeText={setGroupName} placeholder="Group name (optional)" icon="chatbubbles-outline" maxLength={40} /> : null}
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search people" />
        {mode === 'group' && selectedUsers.length > 0 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {selectedUsers.map((u) => (
              <PressableScale
                key={u.id}
                onPress={() => setSelected((s) => s.filter((x) => x !== u.id))}
                accessibilityLabel={`Remove ${u.name}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingLeft: 4, paddingRight: 12, borderRadius: t.radius.pill, backgroundColor: t.colors.surfaceAlt }}
              >
                <Avatar user={u} size={28} />
                <Text variant="caption">{u.name.split(' ')[0]}</Text>
                <Icon name="close" size={13} color="textMuted" />
              </PressableScale>
            ))}
          </View>
        ) : null}
        <Text variant="micro" color="textMuted" style={{ marginTop: 4 }}>
          {query.trim() ? 'Results' : 'Suggested'}
        </Text>
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={list}
        keyExtractor={(u) => u.id}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24, paddingTop: 4 }}
        ListEmptyComponent={
          isLoading ? <LoadingState /> : <EmptyState icon="search-outline" title="No people found" message="Try a different name or username." />
        }
        renderItem={({ item: u }) => {
          const isSel = selected.includes(u.id);
          return (
            <PressableScale
              onPress={() => onPick(u)}
              scaleTo={0.99}
              accessibilityLabel={mode === 'direct' ? `Message ${u.name}` : `${isSel ? 'Remove' : 'Add'} ${u.name}`}
              accessibilityState={{ selected: isSel }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 9 }}
            >
              <Avatar user={u} size={46} />
              <View style={{ flex: 1 }}>
                <UserName user={u} variant="title" />
                <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
                  @{u.username}
                  {following[u.id] ? ' · Following' : ''}
                </Text>
              </View>
              {mode === 'group' ? (
                <View
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor: isSel ? t.colors.primary : t.colors.borderStrong,
                    backgroundColor: isSel ? t.colors.primary : 'transparent',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isSel ? <Icon name="checkmark" size={15} color="onPrimary" /> : null}
                </View>
              ) : (
                <Icon name="chatbubble-outline" size={18} color="textMuted" />
              )}
            </PressableScale>
          );
        }}
      />
    </Screen>
  );
}
