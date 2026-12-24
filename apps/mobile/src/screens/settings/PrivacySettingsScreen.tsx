import * as Location from 'expo-location';
import React, { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Banner, Button, Card, ListRow, OptionRow, SwitchRow, Text, VISIBILITY_ICONS, VisibilityPill } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { usePrivacyZones } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { usersApi } from '../../services/http/users';
import { useSettingsStore, type LiveLocationAudience } from '../../stores/settingsStore';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { requestForeground } from '../../tracking/permissions';
import { useTheme } from '../../theme';
import type { Visibility } from '../../types/models';
import { SettingsGroup, SettingsPage } from './SettingsPage';

const VISIBILITY: { value: Visibility; title: string; subtitle: string }[] = [
  { value: 'public', title: 'Public', subtitle: 'Anyone can see the route, stops and stats' },
  { value: 'followers', title: 'Followers', subtitle: 'Only people who follow you can see it' },
  { value: 'private', title: 'Only me', subtitle: 'Saved to your history, hidden from everyone else' },
];

const AUDIENCE: { value: LiveLocationAudience; title: string; subtitle: string; icon: 'people-circle-outline' | 'people-outline' | 'eye-off-outline' }[] = [
  { value: 'group', title: 'Group participants only', subtitle: 'Shared only while a group activity is live', icon: 'people-circle-outline' },
  { value: 'followers', title: 'Followers', subtitle: 'Followers can also watch your live group rides', icon: 'people-outline' },
  { value: 'nobody', title: 'Nobody', subtitle: 'Your marker is hidden; you can still see the group', icon: 'eye-off-outline' },
];

/** Route sketch with the first and last stretch dimmed to illustrate the privacy zone. */
function PrivacyZoneArt({ enabled }: { enabled: boolean }) {
  const t = useTheme();
  const hidden = enabled ? t.colors.borderStrong : t.colors.accent;
  return (
    <View style={{ height: 84, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}>
      <Svg width="100%" height="100%" viewBox="0 0 300 84" preserveAspectRatio="xMidYMid meet">
        {enabled ? (
          <>
            <Circle cx={30} cy={56} r={24} fill={t.colors.textMuted} opacity={0.16} />
            <Circle cx={270} cy={26} r={24} fill={t.colors.textMuted} opacity={0.16} />
          </>
        ) : null}
        <Path d="M30 56 C44 50 50 44 56 40" stroke={hidden} strokeWidth={4} strokeLinecap="round" fill="none" strokeDasharray={enabled ? '2 7' : undefined} />
        <Path d="M56 40 C90 16 120 70 160 46 C196 24 214 52 246 36" stroke={t.colors.accent} strokeWidth={4} strokeLinecap="round" fill="none" />
        <Path d="M246 36 C256 32 262 30 270 26" stroke={hidden} strokeWidth={4} strokeLinecap="round" fill="none" strokeDasharray={enabled ? '2 7' : undefined} />
        <Circle cx={30} cy={56} r={5} fill={enabled ? t.colors.textMuted : t.colors.success} />
        <Circle cx={270} cy={26} r={5} fill={enabled ? t.colors.textMuted : t.colors.danger} />
      </Svg>
    </View>
  );
}

/**
 * Live mode: places (home, work) hidden from every route other people see.
 * Location is read once, only when the person taps the button, and the
 * coordinates are never shown or sent anywhere but the person's own account.
 */
function HiddenPlaces() {
  const { zones, refetch } = usePrivacyZones();
  const [busy, setBusy] = useState(false);

  const addHere = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ready = await requestForeground();
      if (!ready.servicesEnabled) return toast('Turn on location on your phone to add a hidden place.', 'info');
      if (ready.foreground !== 'granted') return toast('Location access is needed once to mark this place. Nothing is tracked.', 'info');
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      await usersApi.createZone({ label: `Hidden place ${zones.length + 1}`, latitude: fix.coords.latitude, longitude: fix.coords.longitude, radiusM: 500 });
      await refetch();
      toast('This place is now hidden from routes other people see.', 'success');
    } catch (e) {
      toast(errorMessage(e, 'This place could not be added. Try again.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (zoneId: string) => {
    try {
      await usersApi.deleteZone(zoneId);
      await refetch();
      toast('Hidden place removed');
    } catch (e) {
      toast(errorMessage(e, 'That place could not be removed. Try again.'), 'danger');
    }
  };

  return (
    <SettingsGroup title="Hidden places" footer="Routes are cut wherever they pass within 500 m of a hidden place, on past and future activities. Only you can see these places.">
      {zones.map((z) => (
        <ListRow key={z.id} title={z.label} subtitle={`${z.radiusM} m around this place`} icon="shield-checkmark-outline" right={<Button label="Remove" size="sm" variant="outline" onPress={() => void remove(z.id)} accessibilityLabel={`Remove ${z.label}`} />} />
      ))}
      <ListRow title={busy ? 'Finding where you are…' : 'Hide the place I am at now'} subtitle="For home, work or anywhere you start and finish" icon="add-circle-outline" onPress={() => void addHere()} />
    </SettingsGroup>
  );
}

export function PrivacySettingsScreen({ navigation }: ScreenProps<'PrivacySettings'>) {
  const t = useTheme();
  const privacy = useSettingsStore((s) => s.privacy);
  const setPrivacy = useSettingsStore((s) => s.setPrivacy);
  const blockedCount = useSettingsStore((s) => s.blockedUserIds.length);

  return (
    <SettingsPage title="Privacy">
      <SettingsGroup title="Account" footer="With a private account, new followers must be approved and your posts are hidden from Explore.">
        <SwitchRow
          title="Private account"
          subtitle={privacy.privateAccount ? 'Only approved followers see your posts' : 'Anyone can see your posts and profile'}
          icon="lock-closed-outline"
          value={privacy.privateAccount}
          onValueChange={(v) => setPrivacy({ privateAccount: v })}
        />
      </SettingsGroup>

      <SettingsGroup title="Default activity visibility" footer="Applies to new recordings. You can change any single activity from its detail screen.">
        {VISIBILITY.map((v) => (
          <OptionRow
            key={v.value}
            title={v.title}
            subtitle={v.subtitle}
            icon={VISIBILITY_ICONS[v.value]}
            selected={privacy.defaultActivityVisibility === v.value}
            onPress={() => setPrivacy({ defaultActivityVisibility: v.value })}
          />
        ))}
      </SettingsGroup>

      <Card>
        <Text variant="title">What the indicators mean</Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: t.spacing.xs, marginBottom: t.spacing.md }}>
          Every activity, route and stat shows one of these so you always know who can see it.
        </Text>
        {VISIBILITY.map((v, i) => (
          <View key={v.value} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, marginTop: i === 0 ? 0 : t.spacing.md }}>
            <View style={{ width: 104 }}>
              <VisibilityPill visibility={v.value} />
            </View>
            <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
              {v.subtitle}
            </Text>
          </View>
        ))}
      </Card>

      <SettingsGroup title="Live location" footer={
          isLiveMode
            ? 'Your position is only ever sent to members of a ride you joined, and only after you turn sharing on for that ride. This choice is kept on this device and is not applied by the server yet.'
            : 'Live location is only ever shared during a live group activity, never in the background.'
        }>
        {AUDIENCE.map((a) => (
          <OptionRow
            key={a.value}
            title={a.title}
            subtitle={a.subtitle}
            icon={a.icon}
            selected={privacy.liveLocationAudience === a.value}
            onPress={() => setPrivacy({ liveLocationAudience: a.value })}
          />
        ))}
      </SettingsGroup>

      <View style={{ gap: t.spacing.sm }}>
        <SettingsGroup title="Privacy zone">
          <SwitchRow
            title="Hide start and end of routes"
            subtitle="Trims the first and last 500 m from what others see"
            icon="home-outline"
            value={privacy.hideStartEnd}
            onValueChange={(v) => setPrivacy({ hideStartEnd: v })}
          />
        </SettingsGroup>
        <PrivacyZoneArt enabled={privacy.hideStartEnd} />
        <Text variant="caption" color="textMuted" style={{ marginHorizontal: t.spacing.xs }}>
          {privacy.hideStartEnd
            ? 'Others see the route without the stretches near where you start and finish, so your home or workplace is not revealed. You still see the full route.'
            : 'Others see your full route, including exactly where it starts and ends.'}
        </Text>
      </View>

      {isLiveMode ? <HiddenPlaces /> : null}

      <SettingsGroup title="Profile & interactions">
        <SwitchRow
          title="Show activity stats on profile"
          subtitle="Totals such as rides, distance and records"
          icon="stats-chart-outline"
          value={privacy.showActivityStatsOnProfile}
          onValueChange={(v) => setPrivacy({ showActivityStatsOnProfile: v })}
        />
        <SwitchRow
          title="Allow message requests"
          subtitle={isLiveMode && !privacy.allowMessageRequests ? 'Nobody can start a new conversation with you' : "People you don't follow can ask to message you"}
          icon="mail-outline"
          value={privacy.allowMessageRequests}
          onValueChange={(v) => setPrivacy({ allowMessageRequests: v })}
        />
        <SwitchRow
          title="Allow mentions"
          subtitle="Others can @mention you in posts and comments"
          icon="at-outline"
          value={privacy.allowMentions}
          onValueChange={(v) => setPrivacy({ allowMentions: v })}
        />
      </SettingsGroup>

      <SettingsGroup>
        <ListRow title="Blocked users" icon="ban-outline" value={blockedCount > 0 ? String(blockedCount) : 'None'} onPress={() => navigation.navigate('BlockedUsers')} />
        <ListRow title="Location & tracking" subtitle="What location access is used for" icon="navigate-outline" onPress={() => navigation.navigate('LocationInfo')} />
      </SettingsGroup>

      <Banner
        tone="info"
        text={
          isLiveMode
            ? 'These choices are saved to your account and enforced by the server. Two are kept on this device only for now: the live location audience (your position is shared only with ride members you choose to share with) and mentions.'
            : 'Privacy choices are saved on this device and already drive the visibility indicators across the prototype. Server-side enforcement arrives with the backend.'
        }
      />
    </SettingsPage>
  );
}
