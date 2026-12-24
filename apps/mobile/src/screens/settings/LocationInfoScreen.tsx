import React, { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { Badge, Banner, Button, Card, Icon, ListRow, Text, type IconName } from '../../components';
import { isExpoGo, isLiveMode } from '../../config/runtime';
import { SIMULATED_GPS_NOTE } from '../../constants/brand';
import { getReadiness, openAppSettings, type TrackingReadiness } from '../../tracking/permissions';
import type { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

function Point({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: t.spacing.md, paddingVertical: t.spacing.sm }}>
      <View style={{ width: 36, height: 36, borderRadius: t.radius.sm, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color="accent" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyMedium">{title}</Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
          {text}
        </Text>
      </View>
    </View>
  );
}

function describe(r: TrackingReadiness | null): { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral'; text: string; settings: boolean } {
  if (!r) return { label: 'Checking…', tone: 'neutral', text: 'Reading the location settings of this phone.', settings: false };
  if (!r.servicesEnabled) return { label: 'Location off', tone: 'danger', text: 'Location is switched off for the whole phone, so nothing can be recorded. Turn it on in your phone settings.', settings: false };
  if (r.foreground === 'undetermined') return { label: 'Not asked yet', tone: 'neutral', text: 'You will be asked for location access the first time you start recording an activity. Browsing never needs it.', settings: false };
  if (r.foreground !== 'granted') return { label: 'Denied', tone: 'danger', text: 'Location access is turned off for this app. You can browse normally; allow it in Settings when you want to record.', settings: true };
  if (!r.precise) return { label: 'Approximate', tone: 'warning', text: 'Only approximate location is allowed. Routes, distance and speed will be rough until precise location is turned on.', settings: true };
  if (r.background === 'granted') return { label: 'Always', tone: 'success', text: 'Recording continues with the screen locked. Location is still only read during a recording you started.', settings: false };
  if (r.background === 'unavailable') return { label: 'While using', tone: 'warning', text: isExpoGo ? 'Expo Go cannot record in the background: keep the app open while recording. The installed app can.' : 'Recording works while the app is open.', settings: false };
  return { label: 'While using', tone: 'warning', text: 'Recording works while the app is open and stops when you leave it. Choose "Always" in Settings to keep recording with the screen locked.', settings: true };
}

export function LocationInfoScreen({ navigation }: ScreenProps<'LocationInfo'>) {
  const t = useTheme();
  const [readiness, setReadiness] = useState<TrackingReadiness | null>(null);
  // Reads the current state only; this screen never triggers a permission prompt.
  useEffect(() => {
    if (!isLiveMode) return;
    const load = () => void getReadiness().then(setReadiness).catch(() => undefined);
    load();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') load();
    });
    return () => sub.remove();
  }, []);
  const status = describe(readiness);
  return (
    <SettingsPage title="Location & tracking">
      {isLiveMode ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <Icon name="locate-outline" size={20} />
            <Text variant="title" style={{ flex: 1 }}>
              Status on this phone
            </Text>
            <Badge label={status.label} tone={status.tone} />
          </View>
          <Text variant="bodySm" color="textSecondary" style={{ marginTop: t.spacing.sm }}>
            {status.text}
          </Text>
          {status.settings ? <Button label="Open Settings" variant="secondary" size="sm" style={{ marginTop: t.spacing.md, alignSelf: 'flex-start' }} onPress={() => void openAppSettings()} /> : null}
        </Card>
      ) : (
        <Card style={{ borderColor: t.colors.warning }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
            <Icon name="flask-outline" size={20} color="warning" />
            <Text variant="title" style={{ flex: 1 }}>
              Status in this prototype
            </Text>
            <Badge label="Not requested" tone="warning" />
          </View>
          <Text variant="bodySm" color="textSecondary" style={{ marginTop: t.spacing.sm }}>
            This build does not request location permission and never reads your device’s GPS. {SIMULATED_GPS_NOTE}
          </Text>
        </Card>
      )}

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          {isLiveMode ? 'What the app asks for' : 'What the production app will ask for'}
        </Text>
        <Card>
          <Point icon="navigate-outline" title="While using the app" text="Enough to record an activity with the screen on. This is the minimum needed to track a ride, run or drive." />
          <Point
            icon="infinite-outline"
            title="Always (background)"
            text="Needed to keep recording with the phone locked or in a pocket, and to share your position during a live group activity."
          />
          <Point icon="locate-outline" title="Precise location" text="Accurate distance, speed and stop detection need precise GPS. Approximate location is not enough for tracking." />
          <Point
            icon="logo-android"
            title="Android foreground service"
            text="While recording, Android shows a persistent notification so you always know tracking is active and can stop it from there."
          />
          <Point icon="logo-apple" title="iOS background location" text="iOS shows the blue location indicator while tracking in the background, and will periodically remind you that access is enabled." />
          <Point
            icon="battery-half-outline"
            title="Battery optimisation"
            text="Some phones pause apps aggressively. You may be asked to exempt the app from battery optimisation so long recordings are not cut short."
          />
        </Card>
      </View>

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          When location is collected
        </Text>
        <Card>
          <Point icon="radio-button-on-outline" title="Only while you record" text="From the moment you press Start until you press Finish. Pausing stops collection." />
          <Point icon="people-outline" title="Only during a live group activity" text="Your position is shared with the group while the ride is live, and stops when it ends or you leave." />
          <Point icon="close-circle-outline" title="Never otherwise" text="No passive or always-on tracking, and no location collection while you browse the feed." />
        </Card>
      </View>

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: t.spacing.sm, marginLeft: t.spacing.xs }}>
          Who can see it
        </Text>
        <Card>
          <Point icon="eye-outline" title="Live location" text="By default only participants of the same live group. You can widen this to followers or hide your marker completely." />
          <Point icon="map-outline" title="Recorded routes" text="Each activity is Public, Followers or Only me. Your default applies to new recordings and can be changed per activity." />
          <Point icon="home-outline" title="Privacy zones" text="The first and last 500 m of a route can be hidden from others so your home or workplace is not revealed." />
        </Card>
      </View>

      <SettingsGroup>
        <ListRow title="Privacy settings" subtitle="Visibility, live location audience, privacy zone" icon="lock-closed-outline" onPress={() => navigation.navigate('PrivacySettings')} />
      </SettingsGroup>

      {isLiveMode ? null : (
        <Banner tone="info" text="The permission prompts described here are not shown in this build. They will be added, with clear explanations, when real GPS tracking is implemented." />
      )}
      <Button label="Review privacy settings" variant="secondary" full onPress={() => navigation.navigate('PrivacySettings')} />
    </SettingsPage>
  );
}
