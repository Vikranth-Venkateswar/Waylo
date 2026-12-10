import React from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, EmptyState, Header, LoadingState, Screen, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useSubscriptionEarnings } from '../../hooks/subscriptions';
import { type LedgerEntryDto, rupees } from '../../services/http/subscriptions';
import { errorMessage } from '../../stores/socialStore';
import { useTheme } from '../../theme';
import { formatDateTime } from '../../utils/format';

const TITLES: Record<string, string> = {
  earning: 'Subscription payment',
  release: 'Moved to available balance',
  refundReversal: 'Refund',
  chargebackReversal: 'Chargeback',
};

/** Every figure on a row comes from the server's ledger; nothing is calculated here. */
function Row({ entry }: { entry: LedgerEntryDto }) {
  const t = useTheme();
  const negative = entry.amountMinor < 0;
  const sign = entry.amountMinor > 0 ? '+' : '';
  return (
    <View style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.colors.border, gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text variant="bodyMedium" style={{ flex: 1 }} numberOfLines={1}>
          {TITLES[entry.type] ?? entry.description}
        </Text>
        <Text variant="label" tabular color={negative ? 'danger' : 'text'}>
          {sign}
          {rupees(entry.amountMinor, entry.currency)}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text variant="caption" color="textMuted" style={{ flex: 1 }} numberOfLines={1}>
          {formatDateTime(entry.createdAt)}
        </Text>
        <Badge label={entry.bucket === 'pending' ? 'Pending' : entry.bucket === 'available' ? 'Available' : 'Paid out'} tone={entry.bucket === 'pending' ? 'warning' : 'success'} />
      </View>
      {entry.type === 'earning' && entry.grossMinor != null ? (
        <Text variant="caption" color="textSecondary">
          Subscriber paid {rupees(entry.grossMinor, entry.currency)}
          {entry.taxMinor ? ` · tax ${rupees(entry.taxMinor, entry.currency)}` : ''}
          {entry.commissionMinor != null ? ` · platform ${entry.commissionPercent != null ? `${entry.commissionPercent}% ` : ''}${rupees(entry.commissionMinor, entry.currency)}` : ''}
        </Text>
      ) : null}
    </View>
  );
}

export function SubscriptionEarningsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { entries, isLoading, error, hasMore, loadMore, refetch, isRefetching } = useSubscriptionEarnings();

  return (
    <Screen>
      <Header title="Subscription earnings" subtitle="Your share of each payment, after commission" />
      {!isLiveMode ? (
        <EmptyState icon="cloud-offline-outline" title="Connect to a server" message="Earnings come from real payments recorded by a server. This demo has none, so nothing is shown." />
      ) : isLoading ? (
        <LoadingState />
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(e) => e.id}
          renderItem={({ item }) => <Row entry={item} />}
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} tintColor={t.colors.textMuted} />}
          onEndReached={hasMore ? loadMore : undefined}
          onEndReachedThreshold={0.4}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: insets.bottom + t.spacing.xxl, flexGrow: 1 }}
          ListEmptyComponent={
            error ? (
              <EmptyState icon="alert-circle-outline" title="Could not load earnings" message={errorMessage(error, 'Check your connection and try again.')} action="Try again" onAction={() => void refetch()} />
            ) : (
              <EmptyState icon="receipt-outline" title="No subscription earnings yet" message="Each confirmed subscription payment appears here with the amount paid, the platform commission and your share." />
            )
          }
        />
      )}
    </Screen>
  );
}
