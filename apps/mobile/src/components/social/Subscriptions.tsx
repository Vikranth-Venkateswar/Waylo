import React, { useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { isLiveMode } from '../../config/runtime';
import { refreshSubscriptionData, usePlanSummary } from '../../hooks/subscriptions';
import { useAppNavigation } from '../../navigation/types';
import { HttpError } from '../../services/http/client';
import { type CreatedPayment, newIdempotencyKey } from '../../services/http/payments';
import { type PlanDto, rupees, subscriptionLine, subscriptionsApi, subscriptionView } from '../../services/http/subscriptions';
import { isMe } from '../../stores/authStore';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import type { LockedPreview, Post } from '../../types/models';
import { CheckoutSheet } from '../payments/CheckoutSheet';
import { Button, PressableScale } from '../ui/Buttons';
import { Badge, Banner } from '../ui/Controls';
import { Icon } from '../ui/Icon';
import { BottomSheet, ConfirmDialog } from '../ui/Overlays';
import { Text } from '../ui/Text';

/** "₹199/month" */
export const planPriceLabel = (plan: Pick<PlanDto, 'priceMinor' | 'currency'>) => `${rupees(plan.priceMinor, plan.currency)}/month`;

const LOCKED_ACTION_NOTE = 'Subscribe to like, comment on, save or share this post.';
/** Tells the person why an action on exclusive content they have not unlocked does nothing. */
export const lockedActionToast = () => toast(LOCKED_ACTION_NOTE, 'info');

/* ───────────── Subscribe flow ───────────── */

interface SubscribeSheetProps {
  visible: boolean;
  onClose: () => void;
  creatorId: string;
  creatorName: string;
}

/**
 * Price, benefits and the rules, then payment. The subscription is never
 * shown as active because the app says so: after checkout the plan is read
 * again from the server, which only activates it once the payment provider
 * has confirmed the charge.
 */
export function SubscribeSheet({ visible, onClose, creatorId, creatorName }: SubscribeSheetProps) {
  const t = useTheme();
  const { summary, isLoading, refetch } = usePlanSummary(visible ? creatorId : undefined);
  const [busy, setBusy] = useState(false);
  const [payment, setPayment] = useState<CreatedPayment | null>(null);
  // One key per attempt: a retry after a dropped connection returns the same payment instead of starting a second one.
  const attemptKey = useRef<string | null>(null);

  const plan = summary?.plan;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    attemptKey.current ??= newIdempotencyKey();
    try {
      const res = await subscriptionsApi.subscribe(creatorId, attemptKey.current);
      onClose();
      // Let this sheet finish closing before the checkout sheet opens.
      setTimeout(() => setPayment({ order: res.payment, checkout: res.checkout }), 280);
    } catch (e) {
      if (e instanceof HttpError && e.code === 'already_subscribed') {
        attemptKey.current = null;
        refreshSubscriptionData(creatorId);
        toast(`You are already subscribed to ${creatorName}.`, 'info');
        onClose();
      } else if (e instanceof HttpError && e.status === 503) {
        toast('Payments are not set up on this server yet, so subscriptions cannot be started.', 'info');
      } else {
        toast(errorMessage(e, 'The subscription could not be started. Try again.'), 'danger');
      }
    } finally {
      setBusy(false);
    }
  };

  const settled = async () => {
    attemptKey.current = null;
    refreshSubscriptionData(creatorId);
    // What the server says now is the only thing shown.
    const fresh = (await refetch()).data;
    if (fresh?.subscription?.active) toast(`You are subscribed to ${creatorName}. Exclusive posts are unlocked.`, 'success');
    else toast('Payment received. Your subscription will unlock as soon as it is confirmed.', 'info');
  };

  return (
    <>
      <BottomSheet visible={visible} onClose={busy ? () => undefined : onClose} title={`Subscribe to ${creatorName}`} subtitle="Exclusive posts for subscribers" locked={busy} scroll>
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.lg, gap: t.spacing.md }}>
          {!isLiveMode ? (
            <Banner tone="info" icon="cloud-offline-outline" title="Connect to a server" text="Subscriptions need a server. This demo has no payments, so nothing can be subscribed to here." />
          ) : isLoading ? (
            <Text variant="bodySm" color="textSecondary">
              Loading subscription details…
            </Text>
          ) : !plan || !summary?.canSubscribe ? (
            <Banner
              tone="info"
              icon="information-circle-outline"
              text={summary?.subscription?.active ? `You are already subscribed to ${creatorName}.` : `${creatorName} is not accepting new subscribers right now.`}
            />
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                <Text variant="stat" tabular>
                  {rupees(plan.priceMinor, plan.currency)}
                </Text>
                <Text variant="body" color="textSecondary">
                  per month
                </Text>
              </View>

              <View style={{ gap: 10 }}>
                <BenefitRow icon="lock-open-outline" text={`See ${creatorName}'s subscriber-only photos, videos and updates`} />
                <BenefitRow icon="chatbubble-ellipses-outline" text="Like and comment on exclusive posts" />
                <BenefitRow icon="heart-outline" text="Support the creator directly" />
              </View>

              {plan.benefits.trim() ? (
                <View style={{ padding: 12, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceAlt }}>
                  <Text variant="micro" color="textMuted">
                    FROM {creatorName.toUpperCase()}
                  </Text>
                  <Text variant="bodySm" style={{ marginTop: 4 }}>
                    {plan.benefits.trim()}
                  </Text>
                </View>
              ) : null}

              <Text variant="caption" color="textMuted">
                Billed {rupees(plan.priceMinor, plan.currency)} every month until you cancel. Cancel any time from the profile or Settings → My subscriptions; you keep access until the end of the month you paid for. Access starts once the payment is
                confirmed.
              </Text>

              <Button label={`Subscribe · ${planPriceLabel(plan)}`} icon="star-outline" onPress={start} loading={busy} full size="lg" />
            </>
          )}
        </View>
      </BottomSheet>

      <CheckoutSheet
        payment={payment}
        title={`Subscribe to ${creatorName}`}
        description="Monthly subscription"
        onClose={() => {
          setPayment(null);
          // Whatever happened in checkout, show what the server holds.
          refreshSubscriptionData(creatorId);
        }}
        onPaid={() => void settled()}
      />
    </>
  );
}

function BenefitRow({ icon, text }: { icon: React.ComponentProps<typeof Icon>['name']; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Icon name={icon} size={18} color="accent" />
      <Text variant="bodySm" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

/* ───────────── Profile pieces ───────────── */

interface ProfilePieceProps {
  /** The profile being viewed. */
  userId: string;
  userName: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Subscribe / manage button for a creator's profile. Renders nothing when the
 * creator offers no subscription (and the viewer has none), on your own
 * profile, and in demo mode.
 */
export function SubscribeButton({ userId, userName, full, size = 'md', style }: ProfilePieceProps & { full?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const { summary } = usePlanSummary(userId);
  const [sheet, setSheet] = useState(false);
  const [manage, setManage] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!isLiveMode || isMe(userId) || !summary) return null;
  const view = subscriptionView(summary.subscription);
  const unlocked = view.kind === 'active' || view.kind === 'cancelling' || view.kind === 'pastDue';
  if (!unlocked && !(summary.plan && summary.canSubscribe)) return null;

  const cancel = async () => {
    setBusy(true);
    try {
      await subscriptionsApi.cancelFor(userId);
      refreshSubscriptionData(userId);
      toast('Renewal cancelled. You keep access until the end of the period you paid for.', 'success');
    } catch (e) {
      toast(errorMessage(e, 'The subscription could not be cancelled. Try again.'), 'danger');
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  return (
    <>
      {unlocked ? (
        <Button label="Subscribed" icon="star" variant="outline" size={size} full={full} style={style} onPress={() => setManage(true)} accessibilityLabel={`Manage your subscription to ${userName}`} />
      ) : (
        <Button label={`Subscribe · ${planPriceLabel(summary.plan!)}`} icon="star-outline" size={size} full={full} style={style} onPress={() => setSheet(true)} accessibilityLabel={`Subscribe to ${userName} for ${planPriceLabel(summary.plan!)}`} />
      )}

      <SubscribeSheet visible={sheet} onClose={() => setSheet(false)} creatorId={userId} creatorName={userName} />

      <BottomSheet visible={manage} onClose={() => setManage(false)} title={`Your subscription to ${userName}`}>
        <ManageBody
          line={subscriptionLine(view)}
          price={summary.subscription ? planPriceLabel(summary.subscription) : undefined}
          canCancel={view.kind === 'active' || view.kind === 'pastDue'}
          onCancel={() => {
            setManage(false);
            setTimeout(() => setConfirm(true), 280);
          }}
        />
      </BottomSheet>

      <ConfirmDialog
        visible={confirm}
        title="Cancel subscription?"
        message={`Your subscription to ${userName} will not renew. You keep access to exclusive posts until the end of the period you already paid for.`}
        confirmLabel={busy ? 'Cancelling…' : 'Cancel subscription'}
        cancelLabel="Keep it"
        danger
        onConfirm={() => void cancel()}
        onCancel={() => setConfirm(false)}
      />
    </>
  );
}

function ManageBody({ line, price, canCancel, onCancel }: { line: string; price?: string; canCancel: boolean; onCancel: () => void }) {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.lg, gap: t.spacing.md }}>
      {price ? (
        <Text variant="title" tabular>
          {price}
        </Text>
      ) : null}
      <Text variant="body" color="textSecondary">
        {line}
      </Text>
      {canCancel ? (
        <Button label="Cancel subscription" variant="dangerSoft" onPress={onCancel} full />
      ) : (
        <Text variant="caption" color="textMuted">
          This subscription will not renew. You can subscribe again after it ends.
        </Text>
      )}
    </View>
  );
}

/**
 * One line under the profile buttons: "Subscribed · renews 12 Jan 2027",
 * "Access until … · will not renew", or how a past subscription ended.
 * Renders nothing when there has never been a subscription.
 */
export function SubscriptionStatus({ userId, style }: { userId: string; style?: StyleProp<ViewStyle> }) {
  const { summary } = usePlanSummary(userId);
  if (!isLiveMode || !summary?.subscription) return null;
  const view = subscriptionView(summary.subscription);
  if (view.kind === 'none') return null;
  const unlocked = view.kind === 'active' || view.kind === 'cancelling' || view.kind === 'pastDue';
  const tone = view.kind === 'pastDue' ? 'warning' : unlocked ? 'accent' : 'textMuted';
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6 }, style]}>
      <Icon name={unlocked ? 'star' : 'star-outline'} size={13} color={tone} />
      <Text variant="caption" color={unlocked ? 'textSecondary' : 'textMuted'} style={{ flexShrink: 1 }}>
        {unlocked ? 'Subscribed · ' : ''}
        {subscriptionLine(view)}
      </Text>
    </View>
  );
}

/* ───────────── Exclusive posts ───────────── */

/** Small marker on exclusive posts the viewer CAN see (their own, or ones they subscribe to). */
export function ExclusiveBadge({ style }: { style?: StyleProp<ViewStyle> }) {
  return <Badge label="Subscribers only" tone="accent" icon="star" style={style} />;
}

export function describeLockedMedia(preview: LockedPreview | undefined): string {
  const types = preview?.mediaTypes ?? [];
  const videos = types.filter((x) => x === 'video').length;
  const photos = types.length - videos;
  const parts: string[] = [];
  if (photos) parts.push(`${photos} photo${photos === 1 ? '' : 's'}`);
  if (videos) parts.push(`${videos} video${videos === 1 ? '' : 's'}`);
  return parts.length ? parts.join(' · ') : 'Exclusive update';
}

/**
 * Stands where a locked post's media would be. Drawn only from theme colours:
 * the real photo or video is never requested for someone who has not unlocked
 * it (the server does not send it), so there is nothing to blur.
 */
export function LockedPostMedia({ post, width, height, compact }: { post: Post; width: number; height: number; compact?: boolean }) {
  const t = useTheme();
  const [sheet, setSheet] = useState(false);
  const plan = post.lockedPreview?.subscription;
  return (
    <View style={{ width, height, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {/* Soft shapes so the placeholder reads as "covered", not "empty". */}
      <View style={{ position: 'absolute', width: width * 0.9, height: width * 0.9, borderRadius: width, backgroundColor: t.colors.accentSoft, top: -width * 0.35, left: -width * 0.25, opacity: 0.9 }} />
      <View style={{ position: 'absolute', width: width * 0.7, height: width * 0.7, borderRadius: width, backgroundColor: t.colors.surface, bottom: -width * 0.3, right: -width * 0.2, opacity: 0.6 }} />
      <View style={{ alignItems: 'center', gap: compact ? 6 : 10, paddingHorizontal: 24 }}>
        <View style={{ width: compact ? 40 : 56, height: compact ? 40 : 56, borderRadius: 28, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="lock-closed" size={compact ? 18 : 24} color="accent" />
        </View>
        <Text variant={compact ? 'label' : 'title'} align="center">
          Subscribers only
        </Text>
        <Text variant="bodySm" color="textSecondary" align="center">
          {describeLockedMedia(post.lockedPreview)}
          {plan ? ` · ${planPriceLabel(plan)}` : ''}
        </Text>
        {isMe(post.author.id) ? null : plan ? (
          <Button label={`Subscribe · ${planPriceLabel(plan)}`} icon="star-outline" size={compact ? 'sm' : 'md'} onPress={() => setSheet(true)} style={{ marginTop: 4 }} />
        ) : (
          <Text variant="caption" color="textMuted" align="center">
            {post.author.name} is not accepting new subscribers right now.
          </Text>
        )}
      </View>
      <SubscribeSheet visible={sheet} onClose={() => setSheet(false)} creatorId={post.author.id} creatorName={post.author.name} />
    </View>
  );
}

/** Grid tile for a locked post: a lock and nothing else. Tapping opens the post, which offers Subscribe. */
export function LockedTile({ post, width, height, radius = 4 }: { post: Post; width: number; height: number; radius?: number }) {
  const t = useTheme();
  const nav = useAppNavigation();
  return (
    <PressableScale onPress={() => nav.push('PostDetail', { postId: post.id })} scaleTo={0.97} accessibilityLabel={`Subscribers-only post by ${post.author.name}`}>
      <View style={{ width, height, borderRadius: radius, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', gap: 4 }}>
        <View style={{ position: 'absolute', width: width * 1.1, height: width * 1.1, borderRadius: width, backgroundColor: t.colors.accentSoft, top: -width * 0.5, left: -width * 0.3 }} />
        <Icon name="lock-closed" size={20} color="accent" />
        {post.lockedPreview?.subscription ? (
          <Text variant="micro" color="textSecondary">
            {rupees(post.lockedPreview.subscription.priceMinor, post.lockedPreview.subscription.currency)}/mo
          </Text>
        ) : null}
      </View>
    </PressableScale>
  );
}
