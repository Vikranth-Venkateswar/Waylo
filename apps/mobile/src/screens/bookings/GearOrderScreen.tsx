import React, { useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, EmptyState, Header, Input, ListingImage, LoadingState, Screen, Stepper, SummaryRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { usePlaceGearOrder } from '../../hooks/bookings';
import { useGearItem } from '../../hooks/explore';
import type { ScreenProps } from '../../navigation/types';
import { isHttpError } from '../../services/http';
import { newIdempotencyKey } from '../../services/http/payments';
import { useAuthStore } from '../../stores/authStore';
import { errorMessage } from '../../stores/socialStore';
import { useTheme } from '../../theme';
import { checkLength, checkName, checkPhone, checkPincode, clamp, createAttemptKeys, gearItemsMinor, gearTotalMinor, maxGearQuantity } from '../../utils/booking';
import { formatMoney } from '../../utils/money';
import { Section } from './shared';

interface Address {
  name: string;
  phone: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
}

const addressErrors = (a: Address) => ({
  name: checkName(a.name),
  phone: checkPhone(a.phone),
  addressLine: checkLength(a.addressLine, 'address', 5, 300),
  city: checkLength(a.city, 'city', 2, 80),
  state: checkLength(a.state, 'state', 2, 80),
  pincode: checkPincode(a.pincode),
});

/** Quantity, delivery address and a cash-on-delivery order. No payment step. */
export function GearOrderScreen({ route, navigation }: ScreenProps<'OrderGear'>) {
  const t = useTheme();
  const q = useGearItem(route.params.id);
  const g = q.data;
  const meName = useAuthStore((st) => st.me.name);
  const mePhone = useAuthStore((st) => st.account?.phone ?? '');
  const [quantity, setQuantity] = useState(1);
  const [address, setAddress] = useState<Address>({ name: meName ?? '', phone: mePhone, addressLine: '', city: '', state: '', pincode: '' });
  const [note, setNote] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keys] = useState(() => createAttemptKeys(newIdempotencyKey));
  const place = usePlaceGearOrder();

  if (!isLiveMode) {
    return (
      <Screen>
        <Header title="Order" />
        <EmptyState icon="bag-handle-outline" title="Ordering needs the live app" message="Gear can be ordered only when the app is connected to the server." />
      </Screen>
    );
  }
  if (q.isLoading) {
    return (
      <Screen>
        <Header title="Order" />
        <LoadingState />
      </Screen>
    );
  }
  if (!g || g.isSample) {
    return (
      <Screen>
        <Header title="Order" />
        <EmptyState icon="bag-handle-outline" title="This product can't be ordered" message="It may be a sample product, or the seller has paused it." action="Back" onAction={() => navigation.goBack()} />
      </Screen>
    );
  }

  const maxQty = maxGearQuantity(g.stock);
  const outOfStock = !g.purchasable || maxQty === 0;
  const qty = clamp(quantity, 1, Math.max(1, maxQty));
  const items = gearItemsMinor(g.priceMinor, qty);
  const total = gearTotalMinor(g.priceMinor, qty, g.shippingMinor);
  const money = (m: number) => formatMoney(m, { currency: g.currency });
  const errs = addressErrors(address);
  const shown = (k: keyof Address) => (showErrors ? errs[k] : undefined);
  const set = (k: keyof Address) => (v: string) => setAddress((a) => ({ ...a, [k]: v }));

  const submit = () => {
    setError(null);
    if (Object.values(errs).some(Boolean)) {
      setShowErrors(true);
      return;
    }
    const input = {
      productId: g.id,
      quantity: qty,
      delivery: {
        name: address.name.trim(),
        phone: address.phone.trim(),
        addressLine: address.addressLine.trim(),
        city: address.city.trim(),
        state: address.state.trim(),
        pincode: address.pincode.trim(),
      },
      note: note.trim(),
    };
    place.mutate(
      { input, key: keys.keyFor(input) },
      {
        onSuccess: (order) => {
          keys.reset();
          navigation.replace('GearOrderDetail', { orderId: order.id, justPlaced: true });
        },
        onError: (e) => {
          setError(errorMessage(e, 'The order could not be placed. Please try again.'));
          if (isHttpError(e) && e.code === 'out_of_stock') void q.refetch();
        },
      },
    );
  };

  return (
    <Screen
      scroll
      keyboard
      padded
      footer={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.md }}>
          <View style={{ flex: 1 }}>
            <Text variant="h3" tabular numberOfLines={1}>
              {money(total)}
            </Text>
            <Text variant="caption" color="textMuted" numberOfLines={1}>
              Pay in cash on delivery
            </Text>
          </View>
          <Button label={outOfStock ? 'Out of stock' : 'Place order'} onPress={submit} loading={place.isPending} disabled={outOfStock} />
        </View>
      }
    >
      <Header title="Order" subtitle={g.name} />

      <Card style={{ marginTop: t.spacing.md, flexDirection: 'row', gap: t.spacing.md, alignItems: 'center' }}>
        <ListingImage uri={g.images[0]} width={64} height={64} radius={t.radius.sm} icon="bag-handle-outline" />
        <View style={{ flex: 1 }}>
          <Text variant="caption" color="textMuted">
            {g.brand}
          </Text>
          <Text variant="title" numberOfLines={2}>
            {g.name}
          </Text>
          <Text variant="bodySm" color={outOfStock ? 'danger' : g.stock <= 5 ? 'warning' : 'textSecondary'}>
            {outOfStock ? 'Out of stock' : g.stock <= 5 ? `Only ${g.stock} left` : 'In stock'}
          </Text>
        </View>
      </Card>

      {!outOfStock ? (
        <Section title="Quantity">
          <Card>
            <Stepper label="Quantity" hint={maxQty < g.stock ? `Up to ${maxQty} per order` : `${g.stock} available`} value={qty} min={1} max={maxQty} onChange={setQuantity} />
          </Card>
        </Section>
      ) : null}

      <Section title="Delivery address">
        <View style={{ gap: t.spacing.md }}>
          <Input label="Full name" value={address.name} onChangeText={set('name')} autoCapitalize="words" autoComplete="name" maxLength={80} error={shown('name')} />
          <Input label="Phone" value={address.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" maxLength={20} placeholder="+91 98765 43210" error={shown('phone')} />
          <Input label="Address" value={address.addressLine} onChangeText={set('addressLine')} placeholder="House, street, area, landmark" multiline maxLength={300} error={shown('addressLine')} />
          <View style={{ flexDirection: 'row', gap: t.spacing.md }}>
            <Input label="City" value={address.city} onChangeText={set('city')} autoCapitalize="words" maxLength={80} error={shown('city')} containerStyle={{ flex: 1 }} />
            <Input label="State" value={address.state} onChangeText={set('state')} autoCapitalize="words" maxLength={80} error={shown('state')} containerStyle={{ flex: 1 }} />
          </View>
          <Input label="PIN code" value={address.pincode} onChangeText={(v) => set('pincode')(v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} autoComplete="postal-code" error={shown('pincode')} />
          <Input label="Note for the seller (optional)" value={note} onChangeText={setNote} multiline maxLength={500} />
        </View>
      </Section>

      <Section title="Order summary">
        <Card>
          <SummaryRow label={`${money(g.priceMinor)} × ${qty}`} value={money(items)} />
          <SummaryRow label="Delivery" value={g.shippingMinor > 0 ? money(g.shippingMinor) : 'Free'} />
          <SummaryRow label="Total" value={money(total)} strong />
        </Card>
      </Section>

      <Banner tone="info" icon="cash-outline" title="Pay in cash on delivery" style={{ marginTop: t.spacing.xl }} text="Nothing is charged now. Pay the total to the courier when your order arrives. You can cancel until it ships." />
      {error ? <Banner tone="danger" text={error} style={{ marginTop: t.spacing.md }} /> : null}
    </Screen>
  );
}
