import React from 'react';
import { View } from 'react-native';
import { Badge, Banner, Button, Card, EmptyState, ListRow, LoadingState, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { useApplyForMonetisation, useCreatorStatus } from '../../hooks/creatorQueries';
import type { RootStackParamList, ScreenProps } from '../../navigation/types';
import type { CommissionRates, Share } from '../../services/http/creator';
import { toast } from '../../stores/toastStore';
import { useTheme } from '../../theme';
import { formatPercent } from '../../utils/money';
import { SettingsGroup, SettingsPage } from '../settings/SettingsPage';
import { ELIGIBILITY_LABEL, KYC_LABEL } from './creatorLogic';
import { errorMessage } from './shared';

/** Shown by every creator screen in demo mode: nothing about money is ever invented on the device. */
export function ConnectToServer({ what }: { what: string }) {
  return <EmptyState icon="cloud-offline-outline" title="Connect to a server" message={`${what} come from your account on the server. This demo build has no server connection, so there is nothing to show here.`} />;
}

function RateRow({ label, share }: { label: string; share: Share }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}>
      <Text variant="body" style={{ flex: 1 }}>
        {label}
      </Text>
      <View style={{ alignItems: 'flex-end' }}>
        <Text variant="label" tabular>
          You keep {formatPercent(share.creator)}
        </Text>
        <Text variant="caption" color="textMuted" tabular>
          Platform {formatPercent(share.platform)}
        </Text>
      </View>
    </View>
  );
}

/** The commission schedule exactly as the server returned it. Nothing here is calculated on the device. */
export function CommissionCard({ rates, confirmed }: { rates: CommissionRates; confirmed: boolean }) {
  const t = useTheme();
  return (
    <View>
      <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
        {confirmed ? 'Your rate' : 'Standard rate'}
      </Text>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <Text variant="title" style={{ flex: 1 }} numberOfLines={1}>
            {rates.programmeName}
          </Text>
          {rates.isFounding ? <Badge label="Founding creator" tone="accent" icon="ribbon-outline" /> : null}
        </View>
        {rates.joinedAt ? (
          <Text variant="caption" color="textSecondary">
            Joined {new Date(rates.joinedAt).toLocaleDateString()}
          </Text>
        ) : null}
        <View style={{ marginTop: t.spacing.sm }}>
          <RateRow label="Subscriptions" share={rates.subscriptions} />
        </View>
        <Text variant="caption" color="textMuted" style={{ marginTop: 8 }}>
          {confirmed
            ? 'Set by the programme attached to your account.'
            : 'These are the rates a newly approved creator gets today. Your own rate is fixed when your application is approved.'}
        </Text>
      </Card>
    </View>
  );
}

export function CreatorHubScreen({ navigation }: ScreenProps<'CreatorHub'>) {
  const status = useCreatorStatus();
  const apply = useApplyForMonetisation();

  if (!isLiveMode) {
    return (
      <SettingsPage title="Creator hub">
        <ConnectToServer what="Creator status, commission rates and earnings" />
      </SettingsPage>
    );
  }
  if (status.isLoading) {
    return (
      <SettingsPage title="Creator hub">
        <LoadingState />
      </SettingsPage>
    );
  }
  if (status.isError || !status.data) {
    return (
      <SettingsPage title="Creator hub">
        <EmptyState icon="alert-circle-outline" title="Could not load your creator status" message={errorMessage(status.error)} action="Try again" onAction={() => void status.refetch()} />
      </SettingsPage>
    );
  }

  const s = status.data;
  const el = ELIGIBILITY_LABEL[s.eligibility] ?? { label: s.eligibility, tone: 'neutral' as const };
  const kyc = KYC_LABEL[s.kyc.status] ?? { label: s.kyc.status, tone: 'neutral' as const };
  const approved = s.eligibility === 'approved';

  // Screens owned by other areas are linked only when their route exists in this build.
  const routes = navigation.getState().routeNames as string[];
  const link = (name: string) => (routes.includes(name) ? () => (navigation.navigate as (n: string) => void)(name) : undefined);
  const first = (...names: string[]) => names.map(link).find(Boolean);
  const toSubscriptions = first('SubscriptionSettings', 'CreatorSubscriptions');

  return (
    <SettingsPage title="Creator hub" subtitle="Earn from your content">
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text variant="title" style={{ flex: 1 }}>
            Monetisation
          </Text>
          <Badge label={el.label} tone={el.tone} />
        </View>
        {s.eligibility === 'notApplied' ? (
          <>
            <Text variant="bodySm" color="textSecondary" style={{ marginTop: 8 }}>
              Apply to offer paid subscriptions to your followers. Applications are reviewed by the team.
            </Text>
            <Button
              label="Apply for monetisation"
              full
              style={{ marginTop: 14 }}
              loading={apply.isPending}
              onPress={() =>
                apply.mutate(undefined, {
                  onSuccess: () => toast('Application sent. You will be notified when it is reviewed.', 'success'),
                  onError: (e) => toast(errorMessage(e), 'danger'),
                })
              }
            />
          </>
        ) : null}
        {s.eligibility === 'pending' ? (
          <Text variant="bodySm" color="textSecondary" style={{ marginTop: 8 }}>
            Your application is being reviewed. Paid features unlock once it is approved.
          </Text>
        ) : null}
        {approved ? (
          <Text variant="bodySm" color="textSecondary" style={{ marginTop: 8 }}>
            {s.approvedAt ? `Approved on ${new Date(s.approvedAt).toLocaleDateString()}.` : 'Your account is approved.'}
          </Text>
        ) : null}
        {s.eligibility === 'suspended' ? (
          <Banner tone="danger" style={{ marginTop: 12 }} title="Monetisation is suspended" text={s.eligibilityNote ?? 'Contact support for details. Withdrawals and payout detail changes are blocked while suspended.'} />
        ) : null}
      </Card>

      <CommissionCard rates={s.commission} confirmed={s.commissionConfirmed} />

      <SettingsGroup title="Earnings">
        <ListRow title="Wallet" subtitle="Balances, withdrawals and transaction history" icon="wallet-outline" onPress={() => navigation.navigate('CreatorWallet')} />
        <ListRow title="PAN and bank details" subtitle="Needed before you can withdraw" icon="shield-checkmark-outline" value={kyc.label} onPress={() => navigation.navigate('CreatorKyc')} />
      </SettingsGroup>

      {toSubscriptions ? (
        <SettingsGroup title="Ways to earn" footer={approved ? undefined : 'These open fully once your application is approved.'}>
          {toSubscriptions ? <ListRow title="Subscriptions" subtitle="Monthly price, subscribers, exclusive posts" icon="star-outline" onPress={toSubscriptions} /> : null}
        </SettingsGroup>
      ) : null}
    </SettingsPage>
  );
}

export type CreatorRoute = Extract<keyof RootStackParamList, 'CreatorHub' | 'CreatorWallet' | 'CreatorLedger' | 'CreatorKyc' | 'CreatorPayouts'>;
