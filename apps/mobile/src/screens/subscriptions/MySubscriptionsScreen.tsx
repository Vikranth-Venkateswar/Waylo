import React, { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, ConfirmDialog, EmptyState, Header, LoadingState, Screen, SegmentedControl, Text, UserRow } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { refreshSubscriptionData, useMySubscriptionPayments, useMySubscriptions } from '../../hooks/subscriptions';
import type { ScreenProps } from '../../navigation/types';
import { mapUserSummary } from '../../services/http/dto';
import type { PaymentOrderDto } from '../../services/http/payments';
import { rupees, type SubscriptionDto, subscriptionLine, subscriptionsApi, subscriptionView } from '../../services/http/subscriptions';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatDateTime } from '../../utils/format';

type Tab = 'subscriptions' | 'payments';

const PAYMENT_STATUS: Record<string, { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }> = {
  paid: { label: 'Paid', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  refunded: { label: 'Refunded', tone: 'neutral' },
  partiallyRefunded: { label: 'Partly refunded', tone: 'neutral' },
  disputed: { label: 'Disputed', tone: 'warning' },
  chargeback: { label: 'Charged back', tone: 'neutral' },
};

function PaymentRow({ payment }: { payment: PaymentOrderDto }) {
  const t = useTheme();
  const status = PAYMENT_STATUS[payment.status] ?? { label: payment.status, tone: 'neutral' as const };
  return (
    <View style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.colors.border, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text variant="bodyMedium" style={{ flex: 1 }} numberOfLines={1}>
          {payment.creator ? `Subscription to ${payment.creator.name}` : 'Subscription'}
        </Text>
        <Text variant="label" tabular>
          {rupees(payment.amountMinor, payment.currency)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text variant="caption" color="textMuted" style={{ flex: 1 }} numberOfLines={1}>
          {formatDateTime(payment.paidAt ?? payment.createdAt)}
          {payment.refundedMinor > 0 ? ` · ${rupees(payment.refundedMinor, payment.currency)} refunded` : ''}
        </Text>
        <Badge label={status.label} tone={status.tone} />
      </View>
    </View>
  );
}

/** The creators the signed-in person subscribes to, and what they have paid. */
export function MySubscriptionsScreen({ navigation }: ScreenProps<'MySubscriptions'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('subscriptions');
  const subs = useMySubscriptions();
  const pays = useMySubscriptionPayments(tab === 'payments');
  const [cancelling, setCancelling] = useState<SubscriptionDto | null>(null);
  const [busy, setBusy] = useState(false);

  const cancel = async () => {
    if (!cancelling) return;
    setBusy(true);
    try {
      await subscriptionsApi.cancel(cancelling.id);
      refreshSubscriptionData(cancelling.creator.id);
      toast('Renewal cancelled. You keep access until the end of the period you paid for.', 'success');
    } catch (e) {
      toast(errorMessage(e, 'The subscription could not be cancelled. Try again.'), 'danger');
    } finally {
      setBusy(false);
      setCancelling(null);
    }
  };

  const listProps = {
    showsVerticalScrollIndicator: false,
    onEndReachedThreshold: 0.4,
    contentContainerStyle: { paddingBottom: insets.bottom + t.spacing.xxl, flexGrow: 1 },
  } as const;

  return (
    <Screen>
      <Header title="My subscriptions" />
      {!isLiveMode ? (
        <EmptyState icon="cloud-offline-outline" title="Connect to a server" message="Subscriptions and payments come from a server. This demo has none, so there is nothing to show here." />
      ) : (
        <>
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { value: 'subscriptions', label: 'Subscriptions' },
              { value: 'payments', label: 'Payments' },
            ]}
            style={{ marginHorizontal: t.spacing.lg, marginBottom: 8 }}
          />
          {tab === 'subscriptions' ? (
            subs.isLoading ? (
              <LoadingState />
            ) : (
              <FlatList
                {...listProps}
                data={subs.subscriptions}
                keyExtractor={(s) => s.id}
                refreshControl={<RefreshControl refreshing={subs.isRefetching} onRefresh={() => void subs.refetch()} tintColor={t.colors.textMuted} />}
                onEndReached={subs.hasMore ? subs.loadMore : undefined}
                ListEmptyComponent={
                  subs.error ? (
                    <EmptyState icon="alert-circle-outline" title="Could not load subscriptions" message={errorMessage(subs.error, 'Check your connection and try again.')} action="Try again" onAction={() => void subs.refetch()} />
                  ) : (
                    <EmptyState
                      icon="star-outline"
                      title="No subscriptions yet"
                      message="When you subscribe to a creator for their exclusive posts, it appears here with its renewal date."
                      action="Explore creators"
                      onAction={() => navigation.navigate('Main', { screen: 'Explore' })}
                    />
                  )
                }
                renderItem={({ item }) => {
                  const view = subscriptionView(item);
                  const canCancel = view.kind === 'active' || view.kind === 'pastDue';
                  const canResubscribe = view.kind === 'ended' || view.kind === 'none';
                  return (
                    <UserRow
                      user={mapUserSummary(item.creator)}
                      subtitle={`${rupees(item.priceMinor, item.currency)}/month · ${subscriptionLine(view)}`}
                      right={
                        canCancel ? (
                          <Button label="Cancel" size="sm" variant="secondary" onPress={() => setCancelling(item)} accessibilityLabel={`Cancel your subscription to ${item.creator.name}`} />
                        ) : canResubscribe ? (
                          <Button label="View" size="sm" variant="secondary" onPress={() => navigation.push('UserProfile', { userId: item.creator.id })} accessibilityLabel={`Open ${item.creator.name}'s profile`} />
                        ) : (
                          <View />
                        )
                      }
                      style={{ paddingHorizontal: t.spacing.lg }}
                    />
                  );
                }}
              />
            )
          ) : pays.isLoading ? (
            <LoadingState />
          ) : (
            <FlatList
              {...listProps}
              data={pays.payments}
              keyExtractor={(p) => p.id}
              renderItem={({ item }) => <PaymentRow payment={item} />}
              refreshControl={<RefreshControl refreshing={pays.isRefetching} onRefresh={() => void pays.refetch()} tintColor={t.colors.textMuted} />}
              onEndReached={pays.hasMore ? pays.loadMore : undefined}
              ListEmptyComponent={
                pays.error ? (
                  <EmptyState icon="alert-circle-outline" title="Could not load payments" message={errorMessage(pays.error, 'Check your connection and try again.')} action="Try again" onAction={() => void pays.refetch()} />
                ) : (
                  <EmptyState icon="receipt-outline" title="No payments yet" message="Each subscription charge, including renewals and refunds, is listed here." />
                )
              }
            />
          )}
        </>
      )}
      <ConfirmDialog
        visible={!!cancelling}
        title="Cancel subscription?"
        message={`Your subscription to ${cancelling?.creator.name ?? 'this creator'} will not renew. You keep access to exclusive posts until the end of the period you already paid for.`}
        confirmLabel={busy ? 'Cancelling…' : 'Cancel subscription'}
        cancelLabel="Keep it"
        danger
        onConfirm={() => void cancel()}
        onCancel={() => setCancelling(null)}
      />
    </Screen>
  );
}
