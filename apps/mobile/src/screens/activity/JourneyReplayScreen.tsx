import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AreaChart,
  Chip,
  EmptyState,
  Header,
  Icon,
  IconButton,
  LoadingState,
  MapCanvas,
  PressableScale,
  STOP_COLORS,
  STOP_ICONS,
  Screen,
  SegmentedControl,
  SimulatedBadge,
  StopBadge,
  Text,
  type MapMarker,
} from '../../components';
import { useActivity } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { useTheme } from '../../theme';
import type { Activity } from '../../types/models';
import { formatDistance, formatDuration, formatNumber, formatPace, formatSpeed, formatTime, usesPace } from '../../utils/format';
import { cumulativeKm, pointAtProgress, sliceRoute } from '../../utils/geo';

const SPEEDS = [1, 2, 4, 8];
/** Seconds a full journey takes to play back at 1×. */
const BASE_DURATION_SEC = 48;
const TICK_MS = 50;

/** Interpolate a per-point series at a fractional progress. */
function sample(values: number[], progress: number): number {
  if (values.length === 0) return 0;
  const f = Math.max(0, Math.min(1, progress)) * (values.length - 1);
  const i = Math.floor(f);
  if (i >= values.length - 1) return values[values.length - 1];
  return values[i] + (values[i + 1] - values[i]) * (f - i);
}

/** Clock time at a route position: linear inside each segment, jumping across stops. */
function timeAt(a: Activity, progress: number): number {
  const idx = Math.max(0, Math.min(1, progress)) * (a.route.length - 1);
  if (a.segments.length === 0) {
    // No per-segment timing yet (a recording still being processed): spread the journey evenly over its duration.
    const s = new Date(a.startedAt).getTime();
    return s + (new Date(a.endedAt).getTime() - s) * Math.max(0, Math.min(1, progress));
  }
  for (const seg of a.segments) {
    if (idx <= seg.endRouteIndex) {
      const span = Math.max(1, seg.endRouteIndex - seg.startRouteIndex);
      const f = Math.max(0, Math.min(1, (idx - seg.startRouteIndex) / span));
      const s = new Date(seg.startAt).getTime();
      const e = new Date(seg.endAt).getTime();
      return s + (e - s) * f;
    }
  }
  return new Date(a.endedAt).getTime();
}

function markerInterval(km: number): number {
  if (km <= 6) return 1;
  if (km <= 15) return 2;
  if (km <= 40) return 5;
  if (km <= 90) return 10;
  if (km <= 220) return 25;
  if (km <= 450) return 50;
  return 100;
}

export function JourneyReplayScreen({ navigation, route }: ScreenProps<'JourneyReplay'>) {
  const t = useTheme();
  const c = t.colors;
  const insets = useSafeAreaInsets();
  const { activity, isLoading } = useActivity(route.params.activityId);

  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [chart, setChart] = useState<'elevation' | 'speed'>('elevation');
  const [follow, setFollow] = useState(false);
  const [selectedStop, setSelectedStop] = useState<string | null>(null);
  const [trackW, setTrackW] = useState(1);
  const trackWRef = useRef(1);
  const progressRef = useRef(0);
  // Latest values for the playback timer and the scrubber gesture.
  useLayoutEffect(() => {
    trackWRef.current = trackW;
    progressRef.current = progress;
  }, [trackW, progress]);

  // Playback loop.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const next = progressRef.current + (TICK_MS / 1000 / BASE_DURATION_SEC) * speed;
      if (next >= 1) {
        setProgress(1);
        setPlaying(false);
      } else {
        setProgress(next);
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing, speed]);

  const scrub = useMemo(
    () =>
      // The handlers read refs only when a gesture event fires, never during render.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          setPlaying(false);
          setSelectedStop(null);
          setProgress(Math.max(0, Math.min(1, e.nativeEvent.locationX / trackWRef.current)));
        },
        onPanResponderMove: (e) => setProgress(Math.max(0, Math.min(1, e.nativeEvent.locationX / trackWRef.current))),
        onPanResponderTerminationRequest: () => false,
      }),
    [],
  );

  const derived = useMemo(() => {
    if (!activity) return null;
    const cum = cumulativeKm(activity.route);
    const total = cum[cum.length - 1] || 1;
    const scale = activity.stats.distanceKm / total;
    const km = cum.map((v) => v * scale);
    const last = activity.route.length - 1;
    const step = markerInterval(activity.stats.distanceKm);
    const distanceMarkers: MapMarker[] = [];
    let nextKm = step;
    for (let i = 1; i < km.length && nextKm < activity.stats.distanceKm - step * 0.3; i++) {
      if (km[i] >= nextKm) {
        distanceMarkers.push({ id: `km${nextKm}`, coord: activity.route[i], kind: 'dot', label: `${nextKm} km`, color: c.textSecondary });
        nextKm += step;
      }
    }
    const stopProgress = activity.stops.map((s) => ({ stop: s, p: s.routeIndex / Math.max(1, last) }));
    return { km, distanceMarkers, stopProgress };
  }, [activity, c.textSecondary]);

  const travelled = useMemo(() => (activity ? sliceRoute(activity.route, progress) : []), [activity, progress]);

  if (isLoading) {
    return (
      <Screen>
        <Header title="Journey replay" />
        <LoadingState />
      </Screen>
    );
  }
  if (!activity || !derived || activity.route.length < 2) {
    return (
      <Screen>
        <Header title="Journey replay" />
        <EmptyState icon="play-circle-outline" title="Nothing to replay" message="This activity could not be found." action="Go back" onAction={() => navigation.goBack()} />
      </Screen>
    );
  }

  const a = activity;
  const color = t.activityColors[a.type];
  const pace = usesPace(a.type);
  const position = pointAtProgress(a.route, progress);
  const kmNow = sample(derived.km, progress);
  const speedNow = sample(a.speed, progress);
  const eleNow = sample(a.elevation, progress);
  const clock = new Date(timeAt(a, progress)).toISOString();
  const elapsedNow = (timeAt(a, progress) - new Date(a.startedAt).getTime()) / 1000;
  const stopCard = derived.stopProgress.find((s) => s.stop.id === selectedStop);
  const atEnd = progress >= 1;

  const jumpToStop = (id: string) => {
    const s = derived.stopProgress.find((x) => x.stop.id === id);
    if (!s) return;
    setPlaying(false);
    setProgress(s.p);
    setSelectedStop(id);
  };

  const togglePlay = () => {
    setSelectedStop(null);
    if (atEnd) {
      setProgress(0);
      setPlaying(true);
    } else {
      setPlaying((p) => !p);
    }
  };

  // Real recordings may lack an elevation (or speed) series: only offer the charts that exist.
  const showElevation = chart === 'elevation' && a.elevation.length > 1;
  const canSwitchChart = a.elevation.length > 1 && a.speed.length > 1;

  const markers: MapMarker[] = [
    ...derived.distanceMarkers,
    { id: 'start', coord: a.route[0], kind: 'start' },
    { id: 'end', coord: a.route[a.route.length - 1], kind: 'end' },
    ...a.stops.map((s, i) => ({
      id: s.id,
      coord: s.coord,
      kind: 'stop' as const,
      index: i + 1,
      color: STOP_COLORS[s.category],
      icon: STOP_ICONS[s.category],
      selected: s.id === selectedStop,
    })),
    { id: 'cursor', coord: position, kind: 'me', color },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Header title="Journey replay" subtitle={a.title} right={a.simulated ? <View style={{ marginRight: t.spacing.md }}><SimulatedBadge /></View> : undefined} />
      <MapCanvas
        style={{ flex: 1 }}
        fitTo={a.route}
        routes={[
          { id: 'full', coords: a.route, color: c.textMuted, width: 3.5, opacity: 0.55, casing: false },
          { id: 'done', coords: travelled, color, width: 5 },
        ]}
        markers={markers}
        follow={follow ? position : null}
        followZoom={5}
        onMarkerPress={(m) => {
          if (m.kind === 'stop') jumpToStop(m.id);
        }}
      >
        <View style={{ position: 'absolute', top: t.spacing.md, right: t.spacing.md }}>
          <IconButton
            icon={follow ? 'navigate' : 'navigate-outline'}
            onPress={() => setFollow((f) => !f)}
            accessibilityLabel={follow ? 'Show the whole route' : 'Follow the marker'}
            background={follow ? c.primary : c.elevated}
            color={follow ? c.onPrimary : 'text'}
            size={42}
            style={t.shadow.card}
          />
        </View>
        {stopCard ? (
          <PressableScale
            onPress={() => navigation.navigate('StopDetail', { activityId: a.id, stopId: stopCard.stop.id })}
            scaleTo={0.985}
            accessibilityLabel={`Open stop ${stopCard.stop.name}`}
            style={[{ position: 'absolute', left: t.spacing.md, right: 66, top: t.spacing.md, flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm, padding: t.spacing.sm + 2, borderRadius: t.radius.md, backgroundColor: c.elevated, borderWidth: 1, borderColor: c.border }, t.shadow.card]}
          >
            <StopBadge category={stopCard.stop.category} size={36} />
            <View style={{ flex: 1 }}>
              <Text variant="label" numberOfLines={1}>
                {stopCard.stop.name}
              </Text>
              <Text variant="caption" color="textSecondary" numberOfLines={1}>
                {formatTime(stopCard.stop.arrivedAt)} · stopped {formatDuration(stopCard.stop.durationSec)}
              </Text>
            </View>
            <Icon name="chevron-forward" size={16} color="textMuted" />
          </PressableScale>
        ) : null}
      </MapCanvas>

      {/* Control panel */}
      <View style={{ backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.border, paddingTop: t.spacing.md, paddingBottom: Math.max(insets.bottom, t.spacing.md) }}>
        <View style={{ flexDirection: 'row', paddingHorizontal: t.spacing.lg }}>
          {[
            { label: 'Time', value: formatTime(clock) },
            { label: 'Distance', value: `${formatDistance(kmNow)} km` },
            { label: pace ? 'Pace' : 'Speed', value: a.speed.length === 0 ? '—' : pace ? `${formatPace(speedNow)} /km` : `${formatSpeed(speedNow)} km/h` },
            { label: 'Elevation', value: a.elevation.length === 0 ? '—' : `${formatNumber(eleNow)} m` },
          ].map((m) => (
            <View key={m.label} style={{ flex: 1 }}>
              <Text variant="micro" color="textMuted" numberOfLines={1}>
                {m.label}
              </Text>
              <Text variant="statSm" tabular numberOfLines={1}>
                {m.value}
              </Text>
            </View>
          ))}
        </View>

        {/* Scrubber */}
        <View style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.md }} onLayout={(e) => setTrackW(Math.max(1, e.nativeEvent.layout.width))}>
          <AreaChart
            values={showElevation ? a.elevation : a.speed}
            zeroBased={!showElevation}
            color={showElevation ? c.info : color}
            cursor={progress}
            marks={derived.stopProgress.map((s) => s.p)}
            height={84}
          />
          <View style={{ height: 4, borderRadius: 2, backgroundColor: c.surfaceAlt, marginTop: 6 }}>
            <View style={{ width: `${progress * 100}%`, height: 4, borderRadius: 2, backgroundColor: color }} />
          </View>
          {/* Transparent touch layer: drag anywhere on the chart to scrub. */}
          <View
            {...scrub.panHandlers}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Journey timeline scrubber"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: t.spacing.lg, marginTop: 4 }}>
          <Text variant="caption" color="textMuted" tabular>
            {formatDuration(elapsedNow)} elapsed
          </Text>
          <Text variant="caption" color="textMuted" tabular>
            {formatDuration(a.stats.elapsedSec)} total
          </Text>
        </View>

        {/* Stops */}
        {a.stops.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: t.spacing.sm }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.sm }}>
            {a.stops.map((s, i) => (
              <Chip key={s.id} size="sm" label={`${i + 1}. ${s.name}`} selected={selectedStop === s.id} onPress={() => jumpToStop(s.id)} />
            ))}
          </ScrollView>
        ) : null}

        {/* Transport */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm + 2, paddingHorizontal: t.spacing.lg, marginTop: t.spacing.md }}>
          <IconButton
            icon="play-skip-back"
            filled
            size={44}
            accessibilityLabel="Restart"
            onPress={() => {
              setProgress(0);
              setSelectedStop(null);
            }}
          />
          <PressableScale
            onPress={togglePlay}
            haptic
            scaleTo={0.92}
            accessibilityLabel={playing ? 'Pause playback' : atEnd ? 'Play again' : 'Play journey'}
            style={[{ width: 56, height: 56, borderRadius: 28 }, t.shadow.glow]}
          >
            <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, borderRadius: 28, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={playing ? 'pause' : atEnd ? 'refresh' : 'play'} size={24} color={c.onPrimary} />
            </LinearGradient>
          </PressableScale>
          <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.surfaceAlt, borderRadius: t.radius.pill, padding: t.spacing.xs }}>
            {SPEEDS.map((sp) => {
              const active = sp === speed;
              return (
                <PressableScale
                  key={sp}
                  onPress={() => setSpeed(sp)}
                  haptic
                  accessibilityLabel={`Playback speed ${sp} times`}
                  accessibilityState={{ selected: active }}
                  style={{ flex: 1, height: 40, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? c.elevated : 'transparent' }}
                >
                  <Text variant="label" color={active ? 'text' : 'textMuted'}>
                    {sp}×
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
        {canSwitchChart ? (
          <SegmentedControl
            style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.md }}
            value={chart}
            onChange={setChart}
            options={[
              { value: 'elevation', label: 'Elevation', icon: 'trending-up' },
              { value: 'speed', label: 'Speed', icon: 'speedometer-outline' },
            ]}
          />
        ) : null}
      </View>
    </View>
  );
}
