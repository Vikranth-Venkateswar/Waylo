import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import {
  ActivityBadge,
  ActivityEmbed,
  ActivityIcon,
  Avatar,
  Banner,
  BottomSheet,
  Button,
  Card,
  Chip,
  ChipRow,
  EmptyState,
  Header,
  Icon,
  IconButton,
  Input,
  MediaView,
  OptionRow,
  PressableScale,
  SceneImage,
  Screen,
  SectionHeader,
  Text,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useMyActivities } from '../../hooks/queries';
import { useOwnPlan } from '../../hooks/subscriptions';
import { rupees } from '../../services/http/subscriptions';
import type { ScreenProps } from '../../navigation/types';
import { MAX_VIDEO_SECONDS, videoProblem, type ComposeMode } from '../../services/http/postKind';
import { toPreview } from '../../services/mock';
import { useActivityStore } from '../../stores/activityStore';
import { useMe } from '../../stores/authStore';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Activity, ContentCategory, Media, SceneKind } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels, formatClock, formatDistance, formatDuration, timeAgo, uid } from '../../utils/format';

const MAX_MEDIA = 6;

const MODES: { mode: ComposeMode; label: string; icon: 'images-outline' | 'aperture-outline' | 'film-outline' }[] = [
  { mode: 'post', label: 'Post', icon: 'images-outline' },
  { mode: 'story', label: 'Story', icon: 'aperture-outline' },
  { mode: 'reel', label: 'Reel', icon: 'film-outline' },
];

const SAMPLE_SCENES: { scene: SceneKind; seed: number; label: string }[] = [
  { scene: 'mountainRoad', seed: 811, label: 'Ghat road' },
  { scene: 'coast', seed: 812, label: 'Coast' },
  { scene: 'forest', seed: 813, label: 'Forest' },
  { scene: 'sunriseRun', seed: 814, label: 'Sunrise' },
  { scene: 'highway', seed: 815, label: 'Highway' },
  { scene: 'lake', seed: 816, label: 'Lake' },
  { scene: 'trail', seed: 817, label: 'Trail' },
  { scene: 'city', seed: 818, label: 'City' },
  { scene: 'desert', seed: 819, label: 'Desert' },
  { scene: 'nightRide', seed: 820, label: 'Night' },
];

const SUGGESTED_TAGS = ['weekendride', 'roadtrip', 'morningrun', 'cycling', 'hiking', 'groupride', 'ghatroads'];

const parseTags = (caption: string) => Array.from(new Set((caption.match(/#([A-Za-z0-9_]+)/g) ?? []).map((m) => m.slice(1).toLowerCase())));

export function CreatePostScreen({ route, navigation }: ScreenProps<'CreatePost'>) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const me = useMe();
  const createPost = useSocialStore((s) => s.createPost);
  const publishPost = useSocialStore((s) => s.publishPost);
  const publishStory = useSocialStore((s) => s.publishStory);
  const [posting, setPosting] = useState(false);
  const { activities } = useMyActivities();
  const presetId = route.params?.activityId;
  // Sharing an activity is always a post.
  const [mode, setModeState] = useState<ComposeMode>(presetId ? 'post' : (route.params?.mode ?? 'post'));
  const maxMedia = mode === 'post' ? MAX_MEDIA : 1;

  const [media, setMedia] = useState<Media[]>([]);
  const [caption, setCaption] = useState('');
  const [extraTags, setExtraTags] = useState<string[]>([]);
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<ContentCategory>('general');
  const [activity, setActivity] = useState<Activity | null>(null);
  const [picker, setPicker] = useState(false);
  const [picking, setPicking] = useState(false);
  const [preview, setPreview] = useState(false);
  // Exclusive content (live mode only): offered when the creator's subscription plan is on.
  const [audience, setAudience] = useState<'public' | 'subscribers'>('public');
  const { plan: ownPlan } = useOwnPlan();
  const canOfferExclusive = isLiveMode && !!ownPlan?.enabled;
  // The server does not allow an activity share to be exclusive.
  const exclusive = canOfferExclusive && audience === 'subscribers' && !activity;

  // Preselect the activity when arriving from "Share activity".
  const [presetApplied, setPresetApplied] = useState(false);
  useEffect(() => {
    if (presetApplied || !presetId) return;
    const found = activities.find((a) => a.id === presetId);
    if (!found) return;
    // Waits for the activity list to load; attach() also updates other fields.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPresetApplied(true);
    attach(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activities, presetId, presetApplied]);

  const captionTags = useMemo(() => parseTags(caption), [caption]);
  const hashtags = useMemo(() => Array.from(new Set([...captionTags, ...extraTags])), [captionTags, extraTags]);
  const cleanCaption = useMemo(() => caption.replace(/#[A-Za-z0-9_]+/g, '').replace(/\s{2,}/g, ' ').trim(), [caption]);

  function setMode(next: ComposeMode) {
    setModeState(next);
    if (next !== 'post') setActivity(null);
    setMedia((cur) => {
      if (next === 'reel') return cur.filter((m) => m.type === 'video').slice(0, 1);
      if (next === 'story') return cur.slice(0, 1);
      return cur;
    });
  }

  function attach(a: Activity) {
    setActivity(a);
    setCategory(a.type);
    setLocation((cur) => cur || a.endName);
    // Bring the activity's own photos along if nothing is selected yet.
    setMedia((cur) => (cur.length > 0 ? cur : a.media.slice(0, MAX_MEDIA).map((m) => (isLiveMode ? m : { ...m, id: uid('m') }))));
  }

  const pickFromDevice = async () => {
    // Story and reel hold one item: picking again replaces it.
    if (mode === 'post' && media.length >= maxMedia) return toast(`You can add up to ${maxMedia} photos or videos`, 'info');
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: mode === 'reel' ? ['videos'] : ['images', 'videos'],
        allowsMultipleSelection: mode === 'post',
        selectionLimit: mode === 'post' ? maxMedia - media.length : 1,
        videoMaxDuration: MAX_VIDEO_SECONDS,
        quality: 0.8,
      });
      if (!result.canceled) {
        const picked: Media[] = [];
        for (const a of result.assets) {
          const isVideo = a.type === 'video';
          const problem = isVideo ? videoProblem(a.duration) : null;
          if (problem) {
            toast(problem, 'info');
            continue;
          }
          picked.push({
            id: uid('m'),
            type: isVideo ? 'video' : 'image',
            uri: a.uri,
            durationSec: isVideo && a.duration ? Math.round(a.duration / 1000) : undefined,
            aspect: a.width && a.height ? a.width / a.height : undefined,
          });
        }
        if (picked.length > 0) setMedia((cur) => (mode === 'post' ? [...cur, ...picked].slice(0, maxMedia) : picked.slice(0, 1)));
      }
    } catch {
      toast(isLiveMode ? 'Could not open your photo library.' : 'Could not open your photo library. You can use a sample scene instead.', 'danger');
    } finally {
      setPicking(false);
    }
  };

  const toggleScene = (scene: SceneKind, seed: number) => {
    const existing = media.find((m) => m.scene === scene && m.seed === seed);
    if (existing) return setMedia((cur) => cur.filter((m) => m.id !== existing.id));
    if (media.length >= MAX_MEDIA) return toast(`You can add up to ${MAX_MEDIA} photos or videos`, 'info');
    setMedia((cur) => [...cur, { id: uid('m'), type: 'image', scene, seed }]);
  };

  // A real post can share an activity on its own; demo posts always carry a picture.
  // A story needs its one photo or video; a reel its one video (captions optional for both).
  const canPost =
    !posting &&
    (mode === 'story'
      ? media.length === 1 && isLiveMode
      : mode === 'reel'
        ? media.length === 1 && media[0].type === 'video'
        : (media.length > 0 || (isLiveMode && !!activity)) && (cleanCaption.length > 0 || !!activity));

  const submitStory = async () => {
    setPosting(true);
    try {
      await publishStory({ media: media[0], caption: caption.trim() || undefined });
      toast('Added to your story', 'success');
      navigation.navigate('Main', { screen: 'Home' });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Your story could not be shared. Try again.', 'danger');
    } finally {
      setPosting(false);
    }
  };

  const submitLive = async () => {
    // A recording made on this phone is known to the server under its own id once it has uploaded.
    const activityId = activity ? (useActivityStore.getState().serverIds[activity.id] ?? activity.id) : undefined;
    if (activityId && !/^[0-9a-f-]{36}$/i.test(activityId)) {
      toast('That activity is still uploading. Share it once it has finished syncing.', 'info');
      return;
    }
    setPosting(true);
    try {
      await publishPost({ caption: cleanCaption || (activity ? activity.title : ''), media, hashtags, location: location.trim() || undefined, category, activityId, audience: exclusive ? 'subscribers' : 'public', reel: mode === 'reel' });
      const what = mode === 'reel' ? 'reel' : 'post';
      toast(exclusive ? `Your ${what} is live for subscribers` : `Your ${what} is live`, 'success');
      navigation.navigate('Main', { screen: 'Home' });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Your post could not be shared. Try again.', 'danger');
    } finally {
      setPosting(false);
    }
  };

  const submit = () => {
    if (!canPost) return;
    if (mode === 'story') {
      void submitStory();
      return;
    }
    if (isLiveMode) {
      void submitLive();
      return;
    }
    createPost({
      caption: cleanCaption || (activity ? activity.title : ''),
      media,
      hashtags,
      location: location.trim() || undefined,
      category,
      activity: activity ? toPreview(activity) : undefined,
    });
    toast('Your post is live', 'success');
    navigation.navigate('Main', { screen: 'Home' });
  };

  const thumb = Math.min(108, (width - t.spacing.lg * 2 - 20) / 3);
  const sceneSize = (width - t.spacing.lg * 2 - 8 * 4) / 5;

  return (
    <Screen
      scroll
      keyboard
      footer={
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {mode === 'post' ? <Button label="Preview" variant="secondary" icon="eye-outline" onPress={() => setPreview(true)} disabled={media.length === 0} style={{ flex: 1 }} /> : null}
          <Button label={mode === 'story' ? 'Share to story' : mode === 'reel' ? 'Share reel' : 'Share post'} icon="arrow-up-circle-outline" onPress={submit} disabled={!canPost} loading={posting} style={{ flex: 1.4 }} />
        </View>
      }
      contentStyle={{ paddingBottom: 28 }}
    >
      <Header title={mode === 'story' ? 'New story' : mode === 'reel' ? 'New reel' : 'New post'} close />

      {/* What to make */}
      <ChipRow style={{ marginBottom: 14 }}>
        {MODES.map((m) => (
          <Chip key={m.mode} label={m.label} icon={m.icon} selected={mode === m.mode} onPress={() => setMode(m.mode)} />
        ))}
      </ChipRow>
      {mode === 'story' && !isLiveMode ? (
        <Banner tone="info" text="Stories are shared through the server. Connect the app to a server to post one." style={{ marginHorizontal: t.spacing.lg, marginBottom: 12 }} />
      ) : null}

      {/* Selected media */}
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        {media.length === 0 ? (
          <PressableScale
            onPress={pickFromDevice}
            scaleTo={0.985}
            accessibilityLabel={mode === 'reel' ? 'Choose a video from your device' : 'Choose photos or videos from your device'}
            style={{ height: 168, borderRadius: t.radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.borderStrong, backgroundColor: t.colors.heroWash, alignItems: 'center', justifyContent: 'center', gap: t.spacing.sm, paddingHorizontal: t.spacing.lg }}
          >
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={mode === 'reel' ? 'film-outline' : 'images-outline'} size={24} color="accent" />
            </View>
            <Text variant="title">{mode === 'reel' ? 'Add a video' : mode === 'story' ? 'Add a photo or video' : 'Add photos or videos'}</Text>
            <Text variant="bodySm" color="textSecondary" align="center">
              {mode === 'post' && !isLiveMode ? 'From your library, or pick a sample scene below' : `From your library · videos up to ${MAX_VIDEO_SECONDS} seconds`}
            </Text>
          </PressableScale>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginHorizontal: -t.spacing.lg }}>
            <View style={{ width: t.spacing.lg - 10 }} />
            {media.map((m, i) => (
              <View key={m.id}>
                <MediaView media={m} style={{ width: thumb, height: thumb * 1.25 }} radius={t.radius.md} showVideoBadge={false} />
                <View style={{ position: 'absolute', left: 6, bottom: 6, minWidth: 20, height: 20, borderRadius: t.radius.pill, paddingHorizontal: 6, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                  <Text variant="caption" color="#FFFFFF" style={{ fontFamily: t.fonts.bodySemi }}>
                    {m.type === 'video' ? `${media.length > 1 ? `${i + 1} · ` : ''}▶ ${m.durationSec ? formatClock(m.durationSec) : 'Video'}` : i + 1}
                  </Text>
                </View>
                <IconButton
                  icon="close"
                  size={26}
                  color="#FFFFFF"
                  background="rgba(0,0,0,0.6)"
                  onPress={() => setMedia((cur) => cur.filter((x) => x.id !== m.id))}
                  accessibilityLabel={`Remove ${m.type === 'video' ? 'video' : 'photo'} ${i + 1}`}
                  style={{ position: 'absolute', top: 6, right: 6 }}
                />
              </View>
            ))}
            {mode === 'post' && media.length < maxMedia ? (
              <PressableScale
                onPress={pickFromDevice}
                accessibilityLabel="Add more photos"
                style={{ width: thumb, height: thumb * 1.25, borderRadius: t.radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.borderStrong, alignItems: 'center', justifyContent: 'center', gap: 4 }}
              >
                <Icon name="add" size={24} color="textSecondary" />
                <Text variant="caption" color="textSecondary">
                  Add
                </Text>
              </PressableScale>
            ) : null}
            <View style={{ width: t.spacing.lg - 10 }} />
          </ScrollView>
        )}

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <Button label={mode === 'post' || media.length === 0 ? 'Library' : 'Replace'} icon="image-outline" variant="secondary" size="sm" loading={picking} onPress={pickFromDevice} />
          <Text variant="caption" color="textMuted" style={{ flex: 1, alignSelf: 'center' }}>
            {media.length}/{maxMedia} selected{mode === 'story' ? ' · disappears after 24 hours' : ''}
          </Text>
        </View>

        {/* Bundled illustrations are demo content: a real post carries the person's own photos. */}
        {isLiveMode || mode !== 'post' ? null : <SectionHeader title="Sample scenes" subtitle="Bundled illustrations — no photo access needed" style={{ marginTop: 22 }} />}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(isLiveMode || mode !== 'post' ? [] : SAMPLE_SCENES).map((s) => {
            const order = media.findIndex((m) => m.scene === s.scene && m.seed === s.seed);
            const on = order >= 0;
            return (
              <PressableScale key={s.scene} onPress={() => toggleScene(s.scene, s.seed)} scaleTo={0.94} accessibilityLabel={`${on ? 'Remove' : 'Add'} ${s.label} scene`} accessibilityState={{ selected: on }}>
                <SceneImage scene={s.scene} seed={s.seed} style={{ width: sceneSize, height: sceneSize }} radius={t.radius.sm} />
                {on ? (
                  <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: t.radius.sm, borderWidth: 2.5, borderColor: t.colors.primary, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="checkmark" size={14} color={t.colors.onPrimary} />
                    </View>
                  </View>
                ) : null}
              </PressableScale>
            );
          })}
        </View>

        {/* Caption */}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 24 }}>
          <Avatar user={me} size={38} style={{ marginTop: 6 }} />
          <Input
            containerStyle={{ flex: 1 }}
            value={caption}
            onChangeText={setCaption}
            placeholder={mode === 'story' ? 'Add a caption (optional)' : 'Write a caption… use #hashtags'}
            multiline
            maxLength={mode === 'story' ? 300 : 600}
            accessibilityLabel="Caption"
          />
        </View>
      </View>

      {mode === 'story' ? null : (
      <>
      <Text variant="label" color="textSecondary" style={{ paddingHorizontal: t.spacing.lg, marginTop: 18, marginBottom: 8 }}>
        Hashtags
      </Text>
      <ChipRow>
        {captionTags.map((tag) => (
          <Chip key={`c${tag}`} label={`#${tag}`} selected size="sm" />
        ))}
        {SUGGESTED_TAGS.filter((tag) => !captionTags.includes(tag)).map((tag) => {
          const on = extraTags.includes(tag);
          return <Chip key={tag} label={`#${tag}`} size="sm" selected={on} onPress={() => setExtraTags((cur) => (on ? cur.filter((x) => x !== tag) : [...cur, tag]))} />;
        })}
      </ChipRow>

      <Text variant="label" color="textSecondary" style={{ paddingHorizontal: t.spacing.lg, marginTop: 18, marginBottom: 8 }}>
        Category
      </Text>
      <ChipRow>
        <Chip label="General" icon="sparkles-outline" selected={category === 'general'} onPress={() => setCategory('general')} />
        {ACTIVITY_TYPES.map((type) => (
          <Chip
            key={type}
            label={activityLabels[type]}
            selected={category === type}
            onPress={() => setCategory(type)}
            leading={<ActivityIcon type={type} size={16} color={category === type ? t.colors.onPrimary : undefined} />}
          />
        ))}
      </ChipRow>

      <View style={{ paddingHorizontal: t.spacing.lg, marginTop: 18 }}>
        <Input label="Location" icon="location-outline" value={location} onChangeText={setLocation} placeholder="Add a place (optional)" maxLength={60} />
      </View>
      </>
      )}

      <View style={{ paddingHorizontal: t.spacing.lg }}>

        {isLiveMode && ownPlan && mode !== 'story' ? (
          <View style={{ marginTop: 24 }}>
            <SectionHeader title="Who can see this" />
            {canOfferExclusive ? (
              <Card padded={false}>
                <OptionRow title="Public" subtitle="Everyone can view" icon="earth-outline" selected={!exclusive} onPress={() => setAudience('public')} />
                <OptionRow
                  title="Subscribers only"
                  subtitle={activity ? 'Not available when an activity is attached' : `Only your active subscribers (${rupees(ownPlan.priceMinor, ownPlan.currency)}/month)`}
                  icon="star-outline"
                  selected={exclusive}
                  onPress={() => (activity ? toast('A shared activity cannot be subscribers-only. Remove the activity to post exclusively.', 'info') : setAudience('subscribers'))}
                />
              </Card>
            ) : (
              <Banner
                tone="info"
                icon="star-outline"
                text={ownPlan.eligible ? 'Turn on subscriptions to publish posts only your subscribers can see.' : 'Subscribers-only posts are available once your account is approved for creator monetisation.'}
                action={ownPlan.eligible ? 'Set up subscriptions' : undefined}
                onAction={ownPlan.eligible ? () => navigation.navigate('SubscriptionSettings') : undefined}
              />
            )}
            {exclusive ? (
              <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
                People who are not subscribed see a locked preview with your price. The photos and caption are not sent to them.
              </Text>
            ) : null}
          </View>
        ) : null}

        {mode !== 'post' ? null : (
        <>
        <SectionHeader title="Attach an activity" subtitle="Share the route, stats and stops with this post" style={{ marginTop: 24 }} />
        {activity ? (
          <View>
            <ActivityEmbed activity={toPreview(activity)} onPress={() => setPicker(true)} />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <Button label="Change" size="sm" variant="secondary" icon="swap-horizontal" onPress={() => setPicker(true)} />
              <Button label="Remove" size="sm" variant="dangerSoft" icon="close" onPress={() => setActivity(null)} />
            </View>
            {activity.visibility !== 'public' ? (
              <Banner
                tone="warning"
                text={`This activity is set to "${activity.visibility === 'private' ? 'Only me' : 'Followers'}". Posting it shares the summary with everyone who can see the post.`}
                style={{ marginTop: 10 }}
              />
            ) : null}
          </View>
        ) : (
          <PressableScale
            onPress={() => setPicker(true)}
            scaleTo={0.985}
            accessibilityLabel="Choose an activity to attach"
            style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: 14, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.dark ? t.colors.border : t.colors.cardBorder, ...(t.dark ? null : t.shadow.card) }}
          >
            <View style={{ width: 40, height: 40, borderRadius: t.radius.sm, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="navigate-outline" size={20} color="accent" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="bodyMedium">Choose from your activities</Text>
              <Text variant="bodySm" color="textSecondary">
                {activities.length} recorded
              </Text>
            </View>
            <Icon name="chevron-forward" size={16} color="textMuted" />
          </PressableScale>
        )}
        </>
        )}
      </View>

      {/* Activity picker */}
      <BottomSheet visible={picker} onClose={() => setPicker(false)} title="Your activities" subtitle="Pick one to share with this post" scroll>
        {activities.length === 0 ? (
          <EmptyState icon="pulse-outline" title="No activities yet" message="Record an activity and it will show up here." />
        ) : (
          activities.slice(0, 25).map((a) => {
            const on = activity?.id === a.id;
            return (
              <PressableScale
                key={a.id}
                scaleTo={0.99}
                onPress={() => {
                  attach(a);
                  setPicker(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Attach ${a.title}`}
                accessibilityState={{ selected: on }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}
              >
                <ActivityBadge type={a.type} size={42} />
                <View style={{ flex: 1 }}>
                  <Text variant="bodyMedium" numberOfLines={1}>
                    {a.title}
                  </Text>
                  <Text variant="caption" color="textSecondary" numberOfLines={1}>
                    {timeAgo(a.startedAt)} ago · {formatDistance(a.stats.distanceKm)} km · {formatDuration(a.stats.movingSec)}
                  </Text>
                </View>
                {on ? <Icon name="checkmark-circle" size={22} color="accent" /> : null}
              </PressableScale>
            );
          })
        )}
      </BottomSheet>

      {/* Preview */}
      <BottomSheet visible={preview} onClose={() => setPreview(false)} title="Preview" subtitle="How your post will look in the feed" scroll>
        <View style={{ paddingBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}>
            <Avatar user={me} size={38} />
            <View style={{ flex: 1 }}>
              <Text variant="label">{me.username}</Text>
              <Text variant="caption" color="textMuted" numberOfLines={1}>
                {location.trim() ? `${location.trim()} · ` : ''}now
              </Text>
            </View>
          </View>
          {media[0] ? <MediaView media={media[0]} style={{ width, height: width / Math.max(0.8, Math.min(1.91, media[0].aspect ?? 0.8)) }} /> : null}
          {media.length > 1 ? (
            <Text variant="caption" color="textMuted" style={{ paddingHorizontal: t.spacing.lg, marginTop: 8 }}>
              + {media.length - 1} more in this carousel
            </Text>
          ) : null}
          {activity ? <ActivityEmbed activity={toPreview(activity)} onPress={() => undefined} style={{ marginHorizontal: t.spacing.lg, marginTop: 12 }} /> : null}
          <Text variant="body" style={{ paddingHorizontal: t.spacing.lg, marginTop: 12 }}>
            <Text variant="label">{me.username} </Text>
            {cleanCaption || (activity ? activity.title : 'Your caption will appear here.')}
            {hashtags.map((tag) => (
              <Text key={tag} color="info">
                {' '}
                #{tag}
              </Text>
            ))}
          </Text>
          <View style={{ paddingHorizontal: t.spacing.lg, marginTop: 18 }}>
            <Button
              label="Share post"
              full
              disabled={!canPost}
              onPress={() => {
                setPreview(false);
                submit();
              }}
            />
            {!canPost ? (
              <Text variant="caption" color="textMuted" align="center" style={{ marginTop: 8 }}>
                {isLiveMode ? 'Add a photo with a caption, or attach an activity, to share.' : 'Add at least one photo and a caption to share.'}
              </Text>
            ) : null}
          </View>
        </View>
      </BottomSheet>
    </Screen>
  );
}
