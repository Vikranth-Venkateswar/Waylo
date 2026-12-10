import React, { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, ConfirmDialog, EmptyState, Header, LoadingState, Screen, SegmentedControl, UserRow } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { refreshSubscriptionData, useSubscribers } from '../../hooks/subscriptions';
import { mapUserSummary } from '../../services/http/dto';
import { rupees, type SubscriberDto, subscriptionLine, subscriptionsApi, subscriptionView } from '../../services/http/subscriptions';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';

type Filter = 'active' | 'cancelling' | 'ended';

const EMPTY: Record<Filter, { title: string; message: string }> = {
  active: { title: 'No active subscribers yet', message: 'People who subscribe to you appear here once their payment is confirmed.' },
  cancelling: { title: 'Nobody is leaving', message: 'Subscribers who cancelled but still have paid time left appear here.' },
  ended: { title: 'No ended subscriptions', message: 'Subscriptions that were cancelled, expired or revoked appear here.' },
};

/** The creator's subscribers, with the option to stop someone's renewal. */
export function SubscribersScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<Filter>('active');
  const { subscribers, isLoading, error, hasMore, loadMore, refetch, isRefetching } = useSubscribers(filter);
  const [removing, setRemoving] = useState<SubscriberDto | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await subscriptionsApi.removeSubscriber(removing.id);
      refreshSubscriptionData();
      toast(`${removing.subscriber.name} will not renew. The period they paid for is honoured.`, 'success');
    } catch (e) {
      toast(errorMessage(e, 'That could not be done. Try again.'), 'danger');
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  return (
    <Screen>
      <Header title="Subscribers" />
      {!isLiveMode ? (
        <EmptyState icon="cloud-offline-outline" title="Connect to a server" message="Subscribers come from a server. This demo has none, so there is nothing to show here." />
      ) : (
        <>
          <SegmentedControl
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'cancelling', label: 'Cancelling' },
              { value: 'ended', label: 'Ended' },
            ]}
            style={{ marginHorizontal: t.spacing.lg, marginBottom: 8 }}
          />
          {isLoading ? (
            <LoadingState />
          ) : (
            <FlatList
              data={subscribers}
              keyExtractor={(s) => s.id}
              refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={t.colors.textMuted} />}
              onEndReached={hasMore ? loadMore : undefined}
              onEndReachedThreshold={0.4}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: insets.bottom + t.spacing.xxl, flexGrow: 1 }}
              ListEmptyComponent={
                error ? (
                  <EmptyState icon="alert-circle-outline" title="Could not load subscribers" message={errorMessage(error, 'Check your connection and try again.')} action="Try again" onAction={() => void refetch()} />
                ) : (
                  <EmptyState icon="people-outline" title={EMPTY[filter].title} message={EMPTY[filter].message} />
                )
              }
              renderItem={({ item }) => {
                const line = subscriptionLine(subscriptionView(item));
                const canRemove = item.active && !item.cancelAtPeriodEnd;
                return (
                  <UserRow
                    user={mapUserSummary(item.subscriber)}
                    subtitle={`${rupees(item.priceMinor, item.currency)}/month${line ? ` · ${line}` : ''}`}
                    right={canRemove ? <Button label="Remove" size="sm" variant="secondary" onPress={() => setRemoving(item)} accessibilityLabel={`Remove ${item.subscriber.name} as a subscriber`} /> : <View />}
                    style={{ paddingHorizontal: t.spacing.lg }}
                  />
                );
              }}
            />
          )}
        </>
      )}
      <ConfirmDialog
        visible={!!removing}
        title={`Remove ${removing?.subscriber.name ?? 'subscriber'}?`}
        message="Their subscription will not renew. They keep access until the end of the period they already paid for, and nothing is refunded. To cut someone off immediately, block them from their profile."
        confirmLabel={busy ? 'Removing…' : 'Stop renewal'}
        cancelLabel="Keep"
        danger
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </Screen>
  );
}
