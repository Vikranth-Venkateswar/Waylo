import React, { useState } from 'react';
import { View } from 'react-native';
import { Avatar, Banner, Button, Card, ConfirmDialog, Divider, EmptyState, SearchBar, Text, UserName } from '../../components';
import { useBlockCandidates, useBlockedUsers } from '../../hooks/queries';
import { useSettingsStore } from '../../stores/settingsStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { User } from '../../types/models';
import { SettingsPage } from './SettingsPage';

export function BlockedUsersScreen() {
  const t = useTheme();
  const { users: blocked } = useBlockedUsers();
  const block = useSettingsStore((s) => s.blockUser);
  const unblock = useSettingsStore((s) => s.unblockUser);
  const [query, setQuery] = useState('');
  const [confirm, setConfirm] = useState<{ user: User; action: 'block' | 'unblock' } | null>(null);

  const results = useBlockCandidates(query);

  const row = (u: User, action: 'block' | 'unblock') => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.sm + 2 }}>
      <Avatar user={u} size={42} />
      <View style={{ flex: 1 }}>
        <UserName user={u} variant="title" />
        <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
          @{u.username}
        </Text>
      </View>
      <Button label={action === 'block' ? 'Block' : 'Unblock'} size="sm" variant={action === 'block' ? 'dangerSoft' : 'secondary'} onPress={() => setConfirm({ user: u, action })}
        accessibilityLabel={`${action === 'block' ? 'Block' : 'Unblock'} ${u.name}`}
      />
    </View>
  );

  return (
    <SettingsPage title="Blocked users" subtitle={blocked.length > 0 ? `${blocked.length} blocked` : undefined} keyboard>
      <Banner
        tone="info"
        icon="ban-outline"
        text="Blocked people can't message you, and their posts and conversations are hidden from your feed and inbox. They are not told that you blocked them."
      />

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          Blocked
        </Text>
        {blocked.length === 0 ? (
          <Card>
            <EmptyState icon="happy-outline" title="Nobody is blocked" message="People you block will be listed here." style={{ paddingVertical: t.spacing.xl }} />
          </Card>
        ) : (
          <Card padded={false}>
            {blocked.map((u, i) => (
              <View key={u.id}>
                {i > 0 ? <Divider inset={70} /> : null}
                {row(u, 'unblock')}
              </View>
            ))}
          </Card>
        )}
      </View>

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          Block someone
        </Text>
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search by name or username" />
        {query.trim() ? (
          results.length > 0 ? (
            <Card padded={false} style={{ marginTop: t.spacing.sm }}>
              {results.map((u, i) => (
                <View key={u.id}>
                  {i > 0 ? <Divider inset={70} /> : null}
                  {row(u, 'block')}
                </View>
              ))}
            </Card>
          ) : (
            <Text variant="bodySm" color="textMuted" align="center" style={{ marginTop: t.spacing.lg }}>
              No matching people.
            </Text>
          )
        ) : null}
      </View>

      <ConfirmDialog
        visible={!!confirm}
        title={confirm ? `${confirm.action === 'block' ? 'Block' : 'Unblock'} ${confirm.user.name}?` : ''}
        message={
          confirm?.action === 'block'
            ? 'Their posts and messages will be hidden from you. You can unblock them here at any time.'
            : 'Their posts and messages will be visible to you again.'
        }
        confirmLabel={confirm?.action === 'block' ? 'Block' : 'Unblock'}
        danger={confirm?.action === 'block'}
        icon="ban-outline"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.action === 'block') {
            block(confirm.user.id);
            toast(`${confirm.user.name} blocked`);
            setQuery('');
          } else {
            unblock(confirm.user.id);
            toast(`${confirm.user.name} unblocked`, 'success');
          }
          setConfirm(null);
        }}
      />
    </SettingsPage>
  );
}
