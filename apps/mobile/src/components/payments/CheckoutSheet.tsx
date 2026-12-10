import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { View } from 'react-native';
import { isLiveMode } from '../../config/runtime';
import { type CreatedPayment, isPaid, type PaymentOrderDto, paymentsApi } from '../../services/http/payments';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatMoney } from '../../utils/money';
import { Button } from '../ui/Buttons';
import { Banner } from '../ui/Controls';
import { BottomSheet } from '../ui/Overlays';
import { Text } from '../ui/Text';

/** Which gateway the server uses. Cached: it only changes when the server is reconfigured. */
export function usePaymentsConfig() {
  const q = useQuery({ queryKey: ['payments', 'config'], queryFn: paymentsApi.config, enabled: isLiveMode, staleTime: 5 * 60_000 });
  return { config: q.data, isLoading: q.isLoading };
}

interface CheckoutSheetProps {
  /** The `payment` object a "start a payment" endpoint returned. Null hides the sheet. */
  payment: CreatedPayment | null;
  /** What is being bought, e.g. "Subscription to Asha". */
  title: string;
  description?: string;
  onClose: () => void;
  /** Called only after the SERVER reports the order as paid. */
  onPaid: (order: PaymentOrderDto) => void;
}

/**
 * The one place the app completes a payment (creator subscriptions).
 *
 *  - Development provider (`testMode`): a clearly labelled test confirmation.
 *    No money moves; the server still confirms through its signed-webhook path.
 *  - A real gateway: this build has no gateway SDK, so it says so instead of
 *    pretending. Nothing is ever treated as paid on the app's own word: after
 *    checkout the order is read back from the server.
 */
export function CheckoutSheet({ payment, title, description, onClose, onPaid }: CheckoutSheetProps) {
  const t = useTheme();
  const { config, isLoading } = usePaymentsConfig();
  const [busy, setBusy] = useState(false);
  const order = payment?.order;
  const testMode = !!config?.testMode && payment?.checkout?.testMode === true;

  const complete = async () => {
    if (!order || busy) return;
    setBusy(true);
    try {
      await paymentsApi.mockComplete(order.id, 'paid');
      // The source of truth is the order as the server now holds it.
      const confirmed = await paymentsApi.get(order.id);
      if (isPaid(confirmed)) {
        onPaid(confirmed);
        onClose();
      } else {
        toast('The payment was not completed.', 'danger');
      }
    } catch (e) {
      toast(errorMessage(e, 'The payment could not be completed. Try again.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible={!!payment} onClose={busy ? () => undefined : onClose} title={title} subtitle={description} locked={busy}>
      {order ? (
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: t.spacing.lg, gap: t.spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <Text variant="bodyMedium" color="textSecondary">
              Total
            </Text>
            <Text variant="stat" tabular>
              {formatMoney(order.amountMinor, { currency: order.currency })}
            </Text>
          </View>
          {order.taxMinor > 0 ? (
            <Text variant="caption" color="textMuted">
              Includes {formatMoney(order.taxMinor, { currency: order.currency })} tax.
            </Text>
          ) : null}

          {isLoading ? null : testMode ? (
            <>
              <Banner tone="warning" icon="flask-outline" title="Test payment — no money moves" text="This server uses the development payment provider. Nothing is charged and no real money reaches the creator." />
              <Button label={`Complete test payment · ${formatMoney(order.amountMinor, { currency: order.currency })}`} onPress={complete} loading={busy} full size="lg" />
              <Button label="Cancel" variant="ghost" onPress={onClose} disabled={busy} full />
            </>
          ) : (
            <>
              <Banner
                tone="info"
                icon="card-outline"
                title="Payments are not available in this build"
                text="This version of the app does not include a payment gateway yet, so nothing was charged. Your order was not completed."
              />
              <Button label="Close" variant="secondary" onPress={onClose} full />
            </>
          )}
        </View>
      ) : null}
    </BottomSheet>
  );
}
