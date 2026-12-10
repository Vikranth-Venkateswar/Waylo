import React from 'react';
import { View } from 'react-native';
import { Banner, SwitchRow, type IconName } from '../../components';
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
      { type: 'follow', title: 'New followers', subtitle: 'When someone starts following you', icon: 'person-add-outline' },
      { type: 'followRequest', title: 'Follow requests', subtitle: 'Requests to follow your private account', icon: 'person-circle-outline' },
      { type: 'like', title: 'Likes', subtitle: 'Likes on your posts and journeys', icon: 'heart-outline' },
      { type: 'comment', title: 'Comments', subtitle: 'Comments and replies on your posts', icon: 'chatbubble-outline' },
      { type: 'mention', title: 'Mentions', subtitle: 'When someone mentions you', icon: 'at-outline' },
    ],
  },
  {
    title: 'Messages',
    items: [{ type: 'message', title: 'Messages', subtitle: 'Direct, group and ride chat messages', icon: 'paper-plane-outline' }],
  },
  {
    title: 'Groups & safety',
    note: 'We recommend keeping separation and emergency alerts on. They exist so nobody in a group gets left behind.',
    items: [
      { type: 'groupInvite', title: 'Group invitations', subtitle: 'Invites to group rides and activities', icon: 'people-outline' },
      { type: 'joinRequest', title: 'Join requests', subtitle: 'Requests to join groups you organise', icon: 'enter-outline' },
      { type: 'groupUpdate', title: 'Group activity updates', subtitle: 'Ride started, checkpoints, ride completed', icon: 'radio-outline' },
      { type: 'separation', title: 'Separation alerts', subtitle: 'A participant has fallen behind the group', icon: 'git-branch-outline' },
      { type: 'emergencyDemo', title: 'Emergency alerts', subtitle: 'Demonstration alerts in this prototype', icon: 'medkit-outline' },
    ],
  },
  {
    title: 'Activity',
    items: [{ type: 'activityComplete', title: 'Activity completion', subtitle: 'When a recorded activity is saved', icon: 'flag-outline' }],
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
        title="Prototype behaviour"
        text="Push delivery is not wired up in this build. These preferences control which notification types appear in the in-app list, and will map to push settings once the backend exists."
      />
      <SettingsGroup>
        <SwitchRow
          title="Pause all"
          subtitle={paused ? 'Paused. Your choices below are kept for when you resume.' : 'Temporarily silence every notification type'}
          icon="moon-outline"
          value={paused}
          onValueChange={setPauseAll}
        />
      </SettingsGroup>

      {GROUPS.map((g) => (
        <View key={g.title} style={{ opacity: paused ? 0.55 : 1 }}>
          <SettingsGroup title={g.title}>
            {g.items.map((it) => (
              <SwitchRow
                key={it.type}
                title={it.title}
                subtitle={it.subtitle}
                icon={it.icon}
                value={prefs[it.type] !== false}
                onValueChange={(v) => setPref(it.type, v)}
                disabled={paused}
              />
            ))}
          </SettingsGroup>
          {g.note ? <Banner tone="warning" icon="shield-checkmark-outline" text={g.note} style={{ marginTop: 10 }} /> : null}
        </View>
      ))}
    </SettingsPage>
  );
}
