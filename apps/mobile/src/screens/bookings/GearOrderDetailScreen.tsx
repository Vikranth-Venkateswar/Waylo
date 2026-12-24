import React, { useState } from 'react';
import { View } from 'react-native';
import { Badge, Banner, Button, Card, ConfirmDialog, EmptyState, Header, ListingImage, LoadingState, PressableScale, Screen, StatusSteps, SummaryRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useCancelGearOrder, useGearOrder } from '../../hooks/bookings';
import type { ScreenProps } from '../../navigation/types';
import type { GearOrderDto } from '../../services/http/marketplace';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { canCancelOrder, formatDay, orderStatusMeta, orderSteps, todayIst } from '../../utils/booking';
import { formatMoney } from '../../utils/money';
import { HostContact, Section } from './shared';

const when = (iso: string | null) => (iso ? formatDay(todayIst(new Date(iso)), true) : undefined);

function stepDetail(o: GearOrderDto, key: string): string | undefined {
  switch (key) {
    case 'placed':
      return when(o.createdAt);
    case 'confirmed':
      return when(o.confirmedAt);
    case 'shipped':
      return o.shippedAt ? [when(o.shippedAt), o.trackingInfo ? `Tracking: ${o.trackingInfo}` : null].filter(Boolean).join(' · ') : undefined;
    case 'delivered':
      return when(o.deliveredAt);
    default:
      return undefined;
  }
}

/** One gear order: progress, tracking, address, money and cancellation. */
export function GearOrderDetailScreen({ route, navigation }: ScreenProps<'GearOrderDetail'>) {
  const t = useTheme();
  const q = useGearOrder(route.params.orderId);
  const o = q.data;
  const cancel = useCancelGearOrder();
  const [confirm, setConfirm] = useState(false);

  if (!isLiveMode || !o) {
    return (
      <Screen>
        <Header title="Order" />
        {!isLiveMode ? (
          <EmptyState icon="bag-handle-outline" title="Orders need the live app" message="Gear orders are available only when the app is connected to the server." />
        ) : q.isLoading ? <LoadingState /> : <EmptyState icon="cloud-offline-outline" title="Couldn't load this order" message={errorMessage(q.error, "It may have been removed, or you're offline.")} action="Retry" onAction={() => void q.refetch()} />}
      </Screen>
    );
  }

  const status = orderStatusMeta(o.status);
  const money = (m: number) => formatMoney(m, { currency: o.currency });
  const steps = orderSteps(o.status).map((s) => ({ ...s, detail: stepDetail(o, s.key) }));
  const d = o.delivery;

  return (
    <Screen scroll padded onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Header title={`Order ${o.code}`} subtitle="Cash on delivery" />

      {route.params.justPlaced && o.status !== 'cancelled' ? (
        <Banner
          tone="success"
          icon="checkmark-circle-outline"
          title="Order placed"
          text={`The seller has been told. Keep ${money(o.amountMinor)} ready to pay in cash when it arrives.`}
          action="Go to My bookings"
          onAction={() => navigation.navigate('MyBookings', { tab: 'orders' })}
          style={{ marginTop: t.spacing.md }}
        />
      ) : null}

      <PressableScale
        onPress={() => o.product.id && navigation.navigate('GearDetail', { id: o.product.id })}
        disabled={!o.product.id}
        scaleTo={0.985}
        accessibilityLabel={`Open ${o.product.name}`}
        style={{ flexDirection: 'row', gap: t.spacing.md, alignItems: 'center', marginTop: t.spacing.md }}
      >
        <ListingImage uri={o.product.image ?? undefined} width={72} height={72} radius={t.radius.sm} icon="bag-handle-outline" />
        <View style={{ flex: 1 }}>
          {o.product.brand ? (
            <Text variant="caption" color="textMuted">
              {o.product.brand}
            </Text>
          ) : null}
          <Text variant="title" numberOfLines={2}>
            {o.product.name}
          </Text>
          <Badge label={status.label} tone={status.tone} style={{ marginTop: t.spacing.sm, alignSelf: 'flex-start' }} />
        </View>
      </PressableScale>

      {o.status === 'cancelled' ? (
        <Banner
          tone="neutral"
          icon="close-circle-outline"
          style={{ marginTop: t.spacing.lg }}
          title={o.cancelledBy === 'seller' ? 'Cancelled by the seller' : 'You cancelled this order'}
          text={`${o.cancelReason ? `${o.cancelReason}. ` : ''}Nothing is due.`}
        />
      ) : (
        <Section title="Progress">
          <Card>
            <StatusSteps steps={steps} />
          </Card>
        </Section>
      )}

      <Section title="Payment">
        <Card>
          <SummaryRow label={`${money(o.unitPriceMinor)} × ${o.quantity}`} value={money(o.unitPriceMinor * o.quantity)} />
          <SummaryRow label="Delivery" value={o.shippingMinor > 0 ? money(o.shippingMinor) : 'Free'} />
          <SummaryRow label={o.status === 'delivered' ? 'Total (cash on delivery)' : 'Pay in cash on delivery'} value={money(o.amountMinor)} strong />
        </Card>
      </Section>

      <Section title="Delivery address">
        <Card>
          <Text variant="title">{d.name}</Text>
          <Text variant="body" color="textSecondary" style={{ marginTop: t.spacing.xxs }}>
            {d.addressLine}
          </Text>
          <Text variant="body" color="textSecondary">
            {d.city}, {d.state} {d.pincode}
          </Text>
          <Text variant="bodySm" color="textMuted" style={{ marginTop: t.spacing.xs }}>
            {d.phone}
          </Text>
          {o.note ? (
            <Text variant="bodySm" color="textMuted" style={{ marginTop: t.spacing.sm }}>
              Note: {o.note}
            </Text>
          ) : null}
        </Card>
      </Section>

      {o.seller ? (
        <Section title="Seller">
          <HostContact name={o.seller.name} phone={o.seller.phone} label="Seller" />
        </Section>
      ) : null}

      {canCancelOrder(o.status) ? (
        <Button label="Cancel order" variant="dangerSoft" onPress={() => setConfirm(true)} loading={cancel.isPending} full style={{ marginTop: t.spacing.xl }} />
      ) : null}

      <ConfirmDialog
        visible={confirm}
        title="Cancel this order?"
        message={`${o.quantity} × ${o.product.name} will be cancelled. Nothing has been paid.`}
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        danger
        icon="close-circle-outline"
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          cancel.mutate(
            { id: o.id },
            {
              onSuccess: () => toast('Order cancelled. Nothing is due.', 'success'),
              onError: (e) => {
                toast(errorMessage(e, 'The order could not be cancelled. Try again.'), 'danger');
                void q.refetch();
              },
            },
          );
        }}
      />
    </Screen>
  );
}
