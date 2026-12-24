import React, { useMemo, useState } from 'react';
import { Share, View } from 'react-native';
import {
  Avatar,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  Divider,
  EmptyState,
  Header,
  Icon,
  LoadingState,
  PressableScale,
  Screen,
  SearchBar,
  SectionHeader,
  Text,
  UserName,
} from '../../components';
import { BRAND } from '../../constants/brand';
import { isLiveMode } from '../../config/runtime';
import { useGroup, useUsers, useSearch } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { myRoleIn, useGroupStore } from '../../stores/groupStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Participant } from '../../types/models';
import { formatCount } from '../../utils/format';
import { JoinRequestRow, myParticipantId } from './components/liveHelpers';

export function GroupInviteScreen({ route, navigation }: ScreenProps<'GroupInvite'>) {
  const { groupId } = route.params;
  const t = useTheme();
  const { group, isLoading } = useGroup(groupId);
  const { users: suggestedUsers } = useUsers();
  const membership = useGroupStore((s) => s.membership);
  const invitedList = useGroupStore((s) => s.invited[groupId]);
  const { invite, answerRequest, removeParticipant } = useGroupStore.getState();
  const [query, setQuery] = useState('');
  // Live mode: typing searches every account, not just the suggestions.
  const { users: foundUsers } = useSearch(isLiveMode ? query.replace('@', '') : '');
  const users = isLiveMode && query.trim() ? foundUsers : suggestedUsers;
  const [codeShown, setCodeShown] = useState(false);
  const [removing, setRemoving] = useState<Participant | null>(null);

  const candidates = useMemo(() => {
    if (!group) return [];
    const q = query.trim().toLowerCase().replace('@', '');
    return users
      .filter((u) => !group.participants.some((p) => p.user.id === u.id))
      .filter((u) => !q || u.username.toLowerCase().includes(q) || u.name.toLowerCase().includes(q));
  }, [users, group, query]);

  if (isLoading && !group) {
    return (
      <Screen>
        <Header title="Invite" />
        <LoadingState />
      </Screen>
    );
  }
  if (!group) {
    return (
      <Screen>
        <Header title="Invite" />
        <EmptyState icon="people-outline" title="Group not found" action="Browse groups" onAction={() => navigation.replace('GroupList')} />
      </Screen>
    );
  }

  const isOrganiser = myRoleIn(group, membership) === 'organiser';
  const invited = [...(invitedList ?? []), ...(group.invited ?? [])];
  const link = `https://${BRAND.name.toLowerCase()}.example/join/${group.inviteCode}`;
  const full = group.participants.length >= group.participantLimit;

  return (
    <Screen scroll keyboard safeBottom>
      <Header title="Invite riders" subtitle={group.name} />
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        {/* Link */}
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 40, height: 40, borderRadius: t.radius.sm, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="link" size={20} color="accent" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="title">{isLiveMode ? 'Invite code' : 'Shareable invite link'}</Text>
              <Text variant="caption" color="textSecondary" numberOfLines={1}>
                {isLiveMode ? (group.inviteCode ? 'Share the code. Riders enter it in the Group rides search to join.' : 'Join the ride to see its invite code.') : link}
              </Text>
            </View>
          </View>
          {codeShown ? (
            <View style={{ marginTop: 12, paddingVertical: 14, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, alignItems: 'center' }}>
              <Text variant="micro" color="textMuted">
                Invite code
              </Text>
              <Text variant="statLg" selectable style={{ letterSpacing: 2, marginTop: 4 }}>
                {group.inviteCode}
              </Text>
              <Text variant="caption" color="textMuted" style={{ marginTop: 4 }}>
                Press and hold the code to copy it
              </Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <Button
              label={isLiveMode ? 'Share code' : 'Share link'}
              icon="share-outline"
              disabled={isLiveMode && !group.inviteCode}
              onPress={() =>
                Share.share({ message: isLiveMode ? `Join “${group.name}” on ${BRAND.name}. Open Group rides and search for the invite code ${group.inviteCode}` : `Join “${group.name}” on ${BRAND.name}: ${link}` }).catch(() => undefined)
              }
              style={{ flex: 1 }}
            />
            <Button
              label={codeShown ? 'Hide code' : 'Show code'}
              icon="qr-code-outline"
              variant="secondary"
              onPress={() => {
                setCodeShown((v) => !v);
                if (!codeShown) toast('Invite code ready to share');
              }}
              style={{ flex: 1 }}
            />
          </View>
          <Text variant="caption" color="textMuted" style={{ marginTop: 10 }}>
            {isLiveMode
              ? 'Anyone with the code can join until the ride is full, unless the organiser removed them.'
              : group.visibility === 'public'
                ? 'Anyone with the link can join until the group is full.'
                : 'People who open the link send a join request for you to approve.'}
          </Text>
        </Card>

        {/* Requests */}
        {isOrganiser ? (
          <>
            <SectionHeader title="Join requests" subtitle={group.joinRequests.length > 0 ? `${group.joinRequests.length} waiting for your decision` : undefined} style={{ marginTop: 22 }} />
            {group.joinRequests.length > 0 ? (
              <Card>
                {group.joinRequests.map((r, i) => (
                  <View key={r.id}>
                    {i > 0 ? <Divider /> : null}
                    <JoinRequestRow
                      request={r}
                      onOpenProfile={() => navigation.push('UserProfile', { userId: r.user.id })}
                      onAnswer={(a) => {
                        if (a === 'approved' && full) {
                          toast('The group is full. Remove someone first.', 'danger');
                          return;
                        }
                        answerRequest(r.id, a);
                        toast(a === 'approved' ? `${r.user.name} joined the group` : `Request from ${r.user.name} rejected`, a === 'approved' ? 'success' : 'default');
                      }}
                    />
                  </View>
                ))}
              </Card>
            ) : (
              <Card>
                <Text variant="bodySm" color="textSecondary">
                  No pending requests. New requests appear here and in your notifications.
                </Text>
              </Card>
            )}
          </>
        ) : null}

        {/* Username invite */}
        <SectionHeader title="Invite by username" style={{ marginTop: 22 }} />
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search by name or @username" />
      </View>

      <View style={{ marginTop: 6 }}>
        {candidates.map((u) => {
          const done = invited.some((i) => i.id === u.id);
          return (
            <View key={u.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 9 }}>
              <Avatar user={u} size={44} onPress={() => navigation.push('UserProfile', { userId: u.id })} />
              <View style={{ flex: 1 }}>
                <UserName user={u} variant="title" />
                <Text variant="caption" color="textSecondary" numberOfLines={1}>
                  @{u.username} · {formatCount(u.followers)} followers
                </Text>
              </View>
              <Button
                label={done ? 'Invited' : 'Invite'}
                icon={done ? 'checkmark' : undefined}
                size="sm"
                variant={done ? 'secondary' : 'primary'}
                disabled={done}
                onPress={() => {
                  invite(groupId, { id: u.id, username: u.username, name: u.name, avatarSeed: u.avatarSeed, avatarUri: u.avatarUri, isVerified: u.isVerified });
                  toast(isLiveMode ? `Invitation sent to ${u.name}` : `Invitation sent to ${u.name} (demo)`, 'success');
                }}
              />
            </View>
          );
        })}
        {candidates.length === 0 ? (
          <EmptyState
            icon="search-outline"
            title={query.trim() ? 'No one found' : 'Everyone is already here'}
            message={query.trim() ? `No rider matches “${query.trim()}”.` : 'All suggested riders are already part of this group.'}
            action={query.trim() ? 'Clear search' : undefined}
            onAction={() => setQuery('')}
            style={{ paddingVertical: 28 }}
          />
        ) : null}
      </View>

      {/* Current participants */}
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        <SectionHeader title="In the group" subtitle={`${group.participants.length} of ${group.participantLimit}`} style={{ marginTop: 18 }} />
        <Card padded={false}>
          {group.participants.map((p, i) => (
            <View key={p.id}>
              {i > 0 ? <Divider inset={64} /> : null}
              <PressableScale onPress={() => navigation.push('UserProfile', { userId: p.user.id })} scaleTo={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 }}>
                <Avatar user={p.user} size={38} />
                <View style={{ flex: 1 }}>
                  <UserName user={p.user} variant="label" />
                  <Text variant="caption" color="textMuted">
                    {p.role === 'organiser' ? 'Organiser' : 'Member'}
                    {p.id === myParticipantId(group) ? ' · you' : ''}
                  </Text>
                </View>
                {isOrganiser && p.id !== myParticipantId(group) && group.status !== 'completed' ? (
                  <Button label="Remove" size="sm" variant="dangerSoft" onPress={() => setRemoving(p)} />
                ) : null}
              </PressableScale>
            </View>
          ))}
        </Card>
        <Banner
          style={{ marginTop: 16 }}
          tone="info"
          text={isLiveMode ? 'Invited riders get a notification and can accept from the ride page. Only the organiser can send invitations.' : 'Invitations in this prototype are stored on your device. No message is sent to the invited riders.'}
        />
      </View>

      <ConfirmDialog
        visible={removing !== null}
        title={`Remove ${removing?.user.name ?? 'participant'}?`}
        message="They will no longer see this group, its chat or the live map."
        confirmLabel="Remove"
        danger
        icon="person-remove-outline"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) {
            removeParticipant(groupId, removing.id);
            toast(`${removing.user.name} was removed from the group`);
          }
          setRemoving(null);
        }}
      />
    </Screen>
  );
}
