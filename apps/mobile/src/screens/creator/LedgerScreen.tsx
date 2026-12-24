import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, Chip, ChipRow, EmptyState, Header, LoadingState, Screen, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useLedger } from '../../hooks/creatorQueries';
import type { LedgerEntry, LedgerSource } from '../../services/http/creator';
import { useTheme } from '../../theme';
import { formatMoney, formatPercent, formatSignedMoney } from '../../utils/money';
import { ConnectToServer } from './CreatorHubScreen';
import { hasBreakdown, ledgerBucketLabel, ledgerSourceLabel, ledgerTypeLabel } from './creatorLogic';
import { errorMessage, formatDate, formatDateTime } from './shared';

const FILTERS: { value: LedgerSource | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'subscription', label: 'Subscriptions' },
  { value: 'ads', label: 'Ads' },
  { value: 'payout', label: 'Withdrawals' },
  { value: 'adjustment', label: 'Adjustments' },
];

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ minWidth: 72 }}>
      <Text variant="micro" color="textMuted">
        {label}
      </Text>
      <Text variant="bodySm" tabular>
        {value}
      </Text>
    </View>
  );
}

/** One ledger row. Every figure is printed as the server sent it. */
function Row({ entry: e }: { entry: LedgerEntry }) {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text variant="label" numberOfLines={1}>
            {ledgerTypeLabel(e.type)} · {ledgerSourceLabel(e.source)}
          </Text>
          <Text variant="caption" color="textSecondary" numberOfLines={2}>
            {e.description ? `${e.description} · ` : ''}
            {formatDateTime(e.createdAt)}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Text variant="statSm" tabular color={e.amountMinor < 0 ? 'danger' : 'text'}>
            {formatSignedMoney(e.amountMinor, { currency: e.currency })}
          </Text>
          <Badge label={ledgerBucketLabel(e.bucket)} tone={e.bucket === 'available' ? 'success' : e.bucket === 'pending' ? 'warning' : 'neutral'} />
        </View>
      </View>
      {hasBreakdown(e) ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
          <Detail label="Gross" value={formatMoney(e.grossMinor, { currency: e.currency })} />
          <Detail label="Tax" value={formatMoney(e.taxMinor ?? 0, { currency: e.currency })} />
          <Detail label={e.commissionPercent != null ? `Commission ${formatPercent(e.commissionPercent)}` : 'Commission'} value={formatMoney(e.commissionMinor ?? 0, { currency: e.currency })} />
          <Detail label="Net" value={formatMoney(e.amountMinor, { currency: e.currency })} />
        </View>
      ) : null}
      {e.type === 'earning' && e.bucket === 'pending' && e.availableAt ? (
        <Text variant="caption" color="textMuted" style={{ marginTop: 6 }}>
          Available from {formatDate(e.availableAt)}
        </Text>
      ) : null}
    </View>
  );
}

export function LedgerScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<LedgerSource | 'all'>('all');
  const ledger = useLedger(filter === 'all' ? undefined : filter);
  const entries = useMemo(() => ledger.data?.pages.flatMap((p) => p.items) ?? [], [ledger.data]);

  return (
    <Screen>
      <Header title="Transaction history" />
      {!isLiveMode ? (
        <ConnectToServer what="Transactions" />
      ) : (
        <>
          <ChipRow style={{ marginBottom: 6 }}>
            {FILTERS.map((f) => (
              <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} size="sm" />
            ))}
          </ChipRow>
          {ledger.isLoading ? (
            <LoadingState />
          ) : ledger.isError ? (
            <EmptyState icon="alert-circle-outline" title="Could not load transactions" message={errorMessage(ledger.error)} action="Try again" onAction={() => void ledger.refetch()} />
          ) : (
            <FlatList
              data={entries}
              keyExtractor={(e) => e.id}
              renderItem={({ item }) => <Row entry={item} />}
              onRefresh={() => void ledger.refetch()}
              refreshing={ledger.isRefetching && !ledger.isFetchingNextPage}
              onEndReachedThreshold={0.4}
              onEndReached={() => {
                if (ledger.hasNextPage && !ledger.isFetchingNextPage) void ledger.fetchNextPage();
              }}
              contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
              ListEmptyComponent={<EmptyState icon="receipt-outline" title="No transactions yet" message={filter === 'all' ? 'Earnings, refunds and withdrawals appear here as they happen.' : 'Nothing from this source yet.'} />}
              ListFooterComponent={
                ledger.isFetchingNextPage ? (
                  <View style={{ padding: t.spacing.lg, alignItems: 'center' }}>
                    <ActivityIndicator color={t.colors.accent} accessibilityLabel="Loading more transactions" />
                  </View>
                ) : ledger.hasNextPage ? (
                  <Button label="Load more" variant="ghost" onPress={() => void ledger.fetchNextPage()} />
                ) : undefined
              }
            />
          )}
        </>
      )}
    </Screen>
  );
}
