import React, { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Badge,
  Banner,
  BookBar,
  BulletList,
  Chip,
  ChipRow,
  ComingSoonBar,
  DetailSection,
  EmptyState,
  Gallery,
  IconButton,
  InfoRow,
  LoadingState,
  RatingText,
  StatusBarStrip,
  Text,
  placeLine,
} from '../../components';
import { isLiveMode } from '../../config/runtime';
import { BRAND } from '../../constants/brand';
import { STAY_TIER_LABELS, experienceCategoryLabel, formatMinutes, gearCategoryLabel, stayTypeLabel } from '../../constants/explore';
import { useExperience, useGearItem, useStay } from '../../hooks/explore';
import { useAppNavigation, type ScreenProps } from '../../navigation/types';
import { useTheme } from '../../theme';
import { todayIst } from '../../utils/booking';
import { formatMoney } from '../../utils/money';

/** Shared frame: photos on top with a floating back button, content, and the price bar. */
function DetailFrame({
  images,
  loading,
  error,
  onRetry,
  icon,
  bar,
  children,
}: {
  images: string[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  icon: 'bed-outline' | 'bag-handle-outline' | 'trail-sign-outline';
  bar?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const t = useTheme();
  const nav = useAppNavigation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const back = (
    <IconButton
      icon="chevron-back"
      onPress={() => nav.goBack()}
      accessibilityLabel="Go back"
      background="rgba(0,0,0,0.45)"
      color="#FFFFFF"
      style={{ position: 'absolute', top: insets.top + 6, left: 10 }}
    />
  );
  if (loading || error) {
    return (
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: insets.top + 56 }}>
        {loading ? <LoadingState /> : <EmptyState icon="cloud-offline-outline" title="Couldn't load this listing" message="It may have been removed, or you're offline." action="Retry" onAction={onRetry} />}
        <IconButton icon="chevron-back" onPress={() => nav.goBack()} accessibilityLabel="Go back" style={{ position: 'absolute', top: insets.top + 6, left: 10 }} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top, paddingBottom: 28 }}>
        <Gallery images={images} width={width} height={Math.round(width * 0.75)} icon={icon} />
        {children}
      </ScrollView>
      {bar}
      <StatusBarStrip />
      {back}
    </View>
  );
}

function SampleNote({ text }: { text: string }) {
  const t = useTheme();
  return <Banner tone="info" text={text} style={{ marginHorizontal: t.spacing.lg, marginTop: t.spacing.lg }} />;
}

/* ───────── Stay ───────── */

export function StayDetailScreen({ route }: ScreenProps<'StayDetail'>) {
  const t = useTheme();
  const nav = useAppNavigation();
  const q = useStay(route.params.id);
  const s = q.data;
  return (
    <DetailFrame
      images={s?.images ?? []}
      loading={q.isLoading}
      error={q.isError || (!q.isLoading && !s)}
      onRetry={() => void q.refetch()}
      icon="bed-outline"
      bar={
        !s ? null : isLiveMode && s.bookable ? (
          <BookBar price={formatMoney(s.priceFromMinor, { currency: s.currency })} priceSuffix="/ night" note="Free cancellation until 24 h before check-in" actionLabel="Book" onPress={() => nav.navigate('BookStay', { id: s.id })} />
        ) : (
          <ComingSoonBar price={formatMoney(s.priceFromMinor, { currency: s.currency })} priceSuffix="/ night" actionLabel="Booking soon" note={`Online booking opens when this property joins ${BRAND.name}.`} />
        )
      }
    >
      {s ? (
        <>
          <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg }}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Badge label={stayTypeLabel(s.type)} tone="accent" />
              {s.tier ? <Badge label={STAY_TIER_LABELS[s.tier]} tone="info" icon="ribbon-outline" /> : null}
              {s.isSample ? <Badge label="Sample listing" tone="neutral" icon="information-circle-outline" /> : null}
            </View>
            <Text variant="h2" style={{ marginTop: 10 }}>
              {s.name}
            </Text>
            <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
              {placeLine([s.locationName, s.city, s.region])}
            </Text>
            <View style={{ marginTop: 8 }}>
              <RatingText rating={s.rating} count={s.reviewCount} />
            </View>
          </View>
          {s.isSample ? <SampleNote text={`This is a sample property shown to preview ${BRAND.name} stays. It is not bookable.`} /> : null}
          <DetailSection title="About this stay">
            <Text variant="body" color="textSecondary">
              {s.description}
            </Text>
          </DetailSection>
          {s.amenities.length > 0 ? (
            <DetailSection title="Amenities">
              <BulletList items={s.amenities} icon="checkmark-circle-outline" tone="success" />
            </DetailSection>
          ) : null}
          {s.bookable ? (
            <DetailSection title="Your stay">
              <InfoRow icon="log-in-outline" label="Check-in" value={`From ${s.checkInTime}`} />
              <InfoRow icon="log-out-outline" label="Check-out" value={`By ${s.checkOutTime}`} />
              <InfoRow icon="bed-outline" label="Rooms" value={`${s.units} room${s.units === 1 ? '' : 's'} · up to ${s.maxGuestsPerUnit} guest${s.maxGuestsPerUnit === 1 ? '' : 's'} each`} />
            </DetailSection>
          ) : null}
          <DetailSection title="Hosted by">
            <InfoRow icon="business-outline" label="Property" value={s.hostName} />
          </DetailSection>
        </>
      ) : null}
    </DetailFrame>
  );
}

/* ───────── Gear ───────── */

export function GearDetailScreen({ route }: ScreenProps<'GearDetail'>) {
  const t = useTheme();
  const nav = useAppNavigation();
  const q = useGearItem(route.params.id);
  const g = q.data;
  const off = g && g.mrpMinor && g.mrpMinor > g.priceMinor ? Math.round((1 - g.priceMinor / g.mrpMinor) * 100) : 0;
  return (
    <DetailFrame
      images={g?.images ?? []}
      loading={q.isLoading}
      error={q.isError || (!q.isLoading && !g)}
      onRetry={() => void q.refetch()}
      icon="bag-handle-outline"
      bar={
        !g ? null : isLiveMode && g.purchasable ? (
          <BookBar
            price={formatMoney(g.priceMinor, { currency: g.currency })}
            note={`Cash on delivery · ${g.shippingMinor > 0 ? `${formatMoney(g.shippingMinor, { currency: g.currency })} delivery` : 'free delivery'}`}
            actionLabel="Buy"
            onPress={() => nav.navigate('OrderGear', { id: g.id })}
          />
        ) : isLiveMode && !g.isSample ? (
          <BookBar price={formatMoney(g.priceMinor, { currency: g.currency })} note={g.stock <= 0 ? 'The seller is out of stock right now.' : "This product can't be ordered right now."} actionLabel={g.stock <= 0 ? 'Out of stock' : 'Unavailable'} disabled />
        ) : (
          <ComingSoonBar price={formatMoney(g.priceMinor, { currency: g.currency })} actionLabel="Coming soon" note={`Buying in the app opens when sellers join ${BRAND.name} Gear.`} />
        )
      }
    >
      {g ? (
        <>
          <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg }}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Badge label={gearCategoryLabel(g.category)} tone="accent" />
              {g.isWayloBrand ? <Badge label={BRAND.name.toUpperCase()} tone="info" icon="sparkles-outline" /> : null}
              {g.isSample ? <Badge label="Sample product" tone="neutral" icon="information-circle-outline" /> : null}
            </View>
            <Text variant="caption" color="textMuted" style={{ marginTop: 10 }}>
              {g.brand}
            </Text>
            <Text variant="h2">{g.name}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 6 }}>
              <Text variant="stat" tabular>
                {formatMoney(g.priceMinor, { currency: g.currency })}
              </Text>
              {off > 0 && g.mrpMinor ? (
                <>
                  <Text variant="bodySm" color="textMuted" style={{ textDecorationLine: 'line-through' }}>
                    {formatMoney(g.mrpMinor, { currency: g.currency })}
                  </Text>
                  <Text variant="label" color="success">
                    {off}% off
                  </Text>
                </>
              ) : null}
            </View>
            <View style={{ marginTop: 6 }}>
              <RatingText rating={g.rating} count={g.reviewCount} />
            </View>
          </View>
          {g.isSample ? <SampleNote text={`This is a sample product shown to preview ${BRAND.name} Gear. It can't be bought yet.`} /> : null}
          <DetailSection title="Description">
            <Text variant="body" color="textSecondary">
              {g.description}
            </Text>
          </DetailSection>
          {g.highlights.length > 0 ? (
            <DetailSection title="Highlights">
              <BulletList items={g.highlights} icon="checkmark-circle-outline" tone="success" />
            </DetailSection>
          ) : null}
          <DetailSection title="Sold by">
            <InfoRow icon="storefront-outline" label="Seller" value={g.sellerName} />
          </DetailSection>
        </>
      ) : null}
    </DetailFrame>
  );
}

/* ───────── Experience ───────── */

const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
};

export function ExperienceDetailScreen({ route }: ScreenProps<'ExperienceDetail'>) {
  const t = useTheme();
  const nav = useAppNavigation();
  const q = useExperience(route.params.id);
  const e = q.data;
  const today = todayIst();
  const upcoming = (e?.schedule ?? []).filter((d) => d.date >= today);
  const [day, setDay] = useState<string | undefined>(undefined);
  const selected = upcoming.find((d) => d.date === day) ?? upcoming[0];
  return (
    <DetailFrame
      images={e?.images ?? []}
      loading={q.isLoading}
      error={q.isError || (!q.isLoading && !e)}
      onRetry={() => void q.refetch()}
      icon="trail-sign-outline"
      bar={
        !e ? null : isLiveMode && e.bookable ? (
          <BookBar
            price={formatMoney(e.priceMinor, { currency: e.currency })}
            priceSuffix="/ person"
            note="Free cancellation until 24 h before the start"
            actionLabel="Book"
            onPress={() => nav.navigate('BookExperience', { id: e.id, date: selected?.date })}
          />
        ) : (
          <ComingSoonBar price={formatMoney(e.priceMinor, { currency: e.currency })} priceSuffix="/ person" actionLabel="Booking soon" note={`Booking opens when this operator joins ${BRAND.name}.`} />
        )
      }
    >
      {e ? (
        <>
          <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg }}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Badge label={experienceCategoryLabel(e.category)} tone="accent" />
              {e.isSample ? <Badge label="Sample listing" tone="neutral" icon="information-circle-outline" /> : null}
            </View>
            <Text variant="h2" style={{ marginTop: 10 }}>
              {e.name}
            </Text>
            <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
              {placeLine([e.locationName, e.city, e.region])}
            </Text>
            <View style={{ marginTop: 8 }}>
              <RatingText rating={e.rating} count={e.reviewCount} />
            </View>
          </View>
          {e.isSample ? <SampleNote text={`This is a sample experience shown to preview ${BRAND.name} Experiences. It is not bookable.`} /> : null}
          <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.md }}>
            <InfoRow icon="time-outline" label="Duration" value={formatMinutes(e.durationMinutes)} />
            <InfoRow icon="location-outline" label="Meeting point" value={e.locationName || e.city} />
            <InfoRow icon={e.operator.verified ? 'shield-checkmark-outline' : 'person-outline'} label={e.operator.verified ? 'Verified operator' : 'Operator'} value={e.operator.name} />
            {e.bookable ? <InfoRow icon="people-outline" label="Group size" value={`Up to ${e.capacity} per time slot`} /> : null}
          </View>
          <DetailSection title="About">
            <Text variant="body" color="textSecondary">
              {e.description}
            </Text>
          </DetailSection>
          <DetailSection title="Dates & time slots">
            {upcoming.length === 0 ? (
              <Text variant="bodySm" color="textMuted">
                No upcoming dates published yet.
              </Text>
            ) : (
              <>
                <ChipRow style={{ marginHorizontal: -t.spacing.lg }}>
                  {upcoming.map((d) => (
                    <Chip key={d.date} label={dayLabel(d.date)} selected={selected?.date === d.date} onPress={() => setDay(d.date)} />
                  ))}
                </ChipRow>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm, marginTop: 10 }}>
                  {(selected?.times ?? []).map((time) => (
                    <Badge key={time} label={time} tone="neutral" icon="time-outline" />
                  ))}
                </View>
              </>
            )}
          </DetailSection>
          {e.included.length > 0 ? (
            <DetailSection title="What's included">
              <BulletList items={e.included} icon="checkmark-circle-outline" tone="success" />
            </DetailSection>
          ) : null}
          {e.requirements.length > 0 ? (
            <DetailSection title="Eligibility & safety">
              <BulletList items={e.requirements} icon="alert-circle-outline" tone="warning" />
            </DetailSection>
          ) : null}
          <DetailSection title="Cancellation policy">
            <Text variant="body" color="textSecondary">
              {e.cancellationPolicy}
            </Text>
          </DetailSection>
          <DetailSection title="Reviews">
            <Text variant="bodySm" color="textMuted">
              {e.reviewCount > 0 ? `Rated ${e.rating?.toFixed(1)} from ${e.reviewCount} reviews. Written reviews open with bookings.` : 'No reviews yet. Reviews open with bookings.'}
            </Text>
          </DetailSection>
        </>
      ) : null}
    </DetailFrame>
  );
}
