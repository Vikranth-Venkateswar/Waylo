import React, { useState } from 'react';
import { View } from 'react-native';
import { Badge, Banner, BottomSheet, Button, Card, Divider, EmptyState, Input, ListRow, LoadingState, StatTile, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useCancelPayout, useRequestPayout, useWallet } from '../../hooks/creatorQueries';
import type { ScreenProps } from '../../navigation/types';
import type { Payout, Wallet } from '../../services/http/creator';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatMoney, parseRupees } from '../../utils/money';
import { SettingsGroup, SettingsPage } from '../settings/SettingsPage';
import { ConnectToServer } from './CreatorHubScreen';
import { blockerText, checkWithdrawal, payoutLabel } from './creatorLogic';
import { errorMessage, formatDate } from './shared';

function SourceRow({ label, minor }: { label: string; minor: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
      <Text variant="body" style={{ flex: 1 }}>
        {label}
      </Text>
      <Text variant="label" tabular>
        {formatMoney(minor)}
      </Text>
    </View>
  );
}

/** One withdrawal with its server status. Reads as completed only when the status is `paid`. */
export function PayoutCard({ payout, onCancel, cancelling }: { payout: Payout; onCancel?: () => void; cancelling?: boolean }) {
  const s = payoutLabel(payout.status);
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text variant="statSm" tabular style={{ flex: 1 }}>
          {formatMoney(payout.amountMinor)}
        </Text>
        <Badge label={s.label} tone={s.tone} />
      </View>
      <Text variant="caption" color="textSecondary" style={{ marginTop: 4 }}>
        Requested {formatDate(payout.requestedAt)}
        {payout.status === 'paid' && payout.processedAt ? ` · Paid ${formatDate(payout.processedAt)}` : ''}
      </Text>
      {payout.tdsMinor > 0 ? (
        <Text variant="caption" color="textSecondary" tabular style={{ marginTop: 2 }}>
          Tax deducted {formatMoney(payout.tdsMinor)} · To bank {formatMoney(payout.netMinor)}
        </Text>
      ) : null}
      {s.note ? (
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: 8 }}>
          {s.note}
        </Text>
      ) : null}
      {payout.failureReason ? (
        <Text variant="bodySm" color="danger" style={{ marginTop: 4 }}>
          {payout.failureReason}
        </Text>
      ) : null}
      {payout.reviewNote ? (
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: 4 }}>
          Note: {payout.reviewNote}
        </Text>
      ) : null}
      {payout.utr ? (
        <Text variant="caption" color="textMuted" style={{ marginTop: 4 }}>
          Bank reference (UTR): {payout.utr}
        </Text>
      ) : null}
      {payout.status === 'requested' && onCancel ? <Button label="Cancel request" variant="outline" size="sm" style={{ marginTop: 12, alignSelf: 'flex-start' }} loading={cancelling} onPress={onCancel} /> : null}
    </Card>
  );
}

function WithdrawSheet({ wallet, visible, onClose }: { wallet: Wallet; visible: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const request = useRequestPayout();
  const min = wallet.minWithdrawalMinor;
  const available = wallet.balances.availableMinor;
  const amount = parseRupees(text);
  const check = checkWithdrawal(amount, min, available);
  const error = !touched || check.ok ? undefined : check.reason === 'belowMinimum' ? `The minimum withdrawal is ${formatMoney(min)}.` : check.reason === 'aboveAvailable' ? `You can withdraw up to ${formatMoney(available)}.` : 'Enter an amount in rupees, for example 750 or 750.50.';

  const close = () => {
    setText('');
    setTouched(false);
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={close} title="Withdraw" subtitle={`Available ${formatMoney(available)} · Minimum ${formatMoney(min)}`}>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <Input label="Amount (₹)" value={text} onChangeText={setText} onBlur={() => setTouched(true)} keyboardType="decimal-pad" placeholder="0" icon="cash-outline" error={error} />
        <Button label={`Use full balance (${formatMoney(available)})`} variant="ghost" size="sm" onPress={() => setText((available / 100).toFixed(available % 100 === 0 ? 0 : 2))} />
        <Text variant="caption" color="textMuted">
          The request is reviewed first. The money is sent to your verified bank account and shows as paid only after the bank transfer is confirmed.
        </Text>
        <Button
          label="Request withdrawal"
          full
          loading={request.isPending}
          disabled={!check.ok}
          onPress={() => {
            setTouched(true);
            if (!check.ok || amount == null) return;
            request.mutate(amount, {
              onSuccess: () => {
                toast('Withdrawal requested. It is now waiting for review.', 'success');
                close();
              },
              // The server decides; show exactly what it said.
              onError: (e) => toast(errorMessage(e), 'danger'),
            });
          }}
        />
      </View>
    </BottomSheet>
  );
}

export function WalletScreen({ navigation }: ScreenProps<'CreatorWallet'>) {
  const t = useTheme();
  const wallet = useWallet();
  const cancel = useCancelPayout();
  const [sheet, setSheet] = useState(false);

  if (!isLiveMode) {
    return (
      <SettingsPage title="Wallet">
        <ConnectToServer what="Balances, earnings and withdrawals" />
      </SettingsPage>
    );
  }
  if (wallet.isLoading) {
    return (
      <SettingsPage title="Wallet">
        <LoadingState />
      </SettingsPage>
    );
  }
  if (wallet.isError || !wallet.data) {
    return (
      <SettingsPage title="Wallet">
        <EmptyState icon="alert-circle-outline" title="Could not load your wallet" message={errorMessage(wallet.error)} action="Try again" onAction={() => void wallet.refetch()} />
      </SettingsPage>
    );
  }

  const w = wallet.data;
  const b = w.balances;
  const minText = formatMoney(w.minWithdrawalMinor);

  return (
    <SettingsPage title="Wallet" actions={[{ icon: 'refresh-outline', label: 'Refresh', onPress: () => void wallet.refetch() }]}>
      <Card style={{ backgroundColor: t.colors.heroWash, borderColor: t.colors.accentSoft }}>
        <Text variant="micro" color="textMuted">
          Available to withdraw
        </Text>
        <Text variant="statLg" tabular numberOfLines={1} adjustsFontSizeToFit style={{ marginTop: 2 }}>
          {formatMoney(b.availableMinor, { alwaysDecimals: true })}
        </Text>
        {b.availableMinor < 0 ? (
          <Text variant="caption" color="danger" style={{ marginTop: 4 }}>
            A refund or chargeback took back money that had already been released. New earnings cover this first.
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: t.spacing.sm, marginTop: t.spacing.lg }}>
          <StatTile label="Pending" value={formatMoney(b.pendingMinor)} size="sm" style={{ flex: 1 }} />
          <StatTile label="Paid out" value={formatMoney(b.paidOutMinor)} size="sm" style={{ flex: 1 }} />
          <StatTile label="Total earned" value={formatMoney(b.totalEarnedMinor)} size="sm" style={{ flex: 1 }} />
        </View>
        <Button label="Withdraw" full style={{ marginTop: t.spacing.lg }} disabled={!w.canRequestPayout} onPress={() => setSheet(true)} icon="arrow-down-circle-outline" />
        {w.payoutBlockers.length > 0 ? (
          <View style={{ marginTop: t.spacing.md, gap: 6 }}>
            {w.payoutBlockers.map((blocker) => (
              <View key={blocker} style={{ flexDirection: 'row', gap: 8 }}>
                <Text variant="bodySm" color="textMuted">
                  •
                </Text>
                <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
                  {blockerText(blocker, minText)}
                </Text>
              </View>
            ))}
            {w.payoutBlockers.includes('kycRequired') ? <Button label="Add PAN and bank details" variant="outline" size="sm" style={{ alignSelf: 'flex-start', marginTop: 4 }} onPress={() => navigation.navigate('CreatorKyc')} /> : null}
          </View>
        ) : null}
      </Card>

      <Banner
        tone="info"
        text={`New earnings stay pending for ${w.holdDays} day${w.holdDays === 1 ? '' : 's'} in case of refunds, then become available. The minimum withdrawal is ${minText}.`}
      />

      {w.openPayout ? (
        <View>
          <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
            Withdrawal in progress
          </Text>
          <PayoutCard
            payout={w.openPayout}
            cancelling={cancel.isPending}
            onCancel={() =>
              cancel.mutate(w.openPayout!.id, {
                onSuccess: () => toast('Withdrawal cancelled. The amount is back in your available balance.', 'success'),
                onError: (e) => toast(errorMessage(e), 'danger'),
              })
            }
          />
        </View>
      ) : null}

      <View>
        <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
          Earnings by source
        </Text>
        <Card>
          <SourceRow label="Subscriptions" minor={b.bySource.subscriptions} />
          <Divider />
          <SourceRow label="Ads" minor={b.bySource.ads} />
          {b.bySource.adjustments !== 0 ? (
            <>
              <Divider />
              <SourceRow label="Adjustments" minor={b.bySource.adjustments} />
            </>
          ) : null}
          <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
            After the platform commission, refunds and chargebacks.
          </Text>
        </Card>
      </View>

      <SettingsGroup>
        <ListRow title="Transaction history" subtitle="Every earning, refund and withdrawal" icon="receipt-outline" onPress={() => navigation.navigate('CreatorLedger')} />
        <ListRow title="Withdrawals" subtitle="Status of each payout" icon="card-outline" onPress={() => navigation.navigate('CreatorPayouts')} />
        <ListRow title="PAN and bank details" icon="shield-checkmark-outline" onPress={() => navigation.navigate('CreatorKyc')} />
      </SettingsGroup>

      <WithdrawSheet wallet={w} visible={sheet} onClose={() => setSheet(false)} />
    </SettingsPage>
  );
}
