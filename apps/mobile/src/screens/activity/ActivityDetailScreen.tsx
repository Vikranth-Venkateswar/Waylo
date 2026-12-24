import { isMe } from '../../stores/authStore';
import { isLiveMode } from '../../config/runtime';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import {
  ActionSheet,
  ActivityBadge,
  AreaChart,
  Avatar,
  Banner,
  BottomSheet,
  Button,
  Card,
  ConfirmDialog,
  Divider,
  EmptyState,
  Header,
  Icon,
  Input,
  LoadingState,
  MapCanvas,
  MediaView,
  PressableScale,
  STOP_COLORS,
  STOP_ICONS,
  Screen,
  SectionHeader,
  ShareSheet,
  SimulatedBadge,
  SplitBar,
  StatGrid,
  StatTile,
  Text,
  UserName,
  VisibilityPill,
  type MapMarker,
  routeLabel,
} from '../../components';
import { BRAND, SIMULATED_GPS_NOTE } from '../../constants/brand';
import { useActivity } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { toPreview } from '../../services/mock';
import { useActivityStore } from '../../stores/activityStore';
import { errorMessage, useSocialStore } from '../../stores/socialStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import {
  activityLabels,
  activityVerbs,
  formatDateTime,
  formatDistance,
  formatDuration,
  formatNumber,
  formatPace,
  formatSpeed,
  usesPace,
} from '../../utils/format';
import { JourneyTimeline, SegmentsTable } from './components/JourneyTimeline';
import { SensorCard, VisibilitySheet } from './components/shared';

const later = (fn: () => void) => setTimeout(fn, 280);

export function ActivityDetailScreen({ navigation, route }: ScreenProps<'ActivityDetail'>) {
  const t = useTheme();
  const { activityId, justFinished } = route.params;
  const { activity, isLoading } = useActivity(activityId);
  const isLocalCopy = useActivityStore((st) => st.recorded.some((r) => r.id === activityId));
  const failure = useActivityStore((st) => st.syncFailures[activityId]);
  const isRecorded = useActivityStore((s) => s.recorded.some((a) => a.id === activityId));
  const setVisibility = useActivityStore((s) => s.setVisibility);
  const updateActivity = useActivityStore((s) => s.updateActivity);
  const deleteActivity = useActivityStore((s) => s.deleteActivity);
  const hideStartEnd = useSettingsStore((s) => s.privacy.hideStartEnd);

  const [menu, setMenu] = useState(false);
  const [share, setShare] = useState(false);
  const [visSheet, setVisSheet] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  // Finish screen: "Share to followers" starts ticked; nothing is posted until the rider taps Done.
  const [shareUnticked, setShareUnticked] = useState(false);
  const [posting, setPosting] = useState(false);
  const publishPost = useSocialStore((st) => st.publishPost);
  const createPost = useSocialStore((st) => st.createPost);

  const preview = useMemo(() => (activity ? toPreview(activity) : null), [activity]);
  const stopMarks = useMemo(
    () => (activity ? activity.stops.map((s) => s.routeIndex / Math.max(1, activity.route.length - 1)) : []),
    [activity],
  );

  if (isLoading) {
    return (
      <Screen>
        <Header title="Activity" />
        <LoadingState />
      </Screen>
    );
  }
  if (!activity || !preview) {
    return (
      <Screen>
        <Header title="Activity" />
        <EmptyState icon="alert-circle-outline" title="Activity not found" message="It may have been deleted or is no longer visible to you." action="Go back" onAction={() => navigation.goBack()} />
      </Screen>
    );
  }

  const a = activity;
  const s = a.stats;
  // Live mode: a recording that is still on its way to the server.
  const awaitingUpload = isLiveMode && isLocalCopy;
  const uploadFailed = isLiveMode && !!failure;
  const isOwner = isMe(a.user.id);
  const pace = usesPace(a.type);
  const color = t.activityColors[a.type];
  const speedFmt = (kmh: number) => (pace ? formatPace(kmh) : formatSpeed(kmh));
  const speedUnit = pace ? '/km' : 'km/h';
  // Real recordings only carry the series the device actually measured: no altitude sensor, no elevation chart.
  const hasElevationSeries = a.elevation.length > 1;
  const hasSpeedSeries = a.speed.length > 1;
  const hasRoute = a.route.length > 1;
  const noElevation = s.hasElevation === false;
  const minEle = hasElevationSeries ? Math.min(...a.elevation) : 0;
  const maxEle = hasElevationSeries ? Math.max(...a.elevation) : 0;

  const markers: MapMarker[] = [
    ...(a.route.length > 0 ? [{ id: 'start', coord: a.route[0], kind: 'start' as const }] : []),
    ...a.stops.map((st, i) => ({ id: st.id, coord: st.coord, kind: 'stop' as const, index: i + 1, color: STOP_COLORS[st.category], icon: STOP_ICONS[st.category] })),
    ...(hasRoute ? [{ id: 'end', coord: a.route[a.route.length - 1], kind: 'end' as const }] : []),
  ];

  const openStop = (stopId: string) => navigation.push('StopDetail', { activityId: a.id, stopId });

  const shareChecked = !shareUnticked && a.visibility !== 'private';
  /** Done on the finish screen: posts the journey update when ticked, then leaves the summary. */
  const finish = async () => {
    if (!shareChecked) {
      navigation.navigate('Main', { screen: 'Journey' });
      return;
    }
    if (!isLiveMode) {
      createPost({ caption: a.title, media: [], hashtags: [], category: a.type, activity: preview });
      toast('Shared with your followers', 'success');
      navigation.navigate('Main', { screen: 'Home' });
      return;
    }
    const serverId = useActivityStore.getState().serverIds[a.id] ?? a.id;
    if (!/^[0-9a-f-]{36}$/i.test(serverId)) {
      toast('Your journey is still uploading. Share it from the journey once it has synced.', 'info');
      return;
    }
    setPosting(true);
    try {
      await publishPost({ caption: a.title, media: [], hashtags: [], category: a.type, activityId: serverId });
      toast('Shared with your followers', 'success');
      navigation.navigate('Main', { screen: 'Home' });
    } catch (e) {
      toast(errorMessage(e, 'Your journey could not be shared. Try again.'), 'danger');
    } finally {
      setPosting(false);
    }
  };

  const openEdit = () => {
    setTitle(a.title);
    setDescription(a.description ?? '');
    setEditOpen(true);
  };

  return (
    <Screen scroll contentStyle={{ paddingBottom: t.spacing.huge }}>
      <Header
        title={justFinished ? 'Activity summary' : activityLabels[a.type]}
        close={justFinished}
        onBack={justFinished ? () => navigation.navigate('Main', { screen: 'Journey' }) : undefined}
        actions={[
          { icon: 'paper-plane-outline', label: 'Share activity', onPress: () => setShare(true) },
          { icon: 'ellipsis-horizontal', label: 'Activity options', onPress: () => setMenu(true) },
        ]}
      />

      {justFinished ? (
        <View style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.lg, padding: t.spacing.lg, borderRadius: t.radius.lg, backgroundColor: t.colors.heroWash, borderWidth: 1, borderColor: t.colors.accentSoft }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
            <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="trophy" size={24} color="onPrimary" />
            </LinearGradient>
            <View style={{ flex: 1 }}>
              <Text variant="h3">{activityVerbs[a.type]} complete</Text>
              <Text variant="bodySm" color="textSecondary">
                {formatDistance(s.distanceKm)} km in {formatDuration(s.elapsedSec)} · saved to your activities
              </Text>
            </View>
          </View>
          <PressableScale
            onPress={() => (a.visibility === 'private' ? setVisSheet(true) : setShareUnticked((v) => !v))}
            scaleTo={0.99}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: shareChecked }}
            accessibilityLabel="Share to followers"
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, marginTop: t.spacing.lg, padding: t.spacing.md, minHeight: 56, borderRadius: t.radius.md, backgroundColor: t.colors.surface }}
          >
            <Icon name={shareChecked ? 'checkbox' : 'square-outline'} size={22} color={shareChecked ? 'accent' : 'textMuted'} />
            <View style={{ flex: 1 }}>
              <Text variant="label">Share to followers</Text>
              <Text variant="caption" color="textSecondary">
                {a.visibility === 'private'
                  ? 'This journey is Only me. Tap to change who can see it.'
                  : `Posts this journey with its route and stats to your ${a.visibility === 'followers' ? 'followers' : "followers'"} Home feed.`}
              </Text>
            </View>
          </PressableScale>
          <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.md }}>
            <Button label={shareChecked ? 'Share & done' : 'Done'} icon={shareChecked ? 'paper-plane' : 'checkmark'} loading={posting} style={{ flex: 1 }} onPress={() => void finish()} />
            <Button label="Add photos" icon="images-outline" variant="secondary" style={{ flex: 1 }} onPress={() => navigation.navigate('CreatePost', { activityId: a.id })} />
          </View>
          <PressableScale
            onPress={() => navigation.navigate('JourneyReplay', { activityId: a.id })}
            accessibilityRole="button"
            accessibilityLabel="Replay journey"
            style={{ alignSelf: 'center', marginTop: t.spacing.xs, minHeight: 44, paddingHorizontal: t.spacing.md, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Icon name="play-circle-outline" size={16} color="accent" />
            <Text variant="label" color="accent">
              Replay journey
            </Text>
          </PressableScale>
        </View>
      ) : null}

      {/* Route map */}
      <View style={{ marginHorizontal: t.spacing.lg }}>
        <MapCanvas
          style={{ height: 250 }}
          radius={t.radius.lg}
          interactive={false}
          padding={34}
          routes={[{ id: 'route', coords: a.route, color }]}
          markers={markers}
          onMarkerPress={(m) => {
            if (m.kind === 'stop') openStop(m.id);
          }}
          onPress={() => navigation.navigate('JourneyReplay', { activityId: a.id })}
        >
          <View pointerEvents="none" style={{ position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: t.radius.pill, backgroundColor: t.colors.scrim }}>
            <Icon name="play" size={12} />
            <Text variant="caption">Tap to replay</Text>
          </View>
        </MapCanvas>
      </View>

      <View style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.lg, gap: t.spacing.xl }}>
        {/* Title block */}
        <View>
          <PressableScale onPress={() => navigation.push('UserProfile', { userId: a.user.id })} scaleTo={0.99} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar user={a.user} size={38} />
            <View style={{ flex: 1 }}>
              <UserName user={a.user} variant="label" />
              <Text variant="caption" color="textSecondary">
                {formatDateTime(a.startedAt)}
              </Text>
            </View>
            <ActivityBadge type={a.type} size={38} />
          </PressableScale>
          <Text variant="h1" style={{ marginTop: t.spacing.md }}>
            {a.title}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
            <Icon name="navigate-outline" size={14} color="textSecondary" />
            <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }} numberOfLines={1}>
              {routeLabel(a.startName, a.endName) || activityLabels[a.type]}
            </Text>
          </View>
          {a.description ? (
            <Text variant="body" color="textSecondary" style={{ marginTop: 10 }}>
              {a.description}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <VisibilityPill visibility={a.visibility} onPress={isOwner ? () => setVisSheet(true) : undefined} />
            {a.simulated ? <SimulatedBadge label="Simulated GPS" /> : null}
          </View>
          {isOwner && hideStartEnd && a.visibility !== 'private' ? (
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, alignItems: 'flex-start' }}>
              <Icon name="eye-off-outline" size={14} color="textMuted" />
              <Text variant="caption" color="textMuted" style={{ flex: 1 }}>
                Privacy zone is on: the first and last 500 m of this route are hidden from other people.
              </Text>
            </View>
          ) : null}
        </View>

        {/* Headline stats */}
        <Card>
          <View style={{ flexDirection: 'row' }}>
            <StatTile style={{ flex: 1.2 }} size="lg" label="Total distance" value={formatDistance(s.distanceKm)} unit="km" />
            <StatTile style={{ flex: 1 }} size="lg" label="Elapsed" value={formatDuration(s.elapsedSec)} />
          </View>
          <Divider style={{ marginVertical: t.spacing.lg }} />
          <StatGrid
            columns={2}
            items={[
              { label: 'Moving time', value: formatDuration(s.movingSec), icon: 'play-outline' },
              { label: 'Stopped time', value: formatDuration(s.stoppedSec), icon: 'pause-outline' },
              { label: pace ? 'Average pace' : 'Average speed', value: speedFmt(s.avgSpeedKmh), unit: speedUnit, icon: 'speedometer-outline' },
              { label: pace ? 'Moving avg pace' : 'Moving avg speed', value: speedFmt(s.movingAvgSpeedKmh), unit: speedUnit, icon: 'flash-outline' },
              { label: pace ? 'Best reliable pace' : 'Max reliable speed', value: speedFmt(s.maxSpeedKmh), unit: speedUnit, icon: 'rocket-outline' },
              { label: 'Stops', value: String(s.stopCount), icon: 'location-outline' },
              { label: 'Elevation gain', value: noElevation ? '—' : formatNumber(s.elevationGainM), unit: noElevation ? undefined : 'm', icon: 'trending-up' },
              { label: 'Elevation loss', value: noElevation ? '—' : formatNumber(s.elevationLossM), unit: noElevation ? undefined : 'm', icon: 'trending-down' },
            ]}
          />
          <Text variant="caption" color="textMuted" style={{ marginTop: 14 }}>
            {pace ? 'Best reliable pace' : 'Max reliable speed'} ignores isolated GPS spikes so a single bad fix cannot inflate it.
          </Text>
        </Card>

        {/* Moving vs stopped */}
        <Card>
          <Text variant="title" style={{ marginBottom: 12 }}>
            Moving vs stopped
          </Text>
          <SplitBar
            parts={[
              { label: 'Moving', value: s.movingSec, color, display: formatDuration(s.movingSec) },
              { label: 'Stopped', value: s.stoppedSec, color: t.colors.borderStrong, display: formatDuration(s.stoppedSec) },
            ]}
          />
        </Card>

        {/* Journey timeline */}
        <View>
          <SectionHeader title="Journey timeline" subtitle={a.stops.length > 0 ? 'Tap a stop to inspect it' : 'No stops on this activity'} />
          <Card>
            <JourneyTimeline activity={a} onStopPress={(st) => openStop(st.id)} />
          </Card>
        </View>

        {a.segments.length > 1 ? (
          <View>
            <SectionHeader title="Segments" subtitle="Distance, time and average between stops" />
            <Card>
              <SegmentsTable activity={a} />
            </Card>
          </View>
        ) : null}

        {/* Charts */}
        {hasElevationSeries ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: t.spacing.sm, marginBottom: t.spacing.md }}>
            <Text variant="title">Elevation</Text>
            <Text variant="caption" color="textSecondary">
              {formatNumber(minEle)} – {formatNumber(maxEle)} m
            </Text>
          </View>
          <AreaChart values={a.elevation} color={t.colors.info} marks={stopMarks} startLabel={a.startName} endLabel={a.endName} height={130} />
        </Card>
        ) : null}
        {hasSpeedSeries ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: t.spacing.sm, marginBottom: t.spacing.md }}>
            <Text variant="title">Speed</Text>
            <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ flexShrink: 1 }}>
              avg {formatSpeed(s.movingAvgSpeedKmh)} · max {formatSpeed(s.maxSpeedKmh)} km/h
            </Text>
          </View>
          <AreaChart values={a.speed} color={color} marks={stopMarks} zeroBased startLabel="Start" endLabel="Finish" height={130} />
          {a.stops.length > 0 ? (
            <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
              Orange dots mark stops.
            </Text>
          ) : null}
        </Card>
        ) : null}

        {a.type === 'running' || a.type === 'cycling' ? <SensorCard type={a.type} /> : null}

        {/* Photos */}
        {a.media.length > 0 ? (
          <View>
            <SectionHeader title="Photos" subtitle={`${a.media.length} from this journey`} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -t.spacing.lg }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.sm }}>
              {a.media.map((m) => (
                <MediaView key={m.id} media={m} style={{ width: 132, height: 165 }} radius={t.radius.md} />
              ))}
            </ScrollView>
          </View>
        ) : null}

        {a.simulated ? <Banner tone="warning" icon="flask-outline" title="Simulated data" text={SIMULATED_GPS_NOTE} /> : null}
        {uploadFailed ? (
          <Banner tone="warning" title="Not uploaded" text="The server did not accept this recording. It is still saved on this phone." />
        ) : awaitingUpload ? (
          <Banner
            tone="info"
            icon="cloud-upload-outline"
            title="Saved on this phone · uploading"
            text="These are the numbers measured on your phone. Speed and elevation charts and the final statistics appear once the upload has been processed."
          />
        ) : null}

        <View style={{ flexDirection: 'row', gap: t.spacing.sm }}>
          <Button label="Replay journey" icon="play" style={{ flex: 1 }} disabled={!hasRoute} onPress={() => navigation.navigate('JourneyReplay', { activityId: a.id })} />
          <Button label="Share" icon="paper-plane-outline" variant="secondary" style={{ flex: 1 }} onPress={() => setShare(true)} />
        </View>
      </View>

      <ShareSheet
        visible={share}
        onClose={() => setShare(false)}
        title="Share activity"
        attachment={{ kind: 'activity', activity: preview }}
        shareText={`${a.title} — ${formatDistance(s.distanceKm)} km in ${formatDuration(s.elapsedSec)} on ${BRAND.name}`}
      />
      <VisibilitySheet
        visible={visSheet}
        onClose={() => setVisSheet(false)}
        value={a.visibility}
        onChange={(v) => {
          setVisibility(a.id, v);
          toast('Visibility updated', 'success');
        }}
      />
      <ActionSheet
        visible={menu}
        onClose={() => setMenu(false)}
        options={[
          { label: 'Replay journey', icon: 'play-outline', onPress: () => navigation.navigate('JourneyReplay', { activityId: a.id }) },
          { label: 'Share', icon: 'paper-plane-outline', onPress: () => later(() => setShare(true)) },
          ...(isOwner
            ? [
                { label: 'Share to feed', icon: 'add-circle-outline' as const, onPress: () => navigation.navigate('CreatePost', { activityId: a.id }) },
                { label: 'Change visibility', icon: 'eye-outline' as const, onPress: () => later(() => setVisSheet(true)) },
                ...(isRecorded ? [{ label: 'Edit title and description', icon: 'create-outline' as const, onPress: () => later(openEdit) }] : []),
                { label: 'Delete activity', icon: 'trash-outline' as const, danger: true, onPress: () => later(() => setConfirmDelete(true)) },
              ]
            : [{ label: `View ${a.user.name}'s profile`, icon: 'person-outline' as const, onPress: () => navigation.push('UserProfile', { userId: a.user.id }) }]),
        ]}
      />
      <ConfirmDialog
        visible={confirmDelete}
        danger
        icon="trash"
        title="Delete this activity?"
        message="The route, stats and stops will be removed from your history."
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          deleteActivity(a.id);
          toast('Activity deleted');
          if (justFinished) navigation.navigate('Main', { screen: 'Journey' });
          else navigation.goBack();
        }}
      />
      <BottomSheet visible={editOpen} onClose={() => setEditOpen(false)} title="Edit activity" scroll>
        <View style={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.md, paddingBottom: t.spacing.sm }}>
          <Input label="Title" value={title} onChangeText={setTitle} maxLength={60} />
          <Input label="Description" value={description} onChangeText={setDescription} multiline maxLength={300} placeholder="How did it go?" />
          <Button
            label="Save"
            full
            size="lg"
            disabled={!title.trim()}
            onPress={() => {
              updateActivity(a.id, { title: title.trim(), description: description.trim() || undefined });
              setEditOpen(false);
              toast('Activity updated', 'success');
            }}
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}
