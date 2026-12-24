import React, { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActionSheet,
  ActivityIcon,
  BottomSheet,
  Button,
  ConfirmDialog,
  DestinationSheet,
  Divider,
  EmptyState,
  Header,
  Icon,
  IconButton,
  MapCanvas,
  PressableScale,
  ProgressBar,
  STOP_COLORS,
  STOP_ICONS,
  Screen,
  SimulatedBadge,
  StopBadge,
  Text,
  impactFeedback,
  type IconName,
  type MapMarker,
  type MapRoute,
} from '../../components';
import type { ScreenProps } from '../../navigation/types';
import { sessionPosition, sessionTrail, type SessionStop } from '../../services/sim/recording';
import { useGroup } from '../../hooks/queries';
import { useActivityStore } from '../../stores/activityStore';
import type { TrackingIssue } from '../../tracking/engine';
import { openAppSettings } from '../../tracking/permissions';
import { useSettingsStore } from '../../stores/settingsStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import {
  activityLabels,
  formatClock,
  formatDistance,
  formatDuration,
  formatPace,
  formatSpeed,
  stopCategoryLabels,
  usesPace,
} from '../../utils/format';
import { haversineKm } from '../../utils/geo';
import { SIM_RATES, StopEditorSheet, type StopDraft } from './components/shared';

/** What the rider is told when real GPS recording is impaired. Shown in place of the simulator badge. */
const ISSUE_TEXT: Record<TrackingIssue, { label: string; icon: IconName; settings?: boolean }> = {
  permissionRevoked: { label: 'Location permission is off · tap to fix', icon: 'alert-circle', settings: true },
  servicesOff: { label: 'Location is switched off on this phone', icon: 'alert-circle' },
  reducedAccuracy: { label: 'Approximate location only · tap to allow precise', icon: 'alert-circle', settings: true },
  noSignal: { label: 'Waiting for GPS signal…', icon: 'locate-outline' },
  foregroundOnly: { label: 'Recording while this app is open', icon: 'phone-portrait-outline' },
};

/** Open a second modal only after the first has finished closing (iOS cannot present two at once). */
const later = (fn: () => void) => setTimeout(fn, 280);

function Metric({ label, value, unit, compact }: { label: string; value: string; unit?: string; compact: boolean }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
        <Text variant={compact ? 'statSm' : 'stat'} tabular numberOfLines={1}>
          {value}
        </Text>
        {unit ? (
          <Text variant="caption" color="textSecondary">
            {unit}
          </Text>
        ) : null}
      </View>
      <Text variant="micro" color="textMuted" numberOfLines={1} style={{ marginTop: 1 }}>
        {label}
      </Text>
    </View>
  );
}

function RoundControl({
  icon,
  label,
  onPress,
  size,
  background,
  color,
  badge,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  size: number;
  background: string;
  color: string;
  badge?: number;
}) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} scaleTo={0.92} accessibilityLabel={label} style={{ alignItems: 'center', gap: 5, minWidth: 56 }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: background, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={size * 0.42} color={color} />
        {badge ? (
          <View style={{ position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: t.colors.surface }}>
            <Text variant="micro" color="onPrimary" tabular style={{ letterSpacing: 0, lineHeight: 13 }}>
              {badge}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="caption" color="textSecondary" numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function LiveTrackingScreen({ navigation }: ScreenProps<'LiveTracking'>) {
  const t = useTheme();
  const c = t.colors;
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const compact = height < 720;

  const session = useActivityStore((s) => s.session);
  const pauseRecording = useActivityStore((s) => s.pauseRecording);
  const resumeRecording = useActivityStore((s) => s.resumeRecording);
  const finishRecording = useActivityStore((s) => s.finishRecording);
  const finishLiveRecording = useActivityStore((s) => s.finishLiveRecording);
  const [finishing, setFinishing] = useState(false);
  const discardRecording = useActivityStore((s) => s.discardRecording);
  const setSessionSimRate = useActivityStore((s) => s.setSessionSimRate);
  const confirmStop = useActivityStore((s) => s.confirmStop);
  const ignoreStop = useActivityStore((s) => s.ignoreStop);
  const addStop = useActivityStore((s) => s.addStop);
  const editStop = useActivityStore((s) => s.editStop);
  const removeStop = useActivityStore((s) => s.removeStop);
  const setSimRate = useSettingsStore((s) => s.setSimRate);

  const [panelH, setPanelH] = useState(320);
  const [menu, setMenu] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [stopsOpen, setStopsOpen] = useState(false);
  const [destOpen, setDestOpen] = useState(false);
  // A group ride's destination can change during the ride (organiser): follow the ride, not the copy taken at the start.
  const { group: rideGroup } = useGroup(session?.live && session.mode === 'group' ? (session.groupId ?? '') : '');
  const setLiveDestination = useActivityStore((s) => s.setLiveDestination);
  const [addOpen, setAddOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editing, setEditing] = useState<SessionStop | null>(null);

  const prompt = !!session?.pendingStop?.prompt;
  const promptAnim = useState(() => new Animated.Value(0))[0];
  const pulse = useState(() => new Animated.Value(1))[0];

  useEffect(() => {
    if (prompt) impactFeedback();
    Animated.timing(promptAnim, { toValue: prompt ? 1 : 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [prompt, promptAnim]);

  const recording = session?.status === 'recording';
  useEffect(() => {
    if (!recording) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.25, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [recording, pulse]);

  const plan = session?.plan;
  const progress = session?.progress ?? 0;
  // Real recording: the trail and position come from the device's GPS. Nothing is simulated.
  const live = session?.live;
  const liveTrail = live?.trail;
  const livePosition = live?.position;
  const trail = useMemo(() => (session ? sessionTrail(session) : []), [plan, progress, liveTrail]); // eslint-disable-line react-hooks/exhaustive-deps
  const position = useMemo(() => (session ? sessionPosition(session) : null), [plan, progress, livePosition]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveFit = useMemo(() => (livePosition ? [livePosition] : undefined), [livePosition]);

  if (!session || !plan || (!live && !position)) {
    return (
      <Screen>
        <Header title="Live tracking" />
        <EmptyState
          icon="navigate-circle-outline"
          title="No activity in progress"
          message="Start a ride, run or walk to see live tracking here."
          action="Start an activity"
          onAction={() => navigation.replace('ActivitySetup')}
        />
      </Screen>
    );
  }

  const paused = session.status === 'paused';
  const typeColor = t.activityColors[session.type];
  const pace = usesPace(session.type);
  const avgKmh = session.elapsedSec > 0 ? (session.distanceKm / session.elapsedSec) * 3600 : 0;
  const movingAvgKmh = session.movingSec > 0 ? (session.distanceKm / session.movingSec) * 3600 : 0;
  const fmt = (kmh: number) => (pace ? formatPace(kmh) : formatSpeed(kmh));
  const unit = pace ? '/km' : 'km/h';
  // Live: no planned route exists, so distance left is the straight line from here to the destination.
  const destCoord = live ? (rideGroup?.destinationCoord ?? session.destinationCoord) : undefined;
  const destName = live && rideGroup ? rideGroup.destinationName : session.destinationName;
  const hasDest = session.hasDestination || !!rideGroup;
  const remainingKm = live ? (destCoord && position ? haversineKm(position, destCoord) : null) : Math.max(0, session.planKm - session.distanceKm);
  const arrived = session.arrived || (!!live && remainingKm !== null && remainingKm < 0.15);
  const changeDestination = () => {
    // A group ride's destination belongs to the ride: the organiser changes it on the ride page.
    if (session.mode === 'group' && session.groupId) navigation.navigate('GroupDashboard', { groupId: session.groupId });
    else setDestOpen(true);
  };

  const acc = session.gpsAccuracyM;
  // Real GPS is rarely better than ±5 m, so live recordings use wider bands than the simulator.
  const [strong, good] = live ? [12, 30] : [6, 9];
  const gps =
    acc < 0
      ? { label: 'None', color: c.textMuted, bg: c.surfaceAlt }
      : acc <= strong
        ? { label: 'Strong', color: c.success, bg: c.successSoft }
        : acc <= good
          ? { label: 'Good', color: c.warning, bg: c.warningSoft }
          : { label: 'Weak', color: c.danger, bg: c.dangerSoft };
  const issue = live?.issue ? ISSUE_TEXT[live.issue] : live && !position ? ISSUE_TEXT.noSignal : null;

  const routes: MapRoute[] = [
    ...(live ? [] : [{ id: 'plan', coords: plan, color: c.textMuted, dashed: true, width: 3, opacity: session.hasDestination ? 0.8 : 0.35 }]),
    { id: 'trail', coords: trail, color: typeColor, width: 5 },
  ];
  const startCoord = live ? trail[0] : plan[0];
  const markers: MapMarker[] = [
    ...(startCoord ? [{ id: 'start', coord: startCoord, kind: 'start' as const }] : []),
    ...(session.hasDestination && !live ? [{ id: 'end', coord: plan[plan.length - 1], kind: 'end' as const, label: session.destinationName }] : []),
    ...(destCoord ? [{ id: 'end', coord: destCoord, kind: 'end' as const, label: destName }] : []),
    ...session.stops.map((s) => ({ id: s.id, coord: s.coord, kind: 'stop' as const, icon: STOP_ICONS[s.category], color: STOP_COLORS[s.category] })),
    ...(session.pendingStop ? [{ id: 'pending', coord: session.pendingStop.coord, kind: 'stop' as const, color: c.warning }] : []),
    ...(position ? [{ id: 'me', coord: position, kind: 'me' as const, color: paused ? c.warning : typeColor }] : []),
  ];

  const togglePause = () => {
    impactFeedback();
    if (paused) resumeRecording();
    else pauseRecording();
  };

  const finish = async () => {
    setFinishOpen(false);
    if (finishing) return;
    impactFeedback(true);
    let activity;
    if (live) {
      setFinishing(true);
      try {
        activity = await finishLiveRecording();
      } catch {
        setFinishing(false);
        toast('Could not finish the recording. Please try again.', 'danger');
        return;
      }
    } else {
      activity = finishRecording();
    }
    if (activity) navigation.replace('ActivityDetail', { activityId: activity.id, justFinished: true });
    else navigation.goBack();
  };

  const discard = () => {
    setDiscardOpen(false);
    discardRecording();
    toast('Recording discarded');
    navigation.goBack();
  };

  const changeRate = (rate: number) => {
    setSessionSimRate(rate);
    setSimRate(rate);
  };

  const onMarkerPress = (m: MapMarker) => {
    const stop = session.stops.find((s) => s.id === m.id);
    if (stop) setEditing(stop);
    else if (m.id === 'pending') setConfirmOpen(true);
  };

  const pendingDraft: StopDraft = { name: '', category: 'rest' };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <MapCanvas
        style={{ flex: 1 }}
        routes={routes}
        markers={markers}
        fitTo={live ? liveFit : plan}
        follow={position}
        followZoom={live ? 1 : session.planKm > 40 ? 7 : 4}
        bottomInset={panelH}
        topInset={insets.top + 56}
        onMarkerPress={onMarkerPress}
      />

      {/* Top overlay */}
      <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + t.spacing.sm, left: t.spacing.md, right: t.spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
          <IconButton icon="chevron-down" onPress={() => navigation.goBack()} accessibilityLabel="Minimise. Recording keeps running." background={c.elevated} size={42} style={t.shadow.card} />
          <View style={[{ flex: 1, height: 42, borderRadius: t.radius.pill, backgroundColor: c.elevated, flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.md, gap: t.spacing.sm }, t.shadow.card]}>
            <ActivityIcon type={session.type} size={18} />
            <Text variant="label" numberOfLines={1} style={{ flex: 1 }}>
              {session.title}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: t.spacing.sm, height: 24, borderRadius: t.radius.pill, backgroundColor: gps.bg }}>
              <Icon name="locate" size={11} color={gps.color} />
              <Text variant="micro" color={gps.color} tabular style={{ textTransform: 'none', letterSpacing: 0.2 }}>
                {acc < 0 ? 'GPS —' : `GPS ±${acc} m`}
              </Text>
            </View>
          </View>
          <IconButton icon="ellipsis-horizontal" onPress={() => setMenu(true)} accessibilityLabel="Recording options" background={c.elevated} size={42} style={t.shadow.card} />
        </View>
        <View pointerEvents="box-none" style={{ flexDirection: 'row', gap: 6, marginTop: t.spacing.sm, alignItems: 'center', flexWrap: 'wrap' }}>
          {live ? (
            issue ? (
              <PressableScale
                onPress={issue.settings ? () => void openAppSettings() : undefined}
                disabled={!issue.settings}
                accessibilityLabel={issue.label}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, minHeight: 26, borderRadius: t.radius.pill, backgroundColor: c.scrim }}
              >
                <Icon name={issue.icon} size={11} color={live.issue === 'foregroundOnly' ? 'textSecondary' : 'warning'} />
                <Text variant="micro" color={live.issue === 'foregroundOnly' ? 'textSecondary' : 'warning'} style={{ textTransform: 'none', letterSpacing: 0.2 }}>
                  {issue.label}
                </Text>
              </PressableScale>
            ) : null
          ) : (
            <View pointerEvents="none" style={{ backgroundColor: c.scrim, borderRadius: t.radius.pill }}>
              <SimulatedBadge label={`Simulated GPS · ×${session.simRate}`} />
            </View>
          )}
          {paused ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, minHeight: 26, borderRadius: t.radius.pill, backgroundColor: c.warning }}>
              <Icon name="pause" size={11} color={t.dark ? c.bg : c.text} />
              <Text variant="micro" color={t.dark ? c.bg : c.text}>
                Paused
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Stop detection / arrival prompts */}
      <Animated.View
        pointerEvents={prompt ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          left: t.spacing.md,
          right: t.spacing.md,
          bottom: panelH + t.spacing.md,
          opacity: promptAnim,
          transform: [{ translateY: promptAnim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
        }}
      >
        <View style={[{ borderRadius: t.radius.lg, backgroundColor: c.elevated, borderWidth: 1.5, borderColor: c.warning, padding: t.spacing.lg }, t.shadow.floating]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="pause-circle" size={22} color="warning" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="title">Possible stop detected</Text>
              <Text variant="bodySm" color="textSecondary">
                Stationary for {formatDuration(session.pendingStop?.durationSec ?? 0)} at {formatDistance(session.pendingStop?.distanceKm ?? 0)} km
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md }}>
            <Button
              label="Ignore"
              variant="secondary"
              size="sm"
              style={{ flex: 1, height: 44 }}
              onPress={() => {
                ignoreStop();
                toast('Stop ignored');
              }}
            />
            <Button label="Confirm stop" icon="checkmark" size="sm" style={{ flex: 1.4, height: 44 }} onPress={() => setConfirmOpen(true)} />
          </View>
        </View>
      </Animated.View>

      {arrived && !prompt ? (
        <View style={[{ position: 'absolute', left: t.spacing.md, right: t.spacing.md, bottom: panelH + t.spacing.md, borderRadius: t.radius.lg, backgroundColor: c.elevated, borderWidth: 1.5, borderColor: c.success, padding: t.spacing.lg, flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }, t.shadow.floating]}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="flag" size={18} color="success" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="title">You have arrived</Text>
            <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
              {destName ?? 'End of route'} · finish to save
            </Text>
          </View>
          <Button label="Finish" size="sm" onPress={() => setFinishOpen(true)} />
        </View>
      ) : null}

      {/* Bottom panel */}
      <View
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (Math.abs(h - panelH) > 2) setPanelH(h);
        }}
        style={[
          {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: c.surface,
            borderTopLeftRadius: t.radius.xl,
            borderTopRightRadius: t.radius.xl,
            borderTopWidth: 2,
            borderColor: paused ? c.warning : c.border,
            paddingTop: compact ? 10 : 14,
            paddingHorizontal: t.spacing.lg,
            paddingBottom: Math.max(insets.bottom, 10) + (compact ? 4 : 8),
          },
          t.shadow.floating,
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
          <Animated.View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: paused ? c.warning : c.danger, opacity: pulse }} />
          <Text variant="micro" color={paused ? 'warning' : 'textSecondary'}>
            {paused ? 'Paused · timer stopped' : session.currentSpeedKmh < 0.5 && !session.arrived ? 'Recording · stationary' : `Recording · ${activityLabels[session.type]}`}
          </Text>
        </View>

        <Text variant={compact ? 'statLg' : 'statXl'} tabular align="center" color={paused ? 'textSecondary' : 'text'} style={compact ? { fontSize: 44, lineHeight: 48, marginTop: 2 } : { marginTop: 2 }} accessibilityLabel={`Elapsed time ${formatClock(session.elapsedSec)}`}>
          {formatClock(session.elapsedSec)}
        </Text>

        <View style={{ flexDirection: 'row', marginTop: compact ? 6 : 10 }}>
          <Metric compact={compact} label="Distance" value={formatDistance(session.distanceKm)} unit="km" />
          <Metric compact={compact} label={pace ? 'Pace' : 'Speed'} value={fmt(session.currentSpeedKmh)} unit={unit} />
          <Metric compact={compact} label={pace ? 'Avg pace' : 'Avg speed'} value={fmt(avgKmh)} unit={unit} />
        </View>
        <Divider style={{ marginVertical: compact ? t.spacing.sm : t.spacing.sm + 2 }} />
        <View style={{ flexDirection: 'row' }}>
          <Metric compact label="Moving avg" value={fmt(movingAvgKmh)} unit={unit} />
          <Metric compact label="Moving" value={formatClock(session.movingSec)} />
          <Metric compact label="Stopped" value={formatClock(session.stoppedSec)} />
        </View>

        {live ? (
          <PressableScale onPress={changeDestination} scaleTo={0.98} accessibilityLabel={hasDest ? 'Change destination' : 'Add destination'} style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, marginTop: compact ? t.spacing.xs : t.spacing.sm, minHeight: 44 }}>
            <Icon name="flag-outline" size={15} color="textSecondary" />
            <Text variant="caption" color={hasDest ? 'textSecondary' : 'textMuted'} numberOfLines={2} style={{ flex: 1 }}>
              {hasDest
                ? `To ${destName}${remainingKm !== null ? ` · ${formatDistance(remainingKm, remainingKm >= 10 ? 0 : 1)} km away (straight line)` : ''}`
                : 'No destination · just recording'}
            </Text>
            <Text variant="label" color="primary">
              {session.mode === 'group' ? 'Ride' : hasDest ? 'Change' : 'Add'}
            </Text>
          </PressableScale>
        ) : session.hasDestination && remainingKm !== null ? (
          <View style={{ marginTop: compact ? 8 : 12 }}>
            <ProgressBar progress={session.progress} color={typeColor} height={5} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <Text variant="caption" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
                To {session.destinationName}
              </Text>
              <Text variant="caption" color="textSecondary" tabular>
                {session.arrived ? 'Arrived' : `${formatDistance(remainingKm, remainingKm >= 10 ? 0 : 1)} km left`}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: compact ? 10 : 16 }}>
          <RoundControl
            icon="add"
            label="Add stop"
            size={compact ? 46 : 50}
            background={c.surfaceAlt}
            color={c.text}
            onPress={() => (live && !position ? toast('Waiting for a GPS position before a stop can be placed', 'info') : setAddOpen(true))}
          />
          <RoundControl icon="list" label="Stops" size={compact ? 46 : 50} background={c.surfaceAlt} color={c.text} badge={session.stops.length || undefined} onPress={() => setStopsOpen(true)} />
          <RoundControl
            icon={paused ? 'play' : 'pause'}
            label={paused ? 'Resume' : 'Pause'}
            size={compact ? 62 : 70}
            background={paused ? c.primary : c.elevated}
            color={paused ? c.onPrimary : c.text}
            onPress={togglePause}
          />
          <RoundControl icon="stop" label="Finish" size={compact ? 46 : 50} background={c.danger} color={c.onPrimary} onPress={() => setFinishOpen(true)} />
          {live ? (
            <RoundControl icon="locate-outline" label="GPS" size={compact ? 46 : 50} background={c.surfaceAlt} color={c.text} onPress={() => navigation.navigate('LocationInfo')} />
          ) : (
            <RoundControl icon="speedometer-outline" label={`×${session.simRate}`} size={compact ? 46 : 50} background={c.surfaceAlt} color={c.text} onPress={() => changeRate(SIM_RATES[(SIM_RATES.indexOf(session.simRate) + 1) % SIM_RATES.length])} />
          )}
        </View>
      </View>

      {/* Sheets and dialogs */}
      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        title="Recording options"
        subtitle={live ? (live.background ? 'Recording continues with the screen locked' : 'Keep this app open while recording') : 'Simulator speed: simulated seconds per real second'}
        options={[
          ...(live ? [] : SIM_RATES.map((r) => ({ label: `Simulator speed ×${r}`, icon: 'speedometer-outline' as const, selected: session.simRate === r, onPress: () => changeRate(r) }))),
          { label: 'Minimise and keep recording', icon: 'chevron-down-circle-outline' as const, onPress: () => navigation.goBack() },
          { label: 'Discard recording', icon: 'trash-outline' as const, danger: true, onPress: () => later(() => setDiscardOpen(true)) },
        ]}
      />

      <ConfirmDialog
        visible={finishOpen}
        icon="flag"
        title="Finish activity?"
        message={`${formatDistance(session.distanceKm)} km in ${formatDuration(session.elapsedSec)} with ${session.stops.length} stop${session.stops.length === 1 ? '' : 's'}. The activity will be saved and you will see the full summary.`}
        confirmLabel="Finish"
        cancelLabel="Keep going"
        onConfirm={finish}
        onCancel={() => setFinishOpen(false)}
      />
      <ConfirmDialog
        visible={discardOpen}
        danger
        icon="trash"
        title="Discard this recording?"
        message="The route, stats and stops recorded so far will be lost. This cannot be undone."
        confirmLabel="Discard"
        onConfirm={discard}
        onCancel={() => setDiscardOpen(false)}
      />

      <StopEditorSheet
        visible={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Confirm stop"
        subtitle="Name and categorise this stop"
        initial={pendingDraft}
        submitLabel="Save stop"
        onSubmit={(d) => {
          confirmStop(d.name, d.category, d.note);
          toast(`${stopCategoryLabels[d.category]} stop saved`, 'success');
        }}
      />
      <StopEditorSheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a stop here"
        subtitle={`Marks your current position at ${formatDistance(session.distanceKm)} km`}
        submitLabel="Add stop"
        onSubmit={(d) => {
          impactFeedback();
          addStop(d.name, d.category, d.note);
          toast('Stop added', 'success');
        }}
      />
      <StopEditorSheet
        visible={!!editing}
        onClose={() => setEditing(null)}
        title="Edit stop"
        initial={editing ? { name: editing.name, category: editing.category, note: editing.note } : undefined}
        submitLabel="Save changes"
        onSubmit={(d) => {
          if (editing) editStop(editing.id, d);
          toast('Stop updated', 'success');
        }}
        onRemove={() => {
          if (editing) removeStop(editing.id);
          toast('Stop removed');
        }}
      />

      <DestinationSheet
        visible={destOpen}
        onClose={() => setDestOpen(false)}
        current={session.destinationName}
        onSave={async (p) => {
          await setLiveDestination({ name: p.name, latitude: p.coord.latitude, longitude: p.coord.longitude });
          toast(`Heading to ${p.name}`, 'success');
        }}
        onRemove={() => setLiveDestination(null)}
      />

      <BottomSheet visible={stopsOpen} onClose={() => setStopsOpen(false)} title="Stops on this activity" subtitle={`${session.stops.length} recorded · tap to edit`} scroll>
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.sm }}>
          {session.stops.length === 0 ? (
            <Text variant="bodySm" color="textSecondary" style={{ paddingVertical: t.spacing.lg }}>
              No stops yet. Stops are detected automatically when you are stationary, or you can add one yourself.
            </Text>
          ) : (
            session.stops.map((s, i) => (
              <PressableScale
                key={s.id}
                scaleTo={0.99}
                onPress={() => {
                  setStopsOpen(false);
                  later(() => setEditing(s));
                }}
                accessibilityLabel={`Edit stop ${s.name}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingVertical: t.spacing.sm + 2, borderTopWidth: i === 0 ? 0 : 1, borderTopColor: c.border }}
              >
                <StopBadge category={s.category} size={40} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyMedium" numberOfLines={1}>
                    {s.name}
                  </Text>
                  <Text variant="caption" color="textSecondary" numberOfLines={1}>
                    {stopCategoryLabels[s.category]} · {formatDistance(s.distanceKm)} km · {formatDuration(s.durationSec)}
                    {session.activeStopId === s.id ? ' · in progress' : ''} · {s.source === 'auto' ? 'auto' : 'manual'}
                  </Text>
                </View>
                <Icon name="create-outline" size={18} color="textMuted" />
              </PressableScale>
            ))
          )}
          <Button
            label="Add a stop here"
            icon="add"
            variant="secondary"
            full
            style={{ marginTop: t.spacing.md }}
            onPress={() => {
              setStopsOpen(false);
              later(() => setAddOpen(true));
            }}
          />
        </View>
      </BottomSheet>
    </View>
  );
}
