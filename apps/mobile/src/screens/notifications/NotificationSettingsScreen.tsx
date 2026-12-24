import React from 'react';
import { View } from 'react-native';
import { Banner, ListRow, SwitchRow, type IconName } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useSettingsStore } from '../../stores/settingsStore';
import type { NotificationType } from '../../types/models';
import { SettingsGroup, SettingsPage } from '../settings/SettingsPage';

interface Item {
  type: NotificationType;
  title: string;
  subtitle: string;
  icon: IconName;
}

const GROUPS: { title: string; note?: string; items: Item[] }[] = [
  {
    title: 'Social',
    items: [
      {
        type: 'follow',
        title: 'New followers',
        subtitle: 'When someone starts following you',
        icon: 'person-add-outline',
      },
      {
        type: 'followRequest',
        title: 'Follow requests',
        subtitle: 'Requests to follow your private account',
        icon: 'person-circle-outline',
      },
      {
        type: 'like',
        title: 'Likes',
        subtitle: 'Likes on your posts and journeys',
        icon: 'heart-outline',
      },
      {
        type: 'comment',
        title: 'Comments',
        subtitle: 'Comments and replies on your posts',
        icon: 'chatbubble-outline',
      },
      {
        type: 'mention',
        title: 'Mentions',
        subtitle: 'When someone mentions you',
        icon: 'at-outline',
      },
    ],
  },
  {
    title: 'Messages',
    items: [
      {
        type: 'message',
        title: 'Messages',
        subtitle: 'Direct, group and ride chat messages',
        icon: 'paper-plane-outline',
      },
    ],
  },
  {
    title: 'Groups & safety',
    note: 'We recommend keeping separation and emergency alerts on. They exist so nobody in a group gets left behind.',
    items: [
      {
        type: 'groupInvite',
        title: 'Group invitations',
        subtitle: 'Invites to group rides and activities',
        icon: 'people-outline',
      },
      {
        type: 'joinRequest',
        title: 'Join requests',
        subtitle: 'Requests to join groups you organise',
        icon: 'enter-outline',
      },
      {
        type: 'groupUpdate',
        title: 'Group activity updates',
        subtitle: 'Ride started, checkpoints, ride completed',
        icon: 'radio-outline',
      },
      {
        type: 'separation',
        title: 'Separation alerts',
        subtitle: 'A participant has fallen behind the group',
        icon: 'git-branch-outline',
      },
      {
        type: 'emergencyDemo',
        title: 'Emergency alerts',
        subtitle: 'SOS alerts from riders in your group',
        icon: 'medkit-outline',
      },
    ],
  },
  {
    title: 'Activity',
    items: [
      {
        type: 'activityComplete',
        title: 'Activity completion',
        subtitle: 'When a recorded activity is saved',
        icon: 'flag-outline',
      },
    ],
  },
];

export function NotificationSettingsScreen() {
  const prefs = useSettingsStore((s) => s.notificationPrefs);
  const paused = useSettingsStore((s) => s.pauseAllNotifications);
  const setPref = useSettingsStore((s) => s.setNotificationPref);
  const setPauseAll = useSettingsStore((s) => s.setPauseAll);

  return (
    <SettingsPage title="Notification settings">
      <Banner
        tone="info"
        text={
          isLiveMode
            ? 'Saved to your account. Turning a type off removes it from this list and from push notifications. Emergency alerts and booking updates always reach you.'
            : 'Demo mode: these choices only filter the sample notifications on this phone.'
        }
      />
      <SettingsGroup>
        <SwitchRow
          title="Pause all"
          subtitle={
            paused
              ? 'Push notifications are paused. They still appear in this list, and emergency alerts still come through.'
              : 'Silence push notifications for a while. Emergency alerts still come through.'
          }
          icon="moon-outline"
          value={paused}
          onValueChange={setPauseAll}
        />
      </SettingsGroup>

      {GROUPS.map((g) => (
        <View key={g.title}>
          <SettingsGroup title={g.title}>
            {g.items.map((it) =>
              it.type === 'emergencyDemo' && isLiveMode ? (
                <ListRow
                  key={it.type}
                  title={it.title}
                  subtitle="SOS alerts from riders in your group. Always on, so nobody is left without help."
                  icon={it.icon}
                  value="Always on"
                />
              ) : (
                <View key={it.type} style={{ opacity: paused ? 0.55 : 1 }}>
                  <SwitchRow title={it.title} subtitle={it.subtitle} icon={it.icon} value={prefs[it.type] !== false} onValueChange={(v) => setPref(it.type, v)} disabled={paused} />
                </View>
              ),
            )}
          </SettingsGroup>
          {g.note ? <Banner tone="warning" icon="shield-checkmark-outline" text={g.note} style={{ marginTop: 10 }} /> : null}
        </View>
      ))}
    </SettingsPage>
  );
}
