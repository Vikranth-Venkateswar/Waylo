import { zodResolver } from '@hookform/resolvers/zod';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { BackHandler, ScrollView, View, useWindowDimensions } from 'react-native';
import { z } from 'zod';
import {
  ActionSheet,
  ActivityIcon,
  Avatar,
  Button,
  Chip,
  ConfirmDialog,
  Divider,
  Header,
  Icon,
  Input,
  MediaView,
  PressableScale,
  SceneImage,
  Screen,
  SwitchRow,
  Text,
} from '../../components';
import type { ScreenProps } from '../../navigation/types';
import { useAuthStore } from '../../stores/authStore';
import { isLiveMode } from '../../config/runtime';
import { HttpError } from '../../services/http/client';
import { isLocalUri, uploadLocalFile } from '../../services/http/media';
import { usersApi } from '../../services/http/users';
import { useSettingsStore } from '../../stores/settingsStore';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { ActivityType, Media, SceneKind } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels } from '../../utils/format';

const BIO_MAX = 150;

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(40, 'Keep it under 40 characters'),
  username: z
    .string()
    .trim()
    .min(3, 'At least 3 characters')
    .max(24, 'Keep it under 24 characters')
    .regex(/^[a-z0-9._]+$/, 'Use lowercase letters, numbers, dots and underscores only'),
  bio: z.string().max(BIO_MAX, `Keep your bio under ${BIO_MAX} characters`),
  location: z.string().trim().max(40, 'Keep it under 40 characters'),
  website: z
    .string()
    .trim()
    .max(60, 'Keep it under 60 characters')
    .refine((v) => v === '' || /^[^\s]+\.[^\s]{2,}$/.test(v), 'Enter a valid web address'),
  vehicle: z.string().trim().max(30, 'Keep it under 30 characters'),
});

type FormValues = z.infer<typeof schema>;

const COVER_SCENES: { scene: SceneKind; label: string }[] = [
  { scene: 'mountainRoad', label: 'Ghat road' },
  { scene: 'coast', label: 'Coast' },
  { scene: 'highway', label: 'Highway' },
  { scene: 'forest', label: 'Forest' },
  { scene: 'desert', label: 'Desert' },
  { scene: 'lake', label: 'Lake' },
  { scene: 'trail', label: 'Trail' },
  { scene: 'sunriseRun', label: 'Sunrise' },
  { scene: 'city', label: 'City' },
  { scene: 'nightRide', label: 'Night' },
];

export function EditProfileScreen({ navigation }: ScreenProps<'EditProfile'>) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const me = useAuthStore((s) => s.me);
  const updateProfile = useAuthStore((s) => s.updateProfile);
  const privateAccount = useSettingsStore((s) => s.privacy.privateAccount);
  const setPrivacy = useSettingsStore((s) => s.setPrivacy);

  const [avatarUri, setAvatarUri] = useState<string | undefined>(me.avatarUri);
  const [cover, setCover] = useState<Media>(me.cover);
  const [interests, setInterests] = useState<ActivityType[]>(me.interests);
  const [isPrivate, setIsPrivate] = useState(privateAccount);
  const [extraDirty, setExtraDirty] = useState(false);
  const [avatarSheet, setAvatarSheet] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const {
    control,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: 'onChange',
    defaultValues: {
      name: me.name,
      username: me.username,
      bio: me.bio,
      location: me.location,
      website: me.website ?? '',
      vehicle: me.vehicle ?? '',
    },
  });

  const dirty = isDirty || extraDirty;
  const bio = watch('bio');
  const name = watch('name');

  const tryLeave = () => {
    if (dirty) setConfirmLeave(true);
    else navigation.goBack();
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!dirty) return false;
      setConfirmLeave(true);
      return true;
    });
    return () => sub.remove();
  }, [dirty]);

  const pickAvatar = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast('Photo access is needed to choose a profile picture', 'danger');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
      if (!result.canceled && result.assets[0]) {
        setAvatarUri(result.assets[0].uri);
        setExtraDirty(true);
      }
    } catch {
      toast('Could not open the photo library', 'danger');
    }
  };

  /** Live mode: uploads a new picture if one was chosen, then saves the profile on the server. */
  const saveLive = async (values: FormValues) => {
    try {
      let avatarMediaId: string | null | undefined;
      if (avatarUri !== me.avatarUri) avatarMediaId = avatarUri && isLocalUri(avatarUri) ? (await uploadLocalFile(avatarUri, 'avatar')).id : avatarUri ? undefined : null;
      const website = values.website.trim();
      const dto = await usersApi.updateMe({
        name: values.name.trim(),
        username: values.username.trim(),
        bio: values.bio.trim(),
        location: values.location.trim(),
        website: website ? (/^https?:/i.test(website) ? website : `https://${website}`) : null,
        vehicle: values.vehicle.trim() || null,
        interests,
        isPrivate,
        avatarMediaId,
      });
      // Cover scenes are illustrations kept on this device; the rest is what the server saved.
      useAuthStore.getState().applyMe(dto, { cover });
      toast('Profile updated', 'success');
      navigation.goBack();
    } catch (e) {
      if (e instanceof HttpError && e.code === 'username_taken') setError('username', { message: 'That username is taken. Try another.' });
      else toast(errorMessage(e, 'Your profile could not be saved. Try again.'), 'danger');
    }
  };

  const save = handleSubmit((values) => {
    if (isLiveMode) return saveLive(values);
    updateProfile({
      name: values.name,
      username: values.username,
      bio: values.bio.trim(),
      location: values.location,
      website: values.website || undefined,
      vehicle: values.vehicle || undefined,
      avatarUri,
      cover,
      interests,
      isPrivate,
    });
    setPrivacy({ privateAccount: isPrivate });
    toast('Profile updated', 'success');
    navigation.goBack();
  });

  const toggleInterest = (type: ActivityType) => {
    setInterests((list) => (list.includes(type) ? list.filter((x) => x !== type) : [...list, type]));
    setExtraDirty(true);
  };

  const coverTile = Math.min(132, (width - t.spacing.lg * 2 - 20) / 2.6);

  return (
    <Screen keyboard>
      <Header title="Edit profile" close onBack={tryLeave} right={<Button label="Save" size="sm" onPress={save} disabled={!dirty} loading={isSubmitting} style={{ marginRight: 12 }} />} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 48 }}>
        <View>
          <MediaView media={cover} style={{ width, height: Math.round(width * 0.4) }} />
          <View style={{ paddingHorizontal: t.spacing.lg, marginTop: -40, flexDirection: 'row', alignItems: 'flex-end', gap: 14 }}>
            <PressableScale onPress={() => setAvatarSheet(true)} scaleTo={0.95} accessibilityLabel="Change profile picture">
              <View style={{ borderRadius: 50, borderWidth: 4, borderColor: t.colors.bg, backgroundColor: t.colors.bg }}>
                <Avatar user={{ name: name || me.name, avatarSeed: me.avatarSeed, avatarUri }} size={88} />
              </View>
              <View style={{ position: 'absolute', right: 0, bottom: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: t.colors.primary, borderWidth: 3, borderColor: t.colors.bg, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="camera" size={14} color="onPrimary" />
              </View>
            </PressableScale>
            <Button label="Change photo" size="sm" variant="secondary" onPress={() => setAvatarSheet(true)} style={{ marginBottom: 6 }} />
          </View>
        </View>

        <Text variant="micro" color="textMuted" style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xl, marginBottom: 8 }}>
          Cover image
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 10 }}>
          {COVER_SCENES.map((c, i) => {
            const selected = cover.scene === c.scene && !cover.uri;
            return (
              <PressableScale
                key={c.scene}
                onPress={() => {
                  setCover({ id: `cover_${c.scene}`, type: 'image', scene: c.scene, seed: 3 + i * 4, aspect: 16 / 9 });
                  setExtraDirty(true);
                }}
                accessibilityLabel={`Use ${c.label} cover`}
                accessibilityState={{ selected }}
              >
                <View style={{ borderRadius: t.radius.md + 3, borderWidth: 2.5, borderColor: selected ? t.colors.accent : 'transparent', padding: 2 }}>
                  <SceneImage scene={c.scene} seed={3 + i * 4} radius={t.radius.md} style={{ width: coverTile, height: coverTile * 0.6 }} />
                </View>
                <Text variant="caption" color={selected ? 'text' : 'textSecondary'} align="center" style={{ marginTop: 4 }}>
                  {c.label}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>

        <View style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xl, gap: t.spacing.lg }}>
          <Controller
            control={control}
            name="name"
            render={({ field }) => <Input label="Name" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={errors.name?.message} icon="person-outline" autoCapitalize="words" />}
          />
          <Controller
            control={control}
            name="username"
            render={({ field }) => (
              <Input
                label="Username"
                value={field.value}
                onChangeText={(v) => field.onChange(v.toLowerCase().replace(/\s/g, ''))}
                onBlur={field.onBlur}
                error={errors.username?.message}
                hint="This is how people find and mention you."
                icon="at"
                autoCapitalize="none"
                autoCorrect={false}
              />
            )}
          />
          <Controller
            control={control}
            name="bio"
            render={({ field }) => (
              <View>
                <Input label="Bio" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={errors.bio?.message} multiline maxLength={BIO_MAX + 20} placeholder="Tell people what moves you" />
                <Text variant="caption" color={bio.length > BIO_MAX ? 'danger' : 'textMuted'} align="right" style={{ marginTop: 4 }}>
                  {bio.length}/{BIO_MAX}
                </Text>
              </View>
            )}
          />
          <Controller
            control={control}
            name="location"
            render={({ field }) => <Input label="Location" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={errors.location?.message} icon="location-outline" placeholder="City, country" />}
          />
          <Controller
            control={control}
            name="website"
            render={({ field }) => (
              <Input label="Website" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={errors.website?.message} icon="link-outline" placeholder="yoursite.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            )}
          />
          <Controller
            control={control}
            name="vehicle"
            render={({ field }) => (
              <Input label="Vehicle or bike" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={errors.vehicle?.message} icon="speedometer-outline" placeholder="What do you ride or drive?" hint="Shown on your profile and in group rides." />
            )}
          />
        </View>

        <Text variant="micro" color="textMuted" style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xxl, marginBottom: 10 }}>
          Interests
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: t.spacing.lg }}>
          {ACTIVITY_TYPES.map((type) => {
            const selected = interests.includes(type);
            return (
              <Chip
                key={type}
                label={activityLabels[type]}
                selected={selected}
                onPress={() => toggleInterest(type)}
                leading={<ActivityIcon type={type} size={15} color={selected ? t.colors.onPrimary : undefined} />}
              />
            );
          })}
        </View>

        <Divider style={{ marginTop: t.spacing.xxl }} />
        <SwitchRow
          title="Private account"
          subtitle="Only approved followers can see your posts and journeys."
          icon="lock-closed-outline"
          value={isPrivate}
          onValueChange={(v) => {
            setIsPrivate(v);
            setExtraDirty(true);
          }}
        />
        <Divider />

        <View style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xl }}>
          <Button label="Save changes" size="lg" full onPress={save} disabled={!dirty} loading={isSubmitting} />
        </View>
      </ScrollView>

      <ActionSheet
        visible={avatarSheet}
        onClose={() => setAvatarSheet(false)}
        title="Profile picture"
        options={[
          { label: 'Choose from library', icon: 'images-outline', onPress: () => void pickAvatar() },
          ...(avatarUri
            ? [
                {
                  label: 'Use generated avatar',
                  subtitle: 'Your initials on a colour gradient',
                  icon: 'color-palette-outline' as const,
                  onPress: () => {
                    setAvatarUri(undefined);
                    setExtraDirty(true);
                  },
                },
              ]
            : []),
        ]}
      />
      <ConfirmDialog
        visible={confirmLeave}
        title="Discard changes?"
        message="You have unsaved changes to your profile."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        danger
        icon="alert-circle-outline"
        onCancel={() => setConfirmLeave(false)}
        onConfirm={() => {
          setConfirmLeave(false);
          navigation.goBack();
        }}
      />
    </Screen>
  );
}
