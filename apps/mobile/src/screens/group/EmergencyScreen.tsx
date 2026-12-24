import React, { useEffect, useState } from 'react';
import { Animated, Easing, Linking, Pressable, View } from 'react-native';
import {
  Avatar,
  Banner,
  Button,
  Card,
  Divider,
  EMERGENCY_ICONS,
  EmptyState,
  Header,
  Icon,
  Input,
  LoadingState,
  MciIcon,
  PressableScale,
  Screen,
  Text,
  impactFeedback,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { BRAND, EMERGENCY_DEMO_NOTE } from '../../constants/brand';
import { useGroup, useGroupLive } from '../../hooks/queries';
import type { ScreenProps } from '../../navigation/types';
import { getMyId, useMyId } from '../../stores/authStore';
import { useGroupStore } from '../../stores/groupStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { EmergencyType } from '../../types/models';
import { EMERGENCY_TYPES, emergencyLabels, formatTime } from '../../utils/format';
import { InfoLine, myParticipantId } from './components/liveHelpers';

type Step = 'choose' | 'confirm' | 'active' | 'done';

const HINTS: Record<EmergencyType, string> = {
  accident: 'A crash or collision involving you or another rider',
  medical: 'Illness, injury or someone feeling unwell',
  breakdown: 'The vehicle will not start or cannot continue',
  puncture: 'Flat tyre that needs a repair or a tow',
  mechanical: 'Chain, brakes, clutch or another fault',
  other: 'Anything else the group should stop for',
};

const HOLD_MS = 1500;

/** Press-and-hold confirm so an alert is never raised by an accidental tap. */
function HoldButton({ label, onComplete }: { label: string; onComplete: () => void }) {
  const t = useTheme();
  const progress = useState(() => new Animated.Value(0))[0];
  const [holding, setHolding] = useState(false);

  const start = () => {
    setHolding(true);
    impactFeedback();
    Animated.timing(progress, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false }).start(({ finished }) => {
      if (finished) {
        impactFeedback(true);
        onComplete();
      }
    });
  };
  const cancel = () => {
    setHolding(false);
    progress.stopAnimation();
    Animated.timing(progress, { toValue: 0, duration: 180, useNativeDriver: false }).start();
  };

  return (
    <Pressable
      onPressIn={start}
      onPressOut={cancel}
      accessibilityRole="button"
      accessibilityLabel={`${label}. Press and hold for one and a half seconds.`}
      style={{ height: 60, borderRadius: t.radius.pill, backgroundColor: t.colors.dangerSoft, borderWidth: 1.5, borderColor: t.colors.danger, overflow: 'hidden', justifyContent: 'center' }}
    >
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: t.colors.danger, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        <Icon name="warning" size={22} color={holding ? 'onPrimary' : 'danger'} />
        <Text variant="title" color={holding ? 'onPrimary' : 'danger'} style={{ fontFamily: t.fonts.bodyBold }}>{holding ? 'Keep holding…' : label}</Text>
      </View>
    </Pressable>
  );
}

function Pulse({ color, children }: { color: string; children: React.ReactNode }) {
  const a = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(a, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [a]);
  return (
    <View style={{ width: 132, height: 132, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={{ position: 'absolute', width: 96, height: 96, borderRadius: 48, backgroundColor: color, opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] }), transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }] }} />
      <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>{children}</View>
    </View>
  );
}

export function EmergencyScreen({ route, navigation }: ScreenProps<'Emergency'>) {
  const { groupId } = route.params;
  const t = useTheme();
  const { group, isLoading } = useGroup(groupId);
  const live = useGroupLive(group);
  const { raiseEmergency, resolveEmergency } = useGroupStore.getState();
  const [step, setStep] = useState<Step>(() => {
    const e = useGroupStore.getState().live[groupId]?.emergency;
    return e?.status === 'active' && (!isLiveMode || e.userId === getMyId()) ? 'active' : 'choose';
  });
  const [type, setType] = useState<EmergencyType | null>(null);
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState<'resolved' | 'cancelled'>('resolved');

  const myId = useMyId();
  const notice = useGroupStore((s) => s.emergencyNotice);
  const sendError = useGroupStore((s) => s.emergencyError);
  // Demo: the simulated alert. Live: only the signed-in rider's own alert can be resolved here.
  const active = isLiveMode
    ? ((live?.alerts ?? []).find((a) => a.userId === myId && a.status === 'active') ?? (live?.emergency?.userId === myId && live.emergency.status === 'active' ? live.emergency : null))
    : live?.emergency?.status === 'active'
      ? live.emergency
      : null;
  const otherAlert = isLiveMode ? ((live?.alerts ?? []).find((a) => a.userId !== myId && a.status === 'active') ?? null) : null;

  // Live: load the ride's alerts from the server, and reopen an alert that is still active.
  useEffect(() => {
    if (!isLiveMode) return;
    useGroupStore.getState().clearEmergencyError();
    void useGroupStore.getState().loadEmergencies(groupId);
  }, [groupId]);
  const hasActive = !!active;
  useEffect(() => {
    // Only on the change to "an alert is active" (a render-time update would stop the rider going back to choose).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isLiveMode && hasActive) setStep((s) => (s === 'choose' || s === 'confirm' ? 'active' : s));
  }, [hasActive]);

  if (isLoading && !group) {
    return (
      <Screen>
        <Header title="Emergency" close />
        <LoadingState />
      </Screen>
    );
  }
  if (!group) {
    return (
      <Screen>
        <Header title="Emergency" close />
        <EmptyState icon="warning-outline" title="Group not found" action="Close" onAction={() => navigation.goBack()} />
      </Screen>
    );
  }

  const others = group.participants.filter((p) => p.id !== myParticipantId(group));
  const shownType = active?.type ?? type;
  const callEmergency = () => void Linking.openURL('tel:112').catch(() => toast('Open your phone app and dial your local emergency number', 'danger'));
  const demoBanner = isLiveMode ? (
    <View style={{ gap: 10 }}>
      <Banner
        tone="warning"
        icon="alert-circle-outline"
        title={`${BRAND.name} does not contact emergency services`}
        text={notice || `This alert is shown only to the members of this ride inside ${BRAND.name}. If anyone is in danger, call your local emergency number now.`}
      />
      <Button label="Call emergency number (112)" icon="call" variant="danger" full onPress={callEmergency} />
    </View>
  ) : (
    <Banner tone="warning" icon="flask-outline" title="Demonstration only" text={EMERGENCY_DEMO_NOTE} />
  );
  const rideIsLive = group.status === 'live';
  const otherName = otherAlert ? (group.participants.find((p) => p.id === otherAlert.participantId)?.user.name ?? 'A rider') : '';

  const finish = (o: 'resolved' | 'cancelled') => {
    if (isLiveMode && !active) {
      navigation.goBack(); // nothing was sent, so there is nothing to resolve
      return;
    }
    resolveEmergency(groupId, o);
    setOutcome(o);
    setStep('done');
  };

  /* ── Step 1: choose type ── */
  if (step === 'choose') {
    return (
      <Screen scroll keyboard footer={<Button label="Continue" iconRight="arrow-forward" full size="lg" variant="danger" disabled={!type || (isLiveMode && !rideIsLive)} onPress={() => setStep('confirm')} />}>
        <Header title="Emergency" subtitle={group.name} close />
        <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
          <View>
            <Text variant="h2">What happened?</Text>
            <Text variant="bodySm" color="textSecondary" style={{ marginTop: 4 }}>
              {isLiveMode ? 'Choose the closest match. The members of this ride will see the type, your note and, if location access is already allowed, your position.' : 'Choose the closest match. Your group would see the type and your position so they can stop and help.'}
            </Text>
          </View>
          {demoBanner}
          {otherAlert ? (
            <Banner
              tone="danger"
              icon="warning-outline"
              title={`${otherName} raised an alert: ${emergencyLabels[otherAlert.type]}`}
              text={`${otherAlert.note ? `“${otherAlert.note}” · ` : ''}Raised at ${formatTime(otherAlert.raisedAt)}. Check the live map for their position if they are sharing it.`}
            />
          ) : null}
          {isLiveMode && !rideIsLive ? <Banner tone="info" icon="information-circle-outline" text="Alerts can be sent to the group only while the ride is live." /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {EMERGENCY_TYPES.map((e) => {
              const selected = type === e;
              return (
                <PressableScale
                  key={e}
                  onPress={() => setType(e)}
                  haptic
                  accessibilityState={{ selected }}
                  accessibilityLabel={emergencyLabels[e]}
                  style={{
                    width: '100%',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 14,
                    padding: 14,
                    borderRadius: t.radius.lg,
                    backgroundColor: selected ? t.colors.dangerSoft : t.colors.surface,
                    borderWidth: 1.5,
                    borderColor: selected ? t.colors.danger : t.colors.border,
                  }}
                >
                  <View style={{ width: 46, height: 46, borderRadius: t.radius.sm, backgroundColor: selected ? t.colors.danger : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                    <MciIcon name={EMERGENCY_ICONS[e]} size={24} color={selected ? 'onPrimary' : 'text'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="title">{emergencyLabels[e]}</Text>
                    <Text variant="caption" color="textSecondary">
                      {HINTS[e]}
                    </Text>
                  </View>
                  <Icon name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? 'danger' : 'textMuted'} />
                </PressableScale>
              );
            })}
          </View>
          <Input label="Note for the group (optional)" placeholder="e.g. Pulled over near the toll plaza, everyone is fine" value={note} onChangeText={setNote} multiline maxLength={160} hint={`${note.length}/160`} />
        </View>
      </Screen>
    );
  }

  /* ── Step 2: confirm ── */
  if (step === 'confirm' && type) {
    return (
      <Screen
        scroll
        footer={
          <View style={{ gap: 10 }}>
            <HoldButton
              label={isLiveMode ? 'Hold to alert your group' : 'Hold to raise demo alert'}
              onComplete={() => {
                if (isLiveMode) useGroupStore.getState().clearEmergencyError();
                raiseEmergency(groupId, type, note.trim() || undefined);
                setStep('active');
              }}
            />
            <Button label="Cancel" variant="secondary" full onPress={() => navigation.goBack()} />
          </View>
        }
      >
        <Header title="Confirm alert" subtitle={group.name} onBack={() => setStep('choose')} />
        <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
          <View style={{ alignItems: 'center', paddingVertical: 8 }}>
            <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: t.colors.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
              <MciIcon name={EMERGENCY_ICONS[type]} size={40} color="danger" />
            </View>
            <Text variant="h2" align="center" style={{ marginTop: 12 }}>
              {emergencyLabels[type]}
            </Text>
            <Text variant="bodySm" color="textSecondary" align="center" style={{ marginTop: 4 }}>
              {isLiveMode ? 'Review what will be shared with your group, then press and hold to confirm.' : 'Review what would be shared with your group, then press and hold to confirm.'}
            </Text>
          </View>
          {demoBanner}
          <Card>
            <Text variant="micro" color="textMuted" style={{ marginBottom: 4 }}>
              {isLiveMode ? 'What will be shared' : 'What would be shared'}
            </Text>
            <InfoLine icon="warning-outline" label="Type" value={emergencyLabels[type]} />
            <InfoLine icon="locate-outline" label="Location" value={isLiveMode ? 'Your position, only if location access is already allowed' : 'Your current position (simulated)'} />
            <InfoLine icon="people-outline" label="Recipients" value={`${others.length} group participant${others.length === 1 ? '' : 's'}`} />
            {note.trim() ? <InfoLine icon="document-text-outline" label="Note" value={note.trim()} /> : null}
          </Card>
          <Card>
            <Text variant="micro" color="textMuted" style={{ marginBottom: 8 }}>
              {isLiveMode ? 'Who will be notified' : 'Who would be notified'}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {others.map((p) => (
                <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 10, height: 34, borderRadius: t.radius.pill, backgroundColor: t.colors.surfaceAlt }}>
                  <Avatar user={p.user} size={34} />
                  <Text variant="caption">{p.user.name.split(' ')[0]}</Text>
                </View>
              ))}
              {others.length === 0 ? (
                <Text variant="bodySm" color="textSecondary">
                  No other participants are in this group yet.
                </Text>
              ) : null}
            </View>
          </Card>
          <Text variant="caption" color="textMuted" align="center">
            In a real emergency, call your local emergency number first.
          </Text>
        </View>
      </Screen>
    );
  }

  /* ── Step 3: alert active ── */
  if (step === 'active' && shownType) {
    return (
      <Screen
        scroll
        footer={
          <View style={{ gap: 10 }}>
            <Button label="I’m okay — resolve" icon="checkmark-circle-outline" full size="lg" onPress={() => finish('resolved')} />
            <Button label="Cancel alert" variant="dangerSoft" full onPress={() => finish('cancelled')} />
          </View>
        }
      >
        <Header title={isLiveMode && !active ? (sendError ? 'Alert not sent' : 'Sending alert') : 'Alert active'} subtitle={isLiveMode ? group.name : 'Demonstration'} close />
        <View style={{ paddingHorizontal: t.spacing.lg, gap: 14 }}>
          <View style={{ alignItems: 'center' }}>
            <Pulse color={t.colors.danger}>
              <MciIcon name={EMERGENCY_ICONS[shownType]} size={44} color="onPrimary" />
            </Pulse>
            <Text variant="h2" align="center">
              {emergencyLabels[shownType]}
            </Text>
            <Text variant="bodySm" color="textSecondary" align="center" style={{ marginTop: 4 }}>
              {isLiveMode
                ? active
                  ? `Your group was alerted at ${formatTime(active.raisedAt)}.`
                  : sendError
                    ? 'Your group has NOT been alerted.'
                    : 'Sending the alert to your group…'
                : `Demo alert raised${active ? ` at ${formatTime(active.raisedAt)}` : ''}. The simulated group is holding position.`}
            </Text>
          </View>
          {isLiveMode && sendError && !active ? (
            <View style={{ gap: 10 }}>
              <Banner tone="danger" icon="cloud-offline-outline" title="The alert was not sent" text={sendError} />
              <Button label="Try again" icon="refresh" full onPress={() => setStep('confirm')} />
            </View>
          ) : null}
          {demoBanner}
          {active?.note ? (
            <Card>
              <Text variant="micro" color="textMuted">
                Your note
              </Text>
              <Text variant="body" style={{ marginTop: 4 }}>
                {active.note}
              </Text>
            </Card>
          ) : null}
          <Card padded={false}>
            <Text variant="micro" color="textMuted" style={{ paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 }}>
              Group participants
            </Text>
            {others.map((p, i) => (
              <View key={p.id}>
                {i > 0 ? <Divider inset={64} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9 }}>
                  <Avatar user={p.user} size={38} />
                  <View style={{ flex: 1 }}>
                    <Text variant="bodyMedium" numberOfLines={1}>
                      {p.user.name}
                    </Text>
                    <Text variant="caption" color="textMuted">
                      {isLiveMode ? (active ? 'Alerted in the app' : 'Not alerted yet') : 'Would be notified'}
                    </Text>
                  </View>
                  <Icon name="notifications-outline" size={17} color="textMuted" />
                </View>
              </View>
            ))}
            {others.length === 0 ? (
              <Text variant="bodySm" color="textSecondary" style={{ padding: 14 }}>
                No other participants in this group.
              </Text>
            ) : null}
          </Card>
          <Button label="View group on live map" icon="map-outline" variant="secondary" full onPress={() => (group.status === 'live' ? navigation.replace('GroupLiveMap', { groupId }) : navigation.replace('GroupDashboard', { groupId }))} />
        </View>
      </Screen>
    );
  }

  /* ── Step 4: resolved ── */
  return (
    <Screen footer={<Button label="Done" full size="lg" onPress={() => navigation.goBack()} />}>
      <Header title="Emergency" close />
      <View style={{ flex: 1, paddingHorizontal: t.spacing.lg, justifyContent: 'center', gap: 16 }}>
        <View style={{ alignItems: 'center' }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: t.colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={outcome === 'resolved' ? 'checkmark' : 'close'} size={42} color="success" />
          </View>
          <Text variant="h2" align="center" style={{ marginTop: 14 }}>
            {outcome === 'resolved' ? 'Alert resolved' : 'Alert cancelled'}
          </Text>
          <Text variant="bodySm" color="textSecondary" align="center" style={{ marginTop: 6 }}>
            {isLiveMode
              ? outcome === 'resolved'
                ? 'Your group can see that the alert is resolved.'
                : 'The alert was withdrawn. Your group can see that it was cancelled.'
              : outcome === 'resolved'
                ? 'The simulated group has been told you are okay and can continue the ride.'
                : 'The demo alert was withdrawn and the simulated group resumes the ride.'}
          </Text>
        </View>
        {demoBanner}
      </View>
    </Screen>
  );
}
