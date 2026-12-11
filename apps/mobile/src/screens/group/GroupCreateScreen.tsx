import { zodResolver } from '@hookform/resolvers/zod';
import React, { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { View } from 'react-native';
import { z } from 'zod';
import {
  ActivityIcon,
  Banner,
  Button,
  Card,
  Chip,
  ChipRow,
  Header,
  Icon,
  IconButton,
  Input,
  MapCanvas,
  OptionRow,
  PlaceField,
  Screen,
  SectionHeader,
  SegmentedControl,
  Text,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import type { ScreenProps } from '../../navigation/types';
import { ROUTE_PRESETS, planRouteBetween, type RouteKey } from '../../services/mock';
import { useGroupStore } from '../../stores/groupStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { ActivityType } from '../../types/models';
import { ACTIVITY_TYPES, activityLabels, formatDateTime, formatDistance } from '../../utils/format';
import { haversineKm } from '../../utils/geo';
import type { Place } from '../../utils/places';
import { InfoLine } from './components/liveHelpers';

const schema = z.object({
  name: z.string().trim().min(3, 'Give the ride a name (at least 3 characters)').max(50, 'Keep the name under 50 characters'),
  description: z.string().trim().max(280, 'Keep the description under 280 characters'),
  activityType: z.enum(['motorcycle', 'car', 'cycling', 'running', 'walking', 'hiking']),
  /** Demo mode only: live rides use the places chosen with PlaceField. */
  routeKey: z.string(),
  dayOffset: z.number().int().min(0).max(13),
  hour: z.number().int().min(0).max(23),
  minute: z.number().int().min(0).max(59),
  participantLimit: z.number().int().min(2, 'At least 2 participants').max(50, 'At most 50 participants'),
  visibility: z.enum(['public', 'private']),
});

type FormValues = z.infer<typeof schema>;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const QUICK_TIMES: { label: string; hour: number; minute: number }[] = [
  { label: '5:00 AM', hour: 5, minute: 0 },
  { label: '6:00 AM', hour: 6, minute: 0 },
  { label: '7:30 AM', hour: 7, minute: 30 },
  { label: '4:30 PM', hour: 16, minute: 30 },
  { label: '6:00 PM', hour: 18, minute: 0 },
];

function scheduledDate(dayOffset: number, hour: number, minute: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

function Stepper({ label, value, onChange, min, max, step = 1, format, wrapAround }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; format?: (v: number) => string; wrapAround?: boolean }) {
  const t = useTheme();
  const wrap = (v: number) => (wrapAround ? (v > max ? min : v < min ? max : v) : Math.max(min, Math.min(max, v)));
  return (
    <View style={{ flex: 1, alignItems: 'center', padding: 10, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt }}>
      <Text variant="micro" color="textMuted">
        {label}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
        <IconButton icon="remove" size={34} filled background={t.colors.surface} onPress={() => onChange(wrap(value - step))} accessibilityLabel={`Decrease ${label}`} />
        <Text variant="statLg" tabular style={{ minWidth: 50, textAlign: 'center' }}>
          {format ? format(value) : String(value)}
        </Text>
        <IconButton icon="add" size={34} filled background={t.colors.surface} onPress={() => onChange(wrap(value + step))} accessibilityLabel={`Increase ${label}`} />
      </View>
    </View>
  );
}

export function GroupCreateScreen({ navigation }: ScreenProps<'GroupCreate'>) {
  const t = useTheme();
  const createGroup = useGroupStore((s) => s.createGroup);
  const createGroupLive = useGroupStore((s) => s.createGroupLive);
  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      description: '',
      activityType: 'motorcycle',
      routeKey: isLiveMode ? '' : 'ecrMahabalipuram',
      dayOffset: 2,
      hour: 6,
      minute: 0,
      participantLimit: 10,
      visibility: 'private',
    },
  });

  const values = watch();
  // Live mode: real places the rider picks. Demo mode: the sample routes.
  const [start, setStart] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [placeErrors, setPlaceErrors] = useState<{ start?: string; destination?: string }>({});
  const presets = useMemo(() => (isLiveMode ? [] : ROUTE_PRESETS.filter((p) => p.types.includes(values.activityType))), [values.activityType]);

  // Keep the chosen sample route valid for the selected activity type.
  useEffect(() => {
    if (presets.length > 0 && !presets.some((p) => p.key === values.routeKey)) setValue('routeKey', presets[0].key);
  }, [presets, values.routeKey, setValue]);

  const plan = useMemo(() => {
    if (isLiveMode) {
      if (!start || !destination) return null;
      // The server plans the road route; until then show the two points joined by a straight line.
      return {
        route: [start.coord, destination.coord],
        startCoord: start.coord,
        destinationCoord: destination.coord,
        startName: start.name,
        destinationName: destination.name,
        distanceKm: haversineKm(start.coord, destination.coord),
        checkpoints: [] as { id: string; name: string; coord: Place['coord'] }[],
        straightLine: true,
      };
    }
    const key = presets.find((p) => p.key === values.routeKey)?.key;
    return key ? { ...planRouteBetween(key, values.activityType, 42), straightLine: false } : null;
  }, [presets, values.routeKey, values.activityType, start, destination]);
  const samePlace = !!start && !!destination && haversineKm(start.coord, destination.coord) < 0.05;

  const when = scheduledDate(values.dayOffset, values.hour, values.minute);
  const inPast = when.getTime() < Date.now();

  const dayOptions = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() + i);
        return { offset: i, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${DAYS[d.getDay()]} ${d.getDate()}` };
      }),
    [],
  );

  const onSubmit = async (v: FormValues) => {
    if (scheduledDate(v.dayOffset, v.hour, v.minute).getTime() < Date.now()) {
      toast('Pick a start time in the future', 'danger');
      return;
    }
    if (isLiveMode && (!start || !destination || samePlace)) {
      setPlaceErrors({
        start: start ? undefined : 'Choose where the ride starts',
        destination: !destination ? 'Choose where the ride ends' : samePlace ? 'The destination is the same as the start' : undefined,
      });
      toast('Choose a starting point and a destination', 'danger');
      return;
    }
    const input = {
      name: v.name,
      description: v.description,
      activityType: v.activityType as ActivityType,
      routeKey: isLiveMode ? undefined : (v.routeKey as RouteKey),
      places: isLiveMode && start && destination ? { start, destination } : undefined,
      scheduledAt: scheduledDate(v.dayOffset, v.hour, v.minute).toISOString(),
      participantLimit: v.participantLimit,
      visibility: v.visibility,
    };
    let group;
    try {
      group = isLiveMode ? await createGroupLive(input) : createGroup(input);
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : 'Could not create the ride', 'danger');
      return;
    }
    toast('Group ride created', 'success');
    navigation.replace('GroupDashboard', { groupId: group.id });
  };

  return (
    <Screen
      scroll
      keyboard
      footer={<Button label="Create group ride" icon="checkmark" full size="lg" loading={isSubmitting} onPress={handleSubmit(onSubmit, () => toast('Check the highlighted fields', 'danger'))} />}
    >
      <Header title="New group ride" close />

      <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
        <Controller
          control={control}
          name="name"
          render={({ field }) => (
            <Input label="Group name" placeholder="Sunday coast ride" value={field.value} onChangeText={field.onChange} onBlur={field.onBlur} error={errors.name?.message} maxLength={50} icon="people-outline" />
          )}
        />
        <Controller
          control={control}
          name="description"
          render={({ field }) => (
            <Input
              label="Description"
              placeholder="Pace, regroup points, gear and anything riders should know"
              value={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              error={errors.description?.message}
              hint={`${field.value.length}/280`}
              multiline
              maxLength={280}
            />
          )}
        />
      </View>

      <SectionHeader title="Activity type" style={{ paddingHorizontal: t.spacing.lg, marginTop: 22 }} />
      <ChipRow>
        {ACTIVITY_TYPES.map((type) => (
          <Chip
            key={type}
            label={activityLabels[type]}
            selected={values.activityType === type}
            color={t.activityColors[type]}
            leading={<ActivityIcon type={type} size={16} color={values.activityType === type ? '#FFFFFF' : undefined} />}
            onPress={() => setValue('activityType', type)}
          />
        ))}
      </ChipRow>

      {isLiveMode ? (
        <>
          <SectionHeader title="Route" subtitle="Where the ride starts and ends" style={{ paddingHorizontal: t.spacing.lg, marginTop: 22 }} />
          <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
            <PlaceField
              kind="start"
              label="Starting point"
              placeholder="Search a place or address"
              allowCurrentLocation
              value={start}
              error={placeErrors.start}
              onChange={(p) => {
                setStart(p);
                setPlaceErrors((e) => ({ ...e, start: undefined }));
              }}
            />
            <PlaceField
              kind="end"
              label="Destination"
              placeholder="Search a place or address"
              value={destination}
              error={placeErrors.destination}
              onChange={(p) => {
                setDestination(p);
                setPlaceErrors((e) => ({ ...e, destination: undefined }));
              }}
            />
            {samePlace ? (
              <Text variant="caption" color="danger">
                The destination is the same as the start. Choose a different place.
              </Text>
            ) : null}
          </View>
        </>
      ) : (
        <>
          <SectionHeader title="Planned route" subtitle="Sample routes in the demo" style={{ paddingHorizontal: t.spacing.lg, marginTop: 22 }} />
          <ChipRow>
            {presets.map((p) => (
              <Chip key={p.key} label={p.label} selected={values.routeKey === p.key} onPress={() => setValue('routeKey', p.key, { shouldValidate: true })} />
            ))}
          </ChipRow>
        </>
      )}
      {plan ? (
        <Card padded={false} style={{ marginHorizontal: t.spacing.lg, marginTop: 12 }}>
          <MapCanvas
            style={{ height: 180 }}
            interactive={false}
            padding={30}
            routes={[{ id: 'plan', coords: plan.route, color: t.activityColors[values.activityType] }]}
            markers={[
              { id: 's', coord: plan.startCoord, kind: 'start' },
              ...plan.checkpoints.map((c, i) => ({ id: c.id, coord: c.coord, kind: 'checkpoint' as const, index: i + 1 })),
              { id: 'e', coord: plan.destinationCoord, kind: 'end' },
            ]}
          />
          <View style={{ padding: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ alignItems: 'center', gap: 3 }}>
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: t.colors.success }} />
                <View style={{ width: 2, height: 16, backgroundColor: t.colors.borderStrong }} />
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: t.colors.danger }} />
              </View>
              <View style={{ flex: 1, gap: 8 }}>
                <Text variant="bodyMedium" numberOfLines={1}>
                  {plan.startName}
                </Text>
                <Text variant="bodyMedium" numberOfLines={1}>
                  {plan.destinationName}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text variant="stat" tabular>
                  {formatDistance(plan.distanceKm, 0)}
                </Text>
                <Text variant="caption" color="textSecondary">
                  {plan.straightLine ? 'km straight line' : 'km planned'}
                </Text>
              </View>
            </View>
            {plan.straightLine ? (
              <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
                The road route is planned when you create the ride.
              </Text>
            ) : null}
            {plan.checkpoints.length > 0 ? (
              <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
                Checkpoint{plan.checkpoints.length > 1 ? 's' : ''}: {plan.checkpoints.map((c) => c.name).join(', ')}
              </Text>
            ) : null}
          </View>
        </Card>
      ) : null}

      <SectionHeader title="Date and time" style={{ paddingHorizontal: t.spacing.lg, marginTop: 22 }} />
      <ChipRow>
        {dayOptions.map((d) => (
          <Chip key={d.offset} label={d.label} selected={values.dayOffset === d.offset} onPress={() => setValue('dayOffset', d.offset)} />
        ))}
      </ChipRow>
      <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: t.spacing.lg, marginTop: 12 }}>
        <Stepper wrapAround label="Hour" value={values.hour} min={0} max={23} onChange={(v) => setValue('hour', v)} format={(v) => String(v).padStart(2, '0')} />
        <Stepper wrapAround label="Minute" value={values.minute} min={0} max={45} step={15} onChange={(v) => setValue('minute', v)} format={(v) => String(v).padStart(2, '0')} />
      </View>
      <ChipRow style={{ marginTop: 10 }}>
        {QUICK_TIMES.map((q) => (
          <Chip
            key={q.label}
            size="sm"
            label={q.label}
            selected={values.hour === q.hour && values.minute === q.minute}
            onPress={() => {
              setValue('hour', q.hour);
              setValue('minute', q.minute);
            }}
          />
        ))}
      </ChipRow>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: t.spacing.lg, marginTop: 10 }}>
        <Icon name="calendar-outline" size={15} color={inPast ? 'danger' : 'textMuted'} />
        <Text variant="bodySm" color={inPast ? 'danger' : 'textSecondary'}>
          {inPast ? 'That time has already passed — pick a later one.' : `Starts ${formatDateTime(when.toISOString())}`}
        </Text>
      </View>

      <SectionHeader title="Participant limit" subtitle="Including you" style={{ paddingHorizontal: t.spacing.lg, marginTop: 22 }} />
      <View style={{ flexDirection: 'row', paddingHorizontal: t.spacing.lg }}>
        <Stepper label="Riders" value={values.participantLimit} min={2} max={50} onChange={(v) => setValue('participantLimit', Math.max(2, Math.min(50, v)), { shouldValidate: true })} />
      </View>
      <ChipRow style={{ marginTop: 10 }}>
        {[4, 8, 12, 20, 30, 50].map((n) => (
          <Chip key={n} size="sm" label={`${n}`} selected={values.participantLimit === n} onPress={() => setValue('participantLimit', n)} />
        ))}
      </ChipRow>

      <SectionHeader title="Who can join" style={{ paddingHorizontal: t.spacing.lg, marginTop: 22 }} />
      <View style={{ paddingHorizontal: t.spacing.lg }}>
        <SegmentedControl
          value={values.visibility}
          onChange={(v) => setValue('visibility', v)}
          options={[
            { value: 'public', label: 'Public', icon: 'earth' },
            { value: 'private', label: 'Private', icon: 'lock-closed' },
          ]}
        />
      </View>
      <OptionRow
        title="Public group"
        subtitle="Listed in Discover. Anyone can join until the limit is reached."
        icon="earth"
        selected={values.visibility === 'public'}
        onPress={() => setValue('visibility', 'public')}
      />
      <OptionRow
        title="Private group"
        subtitle="Only people you invite or approve can join and see the live map."
        icon="lock-closed"
        selected={values.visibility === 'private'}
        onPress={() => setValue('visibility', 'private')}
      />

      <SectionHeader title="Review" style={{ paddingHorizontal: t.spacing.lg, marginTop: 18 }} />
      <Card style={{ marginHorizontal: t.spacing.lg }}>
        <Text variant="title" numberOfLines={2}>
          {values.name.trim() || 'Untitled group ride'}
        </Text>
        <View style={{ marginTop: 6 }}>
          <InfoLine icon="pulse-outline" label="Activity" value={activityLabels[values.activityType]} />
          <InfoLine icon="navigate-outline" label="Route" value={plan ? `${plan.startName} → ${plan.destinationName}` : 'Not selected'} />
          <InfoLine icon="resize-outline" label="Distance" value={plan ? `${plan.straightLine ? '≈ ' : ''}${formatDistance(plan.distanceKm, plan.distanceKm < 20 ? 1 : 0)} km${plan.straightLine ? ' straight line' : ''}` : '–'} />
          <InfoLine icon="calendar-outline" label="Starts" value={formatDateTime(when.toISOString())} />
          <InfoLine icon="people-outline" label="Limit" value={`${values.participantLimit} participants`} />
          <InfoLine icon={values.visibility === 'public' ? 'earth' : 'lock-closed'} label="Access" value={values.visibility === 'public' ? 'Public' : 'Private · invite or approval'} />
        </View>
      </Card>
      <Banner
        style={{ marginHorizontal: t.spacing.lg, marginTop: 14 }}
        tone="info"
        text={isLiveMode ? 'You can invite riders and start the ride from the group page. Riders choose for themselves whether to share their live location.' : 'This group is saved on your device for the prototype. You can invite riders and start the simulated ride from the group page.'}
      />
    </Screen>
  );
}
