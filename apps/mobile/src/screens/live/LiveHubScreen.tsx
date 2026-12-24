import React from 'react';
import { View } from 'react-native';
import { Avatar, Banner, Button, Card, EmptyState, Header, Icon, LiveBadge, PressableScale, Screen, SectionHeader, Skeleton, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useLiveEligibility, useLiveNow, useMyLiveSessions } from '../../hooks/live';
import { useAppNavigation } from '../../navigation/types';
import { mapUserSummary } from '../../services/http/dto';
import type { LiveSessionDto } from '../../services/http/live';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatCount } from '../../utils/format';
import { DemoLiveBanner } from './LiveParts';

function SessionRow({ session }: { session: LiveSessionDto }) {
  const t = useTheme();
  const nav = useAppNavigation();
  const host = mapUserSummary(session.host);
  return (
    <PressableScale
      scaleTo={0.98}
      onPress={() => (session.locked ? toast('This live session is for subscribers only.', 'info') : nav.navigate('LiveViewer', { sessionId: session.id }))}
      accessibilityLabel={`Watch ${host.name} live: ${session.title}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md, padding: t.spacing.md, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.dark ? t.colors.border : t.colors.cardBorder, ...(t.dark ? null : t.shadow.card) }}
    >
      <Avatar user={host} size={48} ring="live" />
      <View style={{ flex: 1 }}>
        <Text variant="title" numberOfLines={1}>
          {session.title}
        </Text>
        <Text variant="bodySm" color="textSecondary" numberOfLines={1}>
          {host.name} · @{host.username}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <LiveBadge size="sm" />
          <Icon name="eye-outline" size={13} color="textMuted" />
          <Text variant="caption" color="textMuted" tabular>
            {formatCount(session.viewerCount)} watching
          </Text>
          {session.locked ? <Icon name="lock-closed" size={12} color="textMuted" /> : null}
        </View>
      </View>
      <Icon name="chevron-forward" size={18} color="textMuted" />
    </PressableScale>
  );
}

/** Live now and the Go Live entry. */
export function LiveHubScreen() {
  const t = useTheme();
  const nav = useAppNavigation();
  const { sessions, isLoading, refetch, isRefetching } = useLiveNow();
  const { eligibility } = useLiveEligibility();
  const { open } = useMyLiveSessions();

  /** The creator application lives in the creator hub, which another part of the app registers. */
  const openCreatorHub = () => {
    const routes = nav.getState()?.routeNames as string[] | undefined;
    if (routes?.includes('CreatorHub')) (nav.navigate as (name: string) => void)('CreatorHub');
    else toast('Apply for creator features from your profile.', 'info');
  };

  return (
    <Screen scroll onRefresh={isLiveMode ? () => void refetch() : undefined} refreshing={isRefetching} contentStyle={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.xl, paddingTop: t.spacing.md }}>
      <Header title="Live" />

      {!isLiveMode ? <DemoLiveBanner /> : null}

      {isLiveMode ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="radio-outline" size={22} color="accent" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="title">{open ? 'You have a session open' : 'Go live'}</Text>
              <Text variant="bodySm" color="textSecondary">
                {open ? open.title : 'Talk to your followers in real time. Viewers can comment and react.'}
              </Text>
            </View>
          </View>
          {open ? (
            <Button label={open.status === 'created' ? 'Continue setting up' : 'Return to your live session'} icon="radio-outline" onPress={() => nav.navigate('LiveHost', { sessionId: open.id })} full style={{ marginTop: 14 }} />
          ) : eligibility?.canGoLive ? (
            <Button label="Go live" icon="radio-outline" onPress={() => nav.navigate('GoLive')} full style={{ marginTop: 14 }} />
          ) : eligibility ? (
            <Banner tone="info" title="Not available for your account yet" text={eligibility.reason ?? 'Live streaming is for approved creators.'} action="Creator features" onAction={openCreatorHub} style={{ marginTop: 14 }} />
          ) : (
            <Skeleton height={44} radius={t.radius.md} style={{ marginTop: 14 }} />
          )}
        </Card>
      ) : null}

      <View>
        <SectionHeader title="Live now" />
        {!isLiveMode ? (
          <Card>
            <EmptyState icon="radio-outline" title="No live sessions" message="Live sessions appear here when the app is connected to a server." style={{ paddingVertical: 20 }} />
          </Card>
        ) : isLoading ? (
          <View style={{ gap: 10 }}>
            <Skeleton height={84} radius={t.radius.lg} />
            <Skeleton height={84} radius={t.radius.lg} />
          </View>
        ) : sessions.length === 0 ? (
          <Card>
            <EmptyState icon="radio-outline" title="Nobody is live right now" message="Pull down to check again." style={{ paddingVertical: 20 }} />
          </Card>
        ) : (
          <View style={{ gap: 10 }}>
            {sessions.map((s) => (
              <SessionRow key={s.id} session={s} />
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}
