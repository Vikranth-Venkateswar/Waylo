import React, { useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, EmptyState, Input, ListRow, LoadingState, StatGrid, SwitchRow, Text } from '../../components';
import { isLiveMode } from '../../config/runtime';
import { refreshSubscriptionData, useOwnPlan, useSubscriberStats } from '../../hooks/subscriptions';
import type { ScreenProps } from '../../navigation/types';
import { parsePrice, priceProblem, rupees, subscriptionsApi } from '../../services/http/subscriptions';
import { errorMessage } from '../../stores/socialStore';
import { toast } from '../../stores/toastStore';
import { SettingsGroup, SettingsPage } from '../settings/SettingsPage';

/** A creator's own subscription plan: on/off, monthly price, benefits, and how it is doing. */
export function SubscriptionSettingsScreen({ navigation }: ScreenProps<'SubscriptionSettings'>) {
  const { plan, isLoading, error, refetch } = useOwnPlan();
  const { stats } = useSubscriberStats(!!plan?.eligible);
  const [enabled, setEnabled] = useState(false);
  const [price, setPrice] = useState('');
  const [benefits, setBenefits] = useState('');
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  // Fill the form from the server once, and again after each save.
  const loadedFor = plan ? `${plan.enabled}|${plan.priceMinor}|${plan.benefits}|${plan.configured}` : '';
  const [filledFrom, setFilledFrom] = useState('');
  if (plan && filledFrom !== loadedFor) {
    setFilledFrom(loadedFor);
    setEnabled(plan.enabled);
    setPrice(plan.configured ? String(plan.priceMinor / 100) : '');
    setBenefits(plan.benefits);
    setTouched(false);
  }

  if (!isLiveMode) {
    return (
      <SettingsPage title="Subscriptions">
        <EmptyState icon="cloud-offline-outline" title="Connect to a server" message="Subscriptions, subscribers and revenue come from a server. This demo has none, so there is nothing to show here." />
      </SettingsPage>
    );
  }
  if (isLoading) {
    return (
      <SettingsPage title="Subscriptions">
        <LoadingState />
      </SettingsPage>
    );
  }
  if (!plan) {
    return (
      <SettingsPage title="Subscriptions">
        <EmptyState icon="alert-circle-outline" title="Could not load your plan" message={errorMessage(error, 'Check your connection and try again.')} action="Try again" onAction={() => void refetch()} />
      </SettingsPage>
    );
  }

  const problem = enabled || price.trim() ? priceProblem(price, plan.limits, plan.currency) : null;
  const priceMinor = parsePrice(price);
  const dirty = enabled !== plan.enabled || benefits.trim() !== plan.benefits.trim() || (priceMinor !== null && priceMinor !== plan.priceMinor) || (!plan.configured && price.trim() !== '');
  const priceChanges = plan.configured && priceMinor !== null && priceMinor !== plan.priceMinor;

  const save = async () => {
    setTouched(true);
    if (problem || saving) return;
    setSaving(true);
    try {
      await subscriptionsApi.updatePlan({ enabled, benefits: benefits.trim(), ...(priceMinor !== null ? { priceMinor } : {}) });
      refreshSubscriptionData();
      await refetch();
      toast(enabled ? 'Subscriptions are on' : 'Subscription settings saved', 'success');
    } catch (e) {
      toast(errorMessage(e, 'Your changes could not be saved. Try again.'), 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsPage title="Subscriptions" subtitle="Exclusive posts for paying subscribers" keyboard>
      {!plan.eligible ? (
        <Banner
          tone="warning"
          icon="shield-checkmark-outline"
          title="Not available yet"
          text="Subscriptions can be offered once your account is approved for creator monetisation. Apply from your creator dashboard; you can prepare your plan here in the meantime, but it cannot be turned on."
        />
      ) : null}

      <SettingsGroup title="Your plan" footer={plan.priceChangeRule}>
        <SwitchRow
          title="Offer subscriptions"
          subtitle={enabled ? 'A Subscribe button is shown on your profile' : 'Nobody new can subscribe. Existing subscribers stop renewing; periods they paid for are honoured.'}
          icon="star-outline"
          value={enabled}
          onValueChange={setEnabled}
          disabled={!plan.eligible}
        />
      </SettingsGroup>

      <View style={{ gap: 14 }}>
        <Input
          label="Monthly price (₹)"
          icon="pricetag-outline"
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          placeholder={String(plan.limits.minPriceMinor / 100)}
          maxLength={9}
          error={touched || price.trim() ? (problem ?? undefined) : undefined}
          hint={`Between ${rupees(plan.limits.minPriceMinor, plan.currency)} and ${rupees(plan.limits.maxPriceMinor, plan.currency)} per month.`}
          accessibilityLabel="Monthly subscription price in rupees"
        />
        {priceChanges ? <Banner tone="info" text={plan.priceChangeRule} /> : null}
        <Input
          label="What subscribers get"
          value={benefits}
          onChangeText={setBenefits}
          placeholder="For example: behind-the-scenes ride videos every week, route files, early access to trips…"
          multiline
          maxLength={1000}
          hint="Shown to people before they subscribe."
          accessibilityLabel="Subscriber benefits"
        />
        <Button label="Save" onPress={() => void save()} loading={saving} disabled={!dirty || (touched && !!problem)} full />
      </View>

      {stats ? (
        <View>
          <Text variant="micro" color="textMuted" style={{ marginBottom: 8, marginLeft: 4 }}>
            SUBSCRIBERS
          </Text>
          <Card>
            <StatGrid
              columns={3}
              items={[
                { label: 'Active', value: String(stats.activeSubscribers) },
                { label: 'New · 30 days', value: String(stats.newSubscribers30d) },
                { label: 'All time', value: String(stats.totalSubscribers) },
                { label: 'Monthly recurring', value: rupees(stats.monthlyRecurringRevenueMinor, stats.currency) },
                { label: 'Cancelled', value: String(stats.cancelledSubscriptions + stats.cancellingSubscribers) },
                { label: 'Expired', value: String(stats.expiredSubscriptions) },
              ]}
            />
            <Text variant="caption" color="textMuted" style={{ marginTop: 12 }}>
              Monthly recurring is what active, renewing subscribers pay each month before tax and the platform commission. Your earnings are in the history below.
            </Text>
          </Card>
        </View>
      ) : null}

      <SettingsGroup title="Manage">
        <ListRow title="Subscribers" subtitle="Who subscribes, and manage access" icon="people-outline" value={stats ? String(stats.activeSubscribers) : undefined} onPress={() => navigation.navigate('Subscribers')} />
        <ListRow title="Subscription earnings" subtitle="What each payment earned you" icon="receipt-outline" onPress={() => navigation.navigate('SubscriptionEarnings')} />
      </SettingsGroup>
    </SettingsPage>
  );
}
