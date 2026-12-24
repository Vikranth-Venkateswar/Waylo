import React, { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, DetailSection, EmptyState, IconButton, InfoRow, ListingImage, LoadingState, ProgressBar, Text, eventDates, eventKindLabel } from '../../components';
import { useEventParticipation, useSponsoredEvent } from '../../hooks/explore';
import type { ScreenProps } from '../../navigation/types';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { ActivityType } from '../../types/models';
import { activityLabels, formatCount } from '../../utils/format';

/** A sponsored challenge, ride or event. Joining is real (the server records it); nothing here takes payment. */
export function EventDetailScreen({ navigation, route }: ScreenProps<'EventDetail'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { eventId } = route.params;
  const q = useSponsoredEvent(eventId);
  const e = q.data;
  const { join, leave } = useEventParticipation(eventId);
  const [openedAt] = useState(() => Date.now());

  const back = (
    <IconButton
      icon="chevron-back"
      onPress={() => navigation.goBack()}
      accessibilityLabel="Go back"
      background={e ? 'rgba(0,0,0,0.45)' : undefined}
      color={e ? '#FFFFFF' : undefined}
      style={{ position: 'absolute', top: insets.top + 6, left: 10 }}
    />
  );
  if (!e) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top + 56 }}>
        {q.isLoading ? <LoadingState /> : <EmptyState icon="calendar-outline" title="Event not found" message="It may have ended or been removed." action="Retry" onAction={() => void q.refetch()} />}
        {back}
      </View>
    );
  }

  const ended = new Date(e.endsAt).getTime() < openedAt;
  const busy = join.isPending || leave.isPending;
  const type = e.activityType && e.activityType in activityLabels ? activityLabels[e.activityType as ActivityType] : undefined;
  const progress = e.goal && e.goal.value > 0 ? Math.min(1, e.me.progress / e.goal.value) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <ListingImage uri={e.cover?.uri ?? e.cover?.thumbnailUri} width={width} height={Math.round(width * 0.56)} icon="flag-outline" />
        <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge label={eventKindLabel(e.kind)} tone="accent" />
            <Badge label={`${e.label} · ${e.sponsor.name}`} tone="neutral" />
            {ended ? <Badge label="Ended" tone="neutral" /> : null}
          </View>
          <Text variant="h2" style={{ marginTop: 10 }}>
            {e.title}
          </Text>
          <View style={{ marginTop: 6 }}>
            <InfoRow icon="calendar-outline" label="When" value={eventDates(e)} />
            {e.locationName ? <InfoRow icon="location-outline" label="Where" value={e.locationName} /> : null}
            {type ? <InfoRow icon="bicycle-outline" label="For" value={type} /> : null}
            <InfoRow icon="people-outline" label="Participants" value={`${formatCount(e.participantCount)} joined`} />
            <InfoRow icon="megaphone-outline" label="Organised by" value={e.sponsor.name} />
          </View>
        </View>
        {e.description ? (
          <DetailSection title="About">
            <Text variant="body" color="textSecondary">
              {e.description}
            </Text>
          </DetailSection>
        ) : null}
        {e.goal ? (
          <DetailSection title="Challenge goal">
            <Text variant="stat" tabular>
              {e.goal.value}{' '}
              <Text variant="bodyMedium" color="textSecondary">
                {e.goal.unit}
              </Text>
            </Text>
            {e.me.joined ? (
              <View style={{ marginTop: 10 }}>
                <ProgressBar progress={progress} />
                <Text variant="caption" color="textSecondary" style={{ marginTop: 6 }}>
                  {e.me.completed ? 'Completed. Well done!' : `Your progress: ${Math.round(e.me.progress * 10) / 10} of ${e.goal.value} ${e.goal.unit}`}
                </Text>
              </View>
            ) : (
              <Text variant="bodySm" color="textSecondary" style={{ marginTop: 4 }}>
                Journeys you record during the event count towards the goal once you join.
              </Text>
            )}
          </DetailSection>
        ) : null}
        <View style={{ paddingHorizontal: t.spacing.lg, marginTop: t.spacing.xl }}>
          {ended ? (
            <Button label="This event has ended" disabled full />
          ) : e.me.joined ? (
            <Button
              label="Leave event"
              variant="secondary"
              full
              loading={busy}
              onPress={() => leave.mutate(undefined, { onSuccess: () => toast('You left the event'), onError: (err) => toast(errorMessage(err, 'Could not leave. Try again.'), 'danger') })}
            />
          ) : (
            <Button
              label="Join event"
              icon="flag"
              full
              loading={busy}
              onPress={() => join.mutate(undefined, { onSuccess: () => toast(`You joined ${e.title}`, 'success'), onError: (err) => toast(errorMessage(err, 'Could not join. Try again.'), 'danger') })}
            />
          )}
          <Text variant="caption" color="textMuted" align="center" style={{ marginTop: 8 }}>
            Joining is free.
          </Text>
        </View>
      </ScrollView>
      {back}
    </View>
  );
}
