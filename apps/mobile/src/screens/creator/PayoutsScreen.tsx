import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, EmptyState, Header, LoadingState, Screen } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useCancelPayout, usePayouts } from '../../hooks/creatorQueries';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { ConnectToServer } from './CreatorHubScreen';
import { errorMessage } from './shared';
import { PayoutCard } from './WalletScreen';

export function PayoutsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const payouts = usePayouts();
  const cancel = useCancelPayout();
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const items = useMemo(() => payouts.data?.pages.flatMap((p) => p.items) ?? [], [payouts.data]);

  return (
    <Screen>
      <Header title="Withdrawals" />
      {!isLiveMode ? (
        <ConnectToServer what="Withdrawals" />
      ) : payouts.isLoading ? (
        <LoadingState />
      ) : payouts.isError ? (
        <EmptyState icon="alert-circle-outline" title="Could not load withdrawals" message={errorMessage(payouts.error)} action="Try again" onAction={() => void payouts.refetch()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(p) => p.id}
          onRefresh={() => void payouts.refetch()}
          refreshing={payouts.isRefetching && !payouts.isFetchingNextPage}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (payouts.hasNextPage && !payouts.isFetchingNextPage) void payouts.fetchNextPage();
          }}
          contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingTop: 6, paddingBottom: insets.bottom + 24, gap: t.spacing.md }}
          renderItem={({ item }) => (
            <PayoutCard
              payout={item}
              cancelling={cancel.isPending && cancellingId === item.id}
              onCancel={() => {
                setCancellingId(item.id);
                cancel.mutate(item.id, {
                  onSuccess: () => toast('Withdrawal cancelled. The amount is back in your available balance.', 'success'),
                  onError: (e) => toast(errorMessage(e), 'danger'),
                  onSettled: () => setCancellingId(null),
                });
              }}
            />
          )}
          ListEmptyComponent={<EmptyState icon="card-outline" title="No withdrawals yet" message="When you withdraw from your wallet, each request and its status appears here." />}
          ListFooterComponent={payouts.hasNextPage ? <View style={{ alignItems: 'center', paddingVertical: t.spacing.md }}>{payouts.isFetchingNextPage ? <ActivityIndicator color={t.colors.accent} accessibilityLabel="Loading more withdrawals" /> : <Button label="Load more" variant="ghost" onPress={() => void payouts.fetchNextPage()} />}</View> : undefined}
        />
      )}
    </Screen>
  );
}
