import React, { useState } from 'react';
import { isLiveMode } from '../../config/runtime';
import { View } from 'react-native';
import { Avatar, ConfirmDialog, Icon, ListRow, LogoMark, PressableScale, Text, UserName } from '../../components';
import { BRAND } from '../../constants/brand';
import type { ScreenProps } from '../../navigation/types';
import { useActivityStore } from '../../stores/activityStore';
import { useAuthStore } from '../../stores/authStore';
import { useGroupStore } from '../../stores/groupStore';
import { useMessageStore } from '../../stores/messageStore';
import { useNotificationStore } from '../../stores/notificationStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

const THEME_LABELS = { system: 'System', light: 'Light', dark: 'Dark' } as const;

export function SettingsScreen({ navigation }: ScreenProps<'Settings'>) {
  const t = useTheme();
  const me = useAuthStore((s) => s.me);
  const signOut = useAuthStore((s) => s.signOut);
  const themeMode = useSettingsStore((s) => s.themeMode);
  const blockedCount = useSettingsStore((s) => s.blockedUserIds.length);
  const isPrivate = useSettingsStore((s) => s.privacy.privateAccount);
  const savedCount = useSocialStore((s) => Object.values(s.saved).filter(Boolean).length);
  const [dialog, setDialog] = useState<'reset' | 'logout' | null>(null);

  const resetDemo = () => {
    useSocialStore.getState().reset();
    useActivityStore.getState().reset();
    useGroupStore.getState().reset();
    useMessageStore.getState().reset();
    useNotificationStore.getState().reset();
    useSettingsStore.getState().reset();
    setDialog(null);
    toast('Demo data reset to its original state', 'success');
  };

  return (
    <SettingsPage title="Settings">
      <PressableScale
        onPress={() => navigation.navigate('EditProfile')}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel="Edit profile"
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.spacing.md,
            padding: t.spacing.lg,
            borderRadius: t.radius.lg,
            backgroundColor: t.colors.surface,
            borderWidth: 1,
            borderColor: t.dark ? t.colors.border : t.colors.cardBorder,
          },
          t.dark ? null : t.shadow.card,
        ]}
      >
        <Avatar user={me} size={56} />
        <View style={{ flex: 1 }}>
          <UserName user={me} variant="h3" />
          <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
            @{me.username}
            {me.location ? ` · ${me.location}` : ''}
          </Text>
        </View>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="create-outline" size={18} color="accent" />
        </View>
      </PressableScale>

      <SettingsGroup title="Account">
        <ListRow title="Account" subtitle="Email, phone, language, units" icon="person-outline" onPress={() => navigation.navigate('AccountSettings')} />
        <ListRow title="Edit profile" subtitle="Name, bio, photo, cover" icon="create-outline" onPress={() => navigation.navigate('EditProfile')} />
        <ListRow title="Privacy" subtitle="Who sees your activities and location" icon="lock-closed-outline" value={isPrivate ? 'Private' : 'Public'} onPress={() => navigation.navigate('PrivacySettings')} />
        <ListRow title="Security" subtitle="Password, two-factor, sessions" icon="shield-checkmark-outline" onPress={() => navigation.navigate('Security')} />
      </SettingsGroup>

      <SettingsGroup title="Preferences">
        <ListRow title="Notifications" icon="notifications-outline" onPress={() => navigation.navigate('NotificationSettings')} />
        <ListRow title="Appearance" icon="color-palette-outline" value={THEME_LABELS[themeMode]} onPress={() => navigation.navigate('Appearance')} />
        <ListRow title="Location & tracking" subtitle="Permissions the app will need" icon="navigate-outline" onPress={() => navigation.navigate('LocationInfo')} />
        {isLiveMode ? <ListRow title="Offline maps" subtitle="Maps saved for rides with no signal" icon="cloud-download-outline" onPress={() => navigation.navigate('OfflineMaps')} /> : null}
      </SettingsGroup>

      <SettingsGroup title="Creator">
        <ListRow title="Creator hub" subtitle="Monetisation, earnings and withdrawals" icon="wallet-outline" onPress={() => navigation.navigate('CreatorHub')} />
      </SettingsGroup>

      {isLiveMode ? (
        <SettingsGroup title="Trips & shopping">
          <ListRow title="My bookings" subtitle="Stays, experiences and gear orders" icon="calendar-outline" onPress={() => navigation.navigate('MyBookings')} />
        </SettingsGroup>
      ) : null}

      <SettingsGroup title="Your content">
        <ListRow title="Saved posts" icon="bookmark-outline" value={savedCount > 0 ? String(savedCount) : undefined} onPress={() => navigation.navigate('SavedPosts')} />
        <ListRow title="My subscriptions" subtitle="Creators you subscribe to, renewals and payments" icon="star-outline" onPress={() => navigation.navigate('MySubscriptions')} />
        <ListRow title="Creator subscriptions" subtitle="Offer exclusive posts to paying subscribers" icon="pricetag-outline" onPress={() => navigation.navigate('SubscriptionSettings')} />
        <ListRow title="Blocked users" icon="ban-outline" value={blockedCount > 0 ? String(blockedCount) : 'None'} onPress={() => navigation.navigate('BlockedUsers')} />
      </SettingsGroup>

      <SettingsGroup title="Support">
        <ListRow title="Help & support" icon="help-buoy-outline" onPress={() => navigation.navigate('Help')} />
        <ListRow title={`About ${BRAND.name}`} icon="information-circle-outline" onPress={() => navigation.navigate('About')} />
      </SettingsGroup>

      {isLiveMode ? (
        <SettingsGroup title="Session">
          <ListRow title="Log out" icon="log-out-outline" danger onPress={() => setDialog('logout')} chevron={false} />
        </SettingsGroup>
      ) : (
        <SettingsGroup title="Prototype" footer="Reset clears likes, follows, posts, recorded activities, groups and messages created on this device.">
          <ListRow title="Reset demo data" subtitle="Restore the original sample content" icon="refresh-outline" onPress={() => setDialog('reset')} chevron={false} />
          <ListRow title="Log out" icon="log-out-outline" danger onPress={() => setDialog('logout')} chevron={false} />
        </SettingsGroup>
      )}

      <View style={{ alignItems: 'center', gap: t.spacing.xs, paddingVertical: t.spacing.sm }}>
        <LogoMark size={36} />
        <Text variant="label">
          {BRAND.name} · v{BRAND.version}
        </Text>
        <Text variant="caption" color="textMuted" align="center">
          {BRAND.phase}
        </Text>
      </View>

      <ConfirmDialog
        visible={dialog === 'reset'}
        title="Reset demo data?"
        message="Everything you created or changed in this prototype (posts, likes, follows, recorded activities, groups, messages, settings) will be cleared. Your profile and sign-in stay as they are."
        confirmLabel="Reset"
        danger
        icon="refresh-outline"
        onConfirm={resetDemo}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        visible={dialog === 'logout'}
        title="Log out?"
        message={isLiveMode ? "You'll return to the sign-in screen." : "You'll return to the sign-in screen. Local demo data stays on this device."}
        confirmLabel="Log out"
        danger
        icon="log-out-outline"
        onConfirm={() => {
          setDialog(null);
          signOut();
        }}
        onCancel={() => setDialog(null)}
      />
    </SettingsPage>
  );
}
