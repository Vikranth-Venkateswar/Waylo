import React, { useState } from 'react';
import { FlatList, RefreshControl, View, useWindowDimensions } from 'react-native';
import { Banner, Chip, ChipRow, EmptyState, Header, ListingCard, Screen, Skeleton } from '../../components';
import { BRAND } from '../../constants/brand';
import {
  EXPERIENCE_CATEGORIES,
  GEAR_CATEGORIES,
  STAY_TIER_LABELS,
  STAY_TYPES,
  experienceCategoryLabel,
  formatMinutes,
  gearCategoryLabel,
  stayTypeLabel,
} from '../../constants/explore';
import { useExperiences, useGear, useStays } from '../../hooks/explore';
import type { ScreenProps } from '../../navigation/types';
import type { ExperienceCategory, GearCategory, StayType } from '../../services/http/explore';
import { useTheme } from '../../theme';
import { formatMoney } from '../../utils/money';

const TITLES = { stays: 'Stays', gear: `${BRAND.name} Gear`, experiences: 'Experiences' } as const;
const SUBTITLES = {
  stays: 'Hotels, resorts, homestays and camps',
  gear: 'Riding and travel kit',
  experiences: 'Bookable treks, tours and adventures',
} as const;

interface CardItem {
  id: string;
  image?: string;
  title: string;
  subtitle: string;
  price: string;
  priceSuffix?: string;
  rating: number | null;
  reviewCount: number;
  tag?: string;
  sample: boolean;
  open: () => void;
}

export function ListingsScreen({ navigation, route }: ScreenProps<'Listings'>) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const { section } = route.params;
  const [category, setCategory] = useState<string | undefined>(route.params.category);

  const stays = useStays(section === 'stays' ? (category as StayType | undefined) : undefined, 50);
  const gear = useGear(section === 'gear' ? (category as GearCategory | undefined) : undefined, 50);
  const experiences = useExperiences(section === 'experiences' ? (category as ExperienceCategory | undefined) : undefined, 50);
  const query = section === 'stays' ? stays : section === 'gear' ? gear : experiences;

  const chips: { value: string; label: string }[] = section === 'stays' ? STAY_TYPES : section === 'gear' ? GEAR_CATEGORIES : EXPERIENCE_CATEGORIES;

  const items: CardItem[] =
    section === 'stays'
      ? (stays.data?.items ?? []).map((s) => ({
          id: s.id,
          image: s.images[0],
          title: s.name,
          subtitle: `${stayTypeLabel(s.type)} · ${s.city}`,
          price: formatMoney(s.priceFromMinor, { currency: s.currency }),
          priceSuffix: '/ night',
          rating: s.rating,
          reviewCount: s.reviewCount,
          tag: s.tier ? STAY_TIER_LABELS[s.tier] : undefined,
          sample: s.isSample,
          open: () => navigation.push('StayDetail', { id: s.id }),
        }))
      : section === 'gear'
        ? (gear.data?.items ?? []).map((g) => ({
            id: g.id,
            image: g.images[0],
            title: g.name,
            subtitle: `${g.brand} · ${gearCategoryLabel(g.category)}`,
            price: formatMoney(g.priceMinor, { currency: g.currency }),
            rating: g.rating,
            reviewCount: g.reviewCount,
            tag: g.isWayloBrand ? BRAND.name.toUpperCase() : undefined,
            sample: g.isSample,
            open: () => navigation.push('GearDetail', { id: g.id }),
          }))
        : (experiences.data?.items ?? []).map((e) => ({
            id: e.id,
            image: e.images[0],
            title: e.name,
            subtitle: `${experienceCategoryLabel(e.category)} · ${formatMinutes(e.durationMinutes)} · ${e.city}`,
            price: formatMoney(e.priceMinor, { currency: e.currency }),
            priceSuffix: '/ person',
            rating: e.rating,
            reviewCount: e.reviewCount,
            sample: e.isSample,
            open: () => navigation.push('ExperienceDetail', { id: e.id }),
          }));

  const gap = 14;
  const cardW = (width - t.spacing.lg * 2 - gap) / 2;
  const anySample = items.some((i) => i.sample);

  const top = (
    <View>
      <ChipRow style={{ marginTop: 4, marginBottom: 12 }}>
        <Chip label="All" selected={!category} onPress={() => setCategory(undefined)} />
        {chips.map((c) => (
          <Chip key={c.value} label={c.label} selected={category === c.value} onPress={() => setCategory(category === c.value ? undefined : c.value)} />
        ))}
      </ChipRow>
      {anySample ? (
        <Banner
          tone="info"
          text={
            section === 'gear'
              ? 'These are sample products to preview the shop. Buying opens once sellers join.'
              : 'These are sample listings to preview this section. Booking opens once partners join.'
          }
          style={{ marginHorizontal: t.spacing.lg, marginBottom: 14 }}
        />
      ) : null}
    </View>
  );

  return (
    <Screen safeTop={false}>
      <Header title={TITLES[section]} subtitle={SUBTITLES[section]} />
      {query.isLoading ? (
        <View>
          {top}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap, paddingHorizontal: t.spacing.lg }}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={{ width: cardW, gap: 8 }}>
                <Skeleton height={cardW * 0.8} radius={t.radius.md} />
                <Skeleton width="70%" height={14} />
              </View>
            ))}
          </View>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(i) => i.id}
          numColumns={2}
          ListHeaderComponent={top}
          columnWrapperStyle={{ gap, paddingHorizontal: t.spacing.lg }}
          contentContainerStyle={{ gap: 20, paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={t.colors.accent} />}
          renderItem={({ item }) => (
            <ListingCard
              width={cardW}
              imageHeight={Math.round(cardW * 0.8)}
              image={item.image}
              title={item.title}
              subtitle={item.subtitle}
              price={item.price}
              priceSuffix={item.priceSuffix}
              rating={item.rating}
              reviewCount={item.reviewCount}
              tag={item.tag}
              sample={item.sample}
              onPress={item.open}
            />
          )}
          ListEmptyComponent={
            query.isError ? (
              <EmptyState icon="cloud-offline-outline" title="Couldn't load listings" message="Check your connection and try again." action="Retry" onAction={() => void query.refetch()} />
            ) : (
              <EmptyState icon="file-tray-outline" title="Nothing here yet" message={category ? 'Nothing in this category yet. Try another one.' : 'New listings will appear here as partners join.'} />
            )
          }
        />
      )}
    </Screen>
  );
}
