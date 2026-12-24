import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, View } from 'react-native';
import {
  ActivityIcon,
  Badge,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  Divider,
  Header,
  Icon,
  Input,
  ListRow,
  MapCanvas,
  OptionRow,
  PlaceField,
  PressableScale,
  Screen,
  SegmentedControl,
  SimulatedBadge,
  Text,
  TripOfflineMapsCard,
  VisibilityPill,
  impactFeedback,
  type IconName,
} from '../../components';
import { isExpoGo, isLiveMode } from '../../config/runtime';
import { BRAND } from '../../constants/brand';
import { useMyGroups } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { ROUTE_PRESETS, planRouteBetween, type RouteKey } from '../../services/mock';
import { useActivityStore } from '../../stores/activityStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { toast } from '../../stores/toastStore';
import { getReadiness, openAppSettings, requestBackground, requestForeground, startBlocker, type TrackingReadiness } from '../../tracking/permissions';
import { useTheme } from '../../theme';
import type { ActivityType, Visibility } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels, activityVerbs, formatDateTime, formatDistance } from '../../utils/format';
import type { Place } from '../../utils/places';
import { SimRateChips, VisibilitySheet } from './components/shared';

const STATUS_ROWS: { title: string; subtitle: string; icon: IconName; value: string }[] = [
  { title: 'GPS signal', subtitle: 'Accuracy about ±6 m', icon: 'locate-outline', value: 'Strong' },
  { title: 'Location permission', subtitle: 'Needed while an activity is recording', icon: 'shield-checkmark-outline', value: 'Allowed' },
  { title: 'Battery optimisation', subtitle: 'Unrestricted so tracking is not paused', icon: 'battery-half-outline', value: 'Off' },
  { title: 'Background tracking', subtitle: 'Keeps recording with the screen locked', icon: 'layers-outline', value: 'Ready' },
];

type Tone = 'success' | 'warning' | 'danger' | 'neutral';
type StatusRow = { title: string; subtitle: string; icon: IconName; value: string; tone: Tone };

/** Live mode: the real state of location on this phone. Read without showing any permission prompt. */
function liveStatusRows(r: TrackingReadiness | null): StatusRow[] {
  if (!r) return [];
  const permission: StatusRow =
    r.foreground === 'granted'
      ? { title: 'Location permission', subtitle: 'Used only while you record or share', icon: 'shield-checkmark-outline', value: 'Allowed', tone: 'success' }
      : r.foreground === 'undetermined'
        ? { title: 'Location permission', subtitle: 'You will be asked when you start', icon: 'shield-checkmark-outline', value: 'Not asked yet', tone: 'neutral' }
        : { title: 'Location permission', subtitle: 'Recording needs location access', icon: 'shield-checkmark-outline', value: 'Denied', tone: 'danger' };
  const background: StatusRow =
    r.background === 'granted'
      ? { title: 'Background tracking', subtitle: 'Keeps recording with the screen locked', icon: 'layers-outline', value: 'Ready', tone: 'success' }
      : r.background === 'unavailable'
        ? { title: 'Background tracking', subtitle: isExpoGo ? 'Not available in Expo Go: keep the app open' : 'Not available on this device', icon: 'layers-outline', value: 'Screen-on only', tone: 'warning' }
        : { title: 'Background tracking', subtitle: 'Without "Always" access, recording stops when you leave the app', icon: 'layers-outline', value: 'Screen-on only', tone: 'warning' };
  return [
    r.servicesEnabled
      ? { title: 'Location services', subtitle: 'GPS is switched on', icon: 'locate-outline', value: 'On', tone: 'success' }
      : { title: 'Location services', subtitle: 'Turn on Location in your phone settings', icon: 'locate-outline', value: 'Off', tone: 'danger' },
    permission,
    ...(r.foreground === 'granted'
      ? [
          r.precise
            ? ({ title: 'Precise location', subtitle: 'Needed for an accurate route and distance', icon: 'navigate-outline', value: 'On', tone: 'success' } as StatusRow)
            : ({ title: 'Precise location', subtitle: 'Approximate location gives a rough, inaccurate track', icon: 'navigate-outline', value: 'Approximate', tone: 'warning' } as StatusRow),
        ]
      : []),
    background,
  ];
}

export function ActivitySetupScreen({ navigation, route }: ScreenProps<'ActivitySetup'>) {
  const t = useTheme();
  const params = route.params;
  const session = useActivityStore((s) => s.session);
  const startRecording = useActivityStore((s) => s.startRecording);
  const startLiveRecording = useActivityStore((s) => s.startLiveRecording);
  const [readiness, setReadiness] = useState<TrackingReadiness | null>(null);
  const [starting, setStarting] = useState(false);
  const [dialog, setDialog] = useState<'background' | 'denied' | 'blocked' | 'servicesOff' | null>(null);

  // Live mode: show the real location status. Reading it never triggers a permission prompt.
  const refreshReadiness = useCallback(() => {
    if (!isLiveMode) return;
    getReadiness()
      .then(setReadiness)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    refreshReadiness();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') refreshReadiness();
    });
    return () => sub.remove();
  }, [refreshReadiness]);
  const defaultVisibility = useSettingsStore((s) => s.privacy.defaultActivityVisibility);
  const simRate = useSettingsStore((s) => s.simRate);
  const setSimRate = useSettingsStore((s) => s.setSimRate);
  const { groups } = useMyGroups();
  const joinable = useMemo(() => groups.filter((g) => g.status !== 'completed'), [groups]);

  const initialGroup = joinable.find((g) => g.id === params?.groupId);
  const [type, setType] = useState<ActivityType>(params?.type ?? initialGroup?.activityType ?? 'motorcycle');
  const [mode, setMode] = useState<'solo' | 'group'>(params?.mode ?? (params?.groupId ? 'group' : 'solo'));
  const [groupId, setGroupId] = useState<string | undefined>(params?.groupId);
  const [routeKey, setRouteKey] = useState<RouteKey | undefined>(undefined);
  const [title, setTitle] = useState('');
  // Live mode: the rider enters where they are heading (never a preset route). Changeable during the trip.
  const [destination, setDestination] = useState<Place | null>(null);
  const [visibility, setVisibility] = useState<Visibility>(defaultVisibility);
  const [visSheet, setVisSheet] = useState(false);

  const presets = useMemo(
    () =>
      // The preset routes are demo data: a real recording simply records where you go.
      (isLiveMode ? [] : ROUTE_PRESETS).filter((p) => p.types.includes(type)).map((p, i) => {
        const plan = planRouteBetween(p.key, type, 800 + i);
        return { ...p, plan };
      }),
    [type],
  );
  const selected = presets.find((p) => p.key === routeKey);
  const group = joinable.find((g) => g.id === groupId);

  const changeType = (next: ActivityType) => {
    setType(next);
    if (routeKey && !ROUTE_PRESETS.some((p) => p.key === routeKey && p.types.includes(next))) setRouteKey(undefined);
  };

  const beginLive = async () => {
    setStarting(true);
    try {
      await startLiveRecording({
        type,
        title: title.trim() || (mode === 'group' && group ? group.name : undefined),
        mode,
        groupId: mode === 'group' ? groupId : undefined,
        visibility,
        destination:
          mode === 'solo' && destination
            ? { name: destination.name, latitude: destination.coord.latitude, longitude: destination.coord.longitude }
            : mode === 'group' && group
              ? { name: group.destinationName, latitude: group.destinationCoord.latitude, longitude: group.destinationCoord.longitude }
              : null,
      });
      navigation.replace('LiveTracking');
    } catch {
      toast('Could not start recording. Please try again.', 'danger');
      setStarting(false);
    }
  };

  /** Live mode: permission is requested here, at the moment the user asks to record, and nowhere earlier. */
  const startLive = async () => {
    if (starting) return;
    setStarting(true);
    let r: TrackingReadiness;
    try {
      r = await requestForeground();
    } catch {
      toast('Could not check location access on this device.', 'danger');
      setStarting(false);
      return;
    }
    setReadiness(r);
    const blocker = startBlocker(r);
    if (blocker) {
      setStarting(false);
      setDialog(blocker);
      return;
    }
    // "While using" is enough to record. Offer "Always" once, with the reason, so the recording survives a locked screen.
    if (r.background === 'undetermined' || (r.background === 'denied' && r.canAskBackground)) {
      setStarting(false);
      setDialog('background');
      return;
    }
    await beginLive();
  };

  const start = () => {
    impactFeedback(true);
    if (isLiveMode) {
      void startLive();
      return;
    }
    startRecording({
      type,
      title: title.trim() || (mode === 'group' && group ? group.name : undefined),
      mode,
      groupId: mode === 'group' ? groupId : undefined,
      routeKey,
      visibility,
      simRate,
    });
    navigation.replace('LiveTracking');
  };

  if (session) {
    return (
      <Screen>
        <Header title="Start activity" close />
        <View style={{ flex: 1, padding: t.spacing.lg, justifyContent: 'center', gap: t.spacing.lg }}>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
              <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: t.colors.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="radio-button-on" size={22} color="danger" />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="title">A recording is already in progress</Text>
                <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
                  {session.title} · {activityLabels[session.type]}
                </Text>
              </View>
            </View>
            <Text variant="bodySm" color="textSecondary" style={{ marginTop: t.spacing.md }}>
              Finish or discard the current activity before starting a new one.
            </Text>
            <Button label="Resume recording" icon="play" full size="lg" style={{ marginTop: t.spacing.lg }} onPress={() => navigation.replace('LiveTracking')} />
          </Card>
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      scroll
      keyboard
      footer={
        <Button
          label={`Start ${activityVerbs[type].toLowerCase()}`}
          icon="play"
          size="lg"
          full
          disabled={(mode === 'group' && !group) || starting}
          loading={starting}
          onPress={start}
          accessibilityLabel="Start recording"
        />
      }
      contentStyle={{ paddingBottom: t.spacing.xxl }}
    >
      <Header title="Start activity" close />
      <View style={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.xl }}>
        {/* Type */}
        <View>
          <Text variant="h3" style={{ marginBottom: t.spacing.md }}>
            Activity type
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, rowGap: t.spacing.sm + 2 }}>
            {ACTIVITY_TYPES.map((a) => {
              const active = a === type;
              return (
                <View key={a} style={{ width: '33.33%', paddingHorizontal: 5 }}>
                  <PressableScale
                    onPress={() => changeType(a)}
                    haptic
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={activityLabels[a]}
                    style={{
                      height: 92,
                      borderRadius: t.radius.lg,
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      backgroundColor: active ? t.activityColors[a] + '26' : t.colors.surface,
                      borderWidth: 1.5,
                      borderColor: active ? t.activityColors[a] : t.colors.border,
                    }}
                  >
                    <ActivityIcon type={a} size={30} color={active ? undefined : t.colors.textSecondary} />
                    <Text variant="label" color={active ? 'text' : 'textSecondary'} numberOfLines={1}>
                      {activityLabels[a]}
                    </Text>
                  </PressableScale>
                </View>
              );
            })}
          </View>
        </View>

        {/* Solo / group */}
        <View>
          <Text variant="h3" style={{ marginBottom: t.spacing.md }}>
            Who is joining?
          </Text>
          <SegmentedControl
            value={mode}
            onChange={setMode}
            options={[
              { value: 'solo', label: 'Solo', icon: 'person' },
              { value: 'group', label: 'Group', icon: 'people' },
            ]}
          />
          {mode === 'group' ? (
            <Card padded={false} style={{ marginTop: t.spacing.md }}>
              {joinable.length === 0 ? (
                <View style={{ padding: t.spacing.lg }}>
                  <Text variant="bodySm" color="textSecondary">
                    You are not part of any upcoming or live group yet.
                  </Text>
                </View>
              ) : (
                joinable.map((g, i) => (
                  <View key={g.id}>
                    {i > 0 ? <Divider inset={16} /> : null}
                    <OptionRow
                      title={g.name}
                      subtitle={`${g.status === 'live' ? 'Live now' : formatDateTime(g.scheduledAt)} · ${g.participants.length} going`}
                      icon={g.status === 'live' ? 'radio' : 'calendar-outline'}
                      selected={groupId === g.id}
                      onPress={() => {
                        setGroupId(g.id);
                        setType(g.activityType);
                      }}
                    />
                  </View>
                ))
              )}
              <Divider />
              <ListRow title="Create a new group" icon="add-circle-outline" iconColor="accent" onPress={() => navigation.navigate('GroupCreate')} />
            </Card>
          ) : null}
          {mode === 'group' && !group ? (
            <Text variant="caption" color="textMuted" style={{ marginTop: t.spacing.sm }}>
              Select a group to record this activity with.
            </Text>
          ) : null}
        </View>

        {/* Live mode: start where you are, head where you choose */}
        {isLiveMode && mode === 'solo' ? (
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm, marginBottom: t.spacing.md }}>
              <Text variant="h3">Route</Text>
              <Badge label="Change any time" />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.md, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt, marginBottom: t.spacing.md }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.colors.success }} />
              <View style={{ flex: 1 }}>
                <Text variant="caption" color="textSecondary">
                  Start
                </Text>
                <Text variant="bodyMedium">Your current location</Text>
              </View>
              <Icon name="locate" size={18} color="textSecondary" />
            </View>
            <PlaceField kind="end" label="Destination" placeholder="Where are you heading?" value={destination} onChange={setDestination} />
            <Text variant="caption" color="textMuted" style={{ marginTop: t.spacing.sm }}>
              Optional. You can add or change the destination during the trip.
            </Text>
            {destination ? <TripOfflineMapsCard destination={destination.coord} destinationName={destination.name} type={type} style={{ marginTop: t.spacing.md }} /> : null}
          </View>
        ) : null}

        {/* Destination (demo sample routes) */}
        {isLiveMode ? null : (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm, marginBottom: t.spacing.md }}>
            <Text variant="h3">Destination</Text>
            <Badge label="Optional" />
          </View>
          <Card padded={false}>
            <OptionRow title="No destination" subtitle="Just record where you go" icon="infinite-outline" selected={!routeKey} onPress={() => setRouteKey(undefined)} />
            {presets.map((p) => (
              <View key={p.key}>
                <Divider inset={16} />
                <OptionRow
                  title={p.label}
                  subtitle={`${formatDistance(p.plan.distanceKm, p.plan.distanceKm >= 20 ? 0 : 1)} km planned route`}
                  icon="flag-outline"
                  selected={routeKey === p.key}
                  onPress={() => setRouteKey(p.key)}
                />
              </View>
            ))}
          </Card>
          {selected ? (
            <Card padded={false} style={{ marginTop: t.spacing.md }}>
              <MapCanvas
                style={{ height: 150 }}
                interactive={false}
                padding={26}
                routes={[{ id: 'plan', coords: selected.plan.route, color: t.activityColors[type] }]}
                markers={[
                  { id: 's', coord: selected.plan.startCoord, kind: 'start', label: selected.plan.startName },
                  { id: 'e', coord: selected.plan.destinationCoord, kind: 'end', label: selected.plan.destinationName },
                ]}
              />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, padding: t.spacing.md }}>
                <Icon name="navigate-outline" size={15} color="textSecondary" />
                <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }} numberOfLines={1}>
                  {selected.plan.startName} → {selected.plan.destinationName}
                </Text>
                <Text variant="label" tabular>
                  {formatDistance(selected.plan.distanceKm, 0)} km
                </Text>
              </View>
            </Card>
          ) : null}
        </View>
        )}

        {/* Title + visibility */}
        <View style={{ gap: t.spacing.md }}>
          <Input label="Title (optional)" value={title} onChangeText={setTitle} placeholder={`e.g. Sunday ${activityVerbs[type].toLowerCase()}`} icon="create-outline" maxLength={60} returnKeyType="done" />
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium">Visibility</Text>
                <Text variant="bodySm" color="textSecondary">
                  Who can see this activity once it is saved
                </Text>
              </View>
              <VisibilityPill visibility={visibility} onPress={() => setVisSheet(true)} />
            </View>
          </Card>
        </View>

        {/* Status */}
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.spacing.sm, marginBottom: t.spacing.md }}>
            <Text variant="h3" style={{ flexShrink: 1 }}>
              Location & tracking status
            </Text>
            {isLiveMode ? null : <SimulatedBadge />}
          </View>
          <Card padded={false}>
            {isLiveMode && !readiness ? <ListRow title="Checking location status…" icon="locate-outline" chevron={false} /> : null}
            {(isLiveMode ? liveStatusRows(readiness) : STATUS_ROWS.map((r) => ({ ...r, tone: 'success' as Tone }))).map((r, i) => (
              <View key={r.title}>
                {i > 0 ? <Divider inset={64} /> : null}
                <ListRow
                  title={r.title}
                  subtitle={r.subtitle}
                  icon={r.icon}
                  chevron={false}
                  onPress={isLiveMode && r.tone !== 'success' && r.tone !== 'neutral' ? () => void openAppSettings() : undefined}
                  right={<Badge label={r.value} tone={r.tone} icon={r.tone === 'success' ? 'checkmark-circle' : undefined} />}
                />
              </View>
            ))}
            <Divider />
            <ListRow title="How location is used" icon="information-circle-outline" onPress={() => navigation.navigate('LocationInfo')} />
          </Card>
          {isLiveMode ? (
            <Banner
              style={{ marginTop: t.spacing.md }}
              tone="info"
              icon="shield-checkmark-outline"
              title="Your location, only while you record"
              text={`${BRAND.name} reads GPS from the moment you start until you pause or finish. Nothing is collected at any other time, and the visibility above decides who can see the result.`}
            />
          ) : (
            <Banner
              style={{ marginTop: t.spacing.md }}
              tone="warning"
              icon="flask-outline"
              title="Simulated tracking"
              text="This prototype does not read your device GPS. The statuses above are illustrative and the route is generated by a local simulator."
            />
          )}
        </View>

        {/* Simulator */}
        {isLiveMode ? null : (
        <Card>
          <Text variant="bodyMedium">Simulator speed</Text>
          <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2, marginBottom: t.spacing.md }}>
            Simulated seconds per real second. Higher values let you review a long journey quickly.
          </Text>
          <SimRateChips value={simRate} onChange={setSimRate} />
        </Card>
        )}
      </View>
      <VisibilitySheet visible={visSheet} onClose={() => setVisSheet(false)} value={visibility} onChange={setVisibility} />

      {/* Live mode: permission rationale and recovery. */}
      <ConfirmDialog
        visible={dialog === 'background'}
        icon="layers-outline"
        title="Keep recording with the screen locked?"
        message={`To record while your phone is in your pocket, ${BRAND.name} needs location access set to "Always" (Android: "Allow all the time"). It is only used during a recording you started. Without it, recording works while this app stays open.`}
        confirmLabel="Continue"
        cancelLabel="Not now"
        onConfirm={async () => {
          setDialog(null);
          setStarting(true);
          const r = await requestBackground().catch(() => null);
          if (r) setReadiness(r);
          await beginLive();
        }}
        onCancel={() => {
          setDialog(null);
          void beginLive();
        }}
      />
      <ConfirmDialog
        visible={dialog === 'denied' || dialog === 'blocked'}
        icon="shield-checkmark-outline"
        title="Location access is needed to record"
        message={
          dialog === 'blocked'
            ? `Location access for ${BRAND.name} is turned off. Open Settings and allow location "While using the app" to record an activity. You can keep browsing without it.`
            : `${BRAND.name} cannot record a route without your location. You can keep browsing without it, and allow it whenever you want to record.`
        }
        confirmLabel={dialog === 'blocked' ? 'Open Settings' : 'OK'}
        cancelLabel="Cancel"
        onConfirm={() => {
          if (dialog === 'blocked') void openAppSettings();
          setDialog(null);
        }}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        visible={dialog === 'servicesOff'}
        icon="locate-outline"
        title="Turn on Location"
        message="Location is switched off for this phone, so there is no GPS to record. Turn it on in your phone's settings, then start again."
        confirmLabel="OK"
        cancelLabel="Cancel"
        onConfirm={() => setDialog(null)}
        onCancel={() => setDialog(null)}
      />
    </Screen>
  );
}
