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
import { toPreview } from '../../services/mock';
import { useActivityStore } from '../../stores/activityStore';
import { useMe } from '../../stores/authStore';
import { useSocialStore } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { Activity, ContentCategory, Media, SceneKind } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels, formatDistance, formatDuration, timeAgo, uid } from '../../utils/format';

const MAX_MEDIA = 6;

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
  const [posting, setPosting] = useState(false);
  const { activities } = useMyActivities();
  const presetId = route.params?.activityId;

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
    setPresetApplied(true);
    attach(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activities, presetId, presetApplied]);

  const captionTags = useMemo(() => parseTags(caption), [caption]);
  const hashtags = useMemo(() => Array.from(new Set([...captionTags, ...extraTags])), [captionTags, extraTags]);
  const cleanCaption = useMemo(() => caption.replace(/#[A-Za-z0-9_]+/g, '').replace(/\s{2,}/g, ' ').trim(), [caption]);

  function attach(a: Activity) {
    setActivity(a);
    setCategory(a.type);
    setLocation((cur) => cur || a.endName);
    // Bring the activity's own photos along if nothing is selected yet.
    setMedia((cur) => (cur.length > 0 ? cur : a.media.slice(0, MAX_MEDIA).map((m) => (isLiveMode ? m : { ...m, id: uid('m') }))));
  }

  const pickFromDevice = async () => {
    if (media.length >= MAX_MEDIA) return toast(`You can add up to ${MAX_MEDIA} photos`, 'info');
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_MEDIA - media.length,
        quality: 0.8,
      });
      if (!result.canceled) {
        const picked: Media[] = result.assets.map((a) => ({
          id: uid('m'),
          type: 'image',
          uri: a.uri,
          aspect: a.width && a.height ? a.width / a.height : undefined,
        }));
        setMedia((cur) => [...cur, ...picked].slice(0, MAX_MEDIA));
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
    if (media.length >= MAX_MEDIA) return toast(`You can add up to ${MAX_MEDIA} photos`, 'info');
    setMedia((cur) => [...cur, { id: uid('m'), type: 'image', scene, seed }]);
  };

  // A real post can share an activity on its own; demo posts always carry a picture.
  const canPost = (media.length > 0 || (isLiveMode && !!activity)) && (cleanCaption.length > 0 || !!activity) && !posting;

  const submitLive = async () => {
    // A recording made on this phone is known to the server under its own id once it has uploaded.
    const activityId = activity ? (useActivityStore.getState().serverIds[activity.id] ?? activity.id) : undefined;
    if (activityId && !/^[0-9a-f-]{36}$/i.test(activityId)) {
      toast('That activity is still uploading. Share it once it has finished syncing.', 'info');
      return;
    }
    setPosting(true);
    try {
      await publishPost({ caption: cleanCaption || (activity ? activity.title : ''), media, hashtags, location: location.trim() || undefined, category, activityId, audience: exclusive ? 'subscribers' : 'public' });
      toast(exclusive ? 'Your post is live for subscribers' : 'Your post is live', 'success');
      navigation.navigate('Main', { screen: 'Home' });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Your post could not be shared. Try again.', 'danger');
    } finally {
      setPosting(false);
    }
  };

  const submit = () => {
    if (!canPost) return;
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
          <Button label="Preview" variant="secondary" icon="eye-outline" onPress={() => setPreview(true)} disabled={media.length === 0} style={{ flex: 1 }} />
          <Button label="Share post" icon="arrow-up-circle-outline" onPress={submit} disabled={!canPost} loading={posting} style={{ flex: 1.4 }} />
        </View>
      }
      contentStyle={{ paddingBottom: 28 }}
    >
      <Header title="New post" close />

      {/* Selected media */}
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        {media.length === 0 ? (
          <PressableScale
            onPress={pickFromDevice}
            scaleTo={0.985}
            accessibilityLabel="Choose photos from your device"
            style={{ height: 168, borderRadius: t.radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.borderStrong, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center', gap: 8 }}
          >
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="images-outline" size={24} color="accent" />
            </View>
            <Text variant="title">Add photos</Text>
            <Text variant="bodySm" color="textSecondary">
              {isLiveMode ? 'From your photo library' : 'From your library, or pick a sample scene below'}
            </Text>
          </PressableScale>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }} style={{ marginHorizontal: -t.spacing.lg }}>
            <View style={{ width: t.spacing.lg - 10 }} />
            {media.map((m, i) => (
              <View key={m.id}>
                <MediaView media={m} style={{ width: thumb, height: thumb * 1.25 }} radius={t.radius.md} />
                <View style={{ position: 'absolute', left: 6, bottom: 6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 11, color: '#FFFFFF' }}>{i + 1}</Text>
                </View>
                <IconButton
                  icon="close"
                  size={26}
                  color="#FFFFFF"
                  background="rgba(0,0,0,0.6)"
                  onPress={() => setMedia((cur) => cur.filter((x) => x.id !== m.id))}
                  accessibilityLabel={`Remove photo ${i + 1}`}
                  style={{ position: 'absolute', top: 6, right: 6 }}
                />
              </View>
            ))}
            {media.length < MAX_MEDIA ? (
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
          <Button label="Photo library" icon="image-outline" variant="secondary" size="sm" loading={picking} onPress={pickFromDevice} />
          <Text variant="caption" color="textMuted" style={{ flex: 1, alignSelf: 'center' }}>
            {media.length}/{MAX_MEDIA} selected
          </Text>
        </View>

        {/* Bundled illustrations are demo content: a real post carries the person's own photos. */}
        {isLiveMode ? null : <SectionHeader title="Sample scenes" subtitle="Bundled illustrations — no photo access needed" style={{ marginTop: 22 }} />}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(isLiveMode ? [] : SAMPLE_SCENES).map((s) => {
            const order = media.findIndex((m) => m.scene === s.scene && m.seed === s.seed);
            const on = order >= 0;
            return (
              <PressableScale key={s.scene} onPress={() => toggleScene(s.scene, s.seed)} scaleTo={0.94} accessibilityLabel={`${on ? 'Remove' : 'Add'} ${s.label} scene`} accessibilityState={{ selected: on }}>
                <SceneImage scene={s.scene} seed={s.seed} style={{ width: sceneSize, height: sceneSize }} radius={12} />
                {on ? (
                  <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 12, borderWidth: 2.5, borderColor: t.colors.primary, backgroundColor: 'rgba(0,0,0,0.25)', alignItems: 'center', justifyContent: 'center' }}>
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
            placeholder="Write a caption… use #hashtags"
            multiline
            maxLength={600}
            accessibilityLabel="Caption"
          />
        </View>
      </View>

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

        {isLiveMode && ownPlan ? (
          <View style={{ marginTop: 24 }}>
            <SectionHeader title="Who can see this" />
            {canOfferExclusive ? (
              <View style={{ borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }}>
                <OptionRow title="Public" subtitle="Everyone can view" icon="earth-outline" selected={!exclusive} onPress={() => setAudience('public')} />
                <OptionRow
                  title="Subscribers only"
                  subtitle={activity ? 'Not available when an activity is attached' : `Only your active subscribers (${rupees(ownPlan.priceMinor, ownPlan.currency)}/month)`}
                  icon="star-outline"
                  selected={exclusive}
                  onPress={() => (activity ? toast('A shared activity cannot be subscribers-only. Remove the activity to post exclusively.', 'info') : setAudience('subscribers'))}
                />
              </View>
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
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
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
                accessibilityState={{ selected: on }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: t.spacing.lg, paddingVertical: 10 }}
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
              + {media.length - 1} more {media.length - 1 === 1 ? 'photo' : 'photos'} in this carousel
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
