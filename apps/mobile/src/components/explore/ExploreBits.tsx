import React, { useState } from 'react';
import { Image, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme';
import { Button, PressableScale } from '../ui/Buttons';
import { Badge } from '../ui/Controls';
import { Icon, type IconName } from '../ui/Icon';
import { Text } from '../ui/Text';

/** Solid strip behind the status bar so scrolled content never runs under the clock. */
export function StatusBarStrip() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: t.colors.bg }} />;
}

/** "Chithirapuram, Munnar, Kerala": the parts of a place, each named once. */
export function placeLine(parts: (string | null | undefined)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const v = p?.trim();
    if (!v) continue;
    for (const piece of v.split(',').map((x) => x.trim()).filter(Boolean)) {
      const k = piece.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(piece);
      }
    }
  }
  return out.join(', ');
}

/** A listing photo, or a quiet placeholder when there is none. */
export function ListingImage({ uri, width, height, radius = 0, icon = 'image-outline' }: { uri?: string; width: number | `${number}%`; height: number; radius?: number; icon?: IconName }) {
  const t = useTheme();
  if (!uri) {
    return (
      <View style={{ width, height, borderRadius: radius, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={26} color="textMuted" />
      </View>
    );
  }
  return <Image source={{ uri }} style={{ width, height, borderRadius: radius, backgroundColor: t.colors.surfaceAlt }} resizeMode="cover" />;
}

/** Shown on every listing that is not from a real partner yet. */
export function SampleBadge({ style }: { style?: StyleProp<ViewStyle> }) {
  return <Badge label="Sample" tone="neutral" icon="information-circle-outline" style={style} />;
}

export function RatingText({ rating, count }: { rating: number | null; count: number }) {
  if (rating == null || count === 0) {
    return (
      <Text variant="caption" color="textMuted">
        No reviews yet
      </Text>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      <Icon name="star" size={12} color="warning" />
      <Text variant="caption" color="text">
        {rating.toFixed(1)}
      </Text>
      <Text variant="caption" color="textMuted">
        ({count})
      </Text>
    </View>
  );
}

interface ListingCardProps {
  image?: string;
  title: string;
  subtitle?: string;
  price: string;
  priceSuffix?: string;
  rating: number | null;
  reviewCount: number;
  /** Small label over the photo, e.g. "WAYLO Collection". */
  tag?: string;
  sample?: boolean;
  width: number;
  imageHeight?: number;
  onPress: () => void;
  icon?: IconName;
}

/** Photo-first card used in Explore rows and grids. */
export function ListingCard({ image, title, subtitle, price, priceSuffix, rating, reviewCount, tag, sample, width, imageHeight, onPress, icon }: ListingCardProps) {
  const t = useTheme();
  const h = imageHeight ?? Math.round(width * 0.72);
  return (
    <PressableScale onPress={onPress} scaleTo={0.98} accessibilityLabel={`Open ${title}`} style={{ width }}>
      <View>
        <ListingImage uri={image} width={width} height={h} radius={t.radius.md} icon={icon} />
        <View style={{ position: 'absolute', top: 8, left: 8, right: 8, flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
          {tag ? (
            <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: 'rgba(11,21,48,0.78)', justifyContent: 'center' }}>
              <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 10.5, color: '#FFFFFF' }} numberOfLines={1}>
                {tag}
              </Text>
            </View>
          ) : (
            <View />
          )}
          {sample ? (
            <View style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: 'rgba(255,255,255,0.9)', justifyContent: 'center' }}>
              <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 10.5, color: '#0B1530' }}>Sample</Text>
            </View>
          ) : null}
        </View>
      </View>
      <Text variant="label" numberOfLines={1} style={{ marginTop: 8 }}>
        {title}
      </Text>
      {subtitle ? (
        <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ marginTop: 1 }}>
          {subtitle}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, gap: 6 }}>
        <Text variant="caption" color="text" numberOfLines={1} style={{ flexShrink: 1 }}>
          <Text variant="label">{price}</Text>
          {priceSuffix ? <Text variant="caption" color="textSecondary">{` ${priceSuffix}`}</Text> : null}
        </Text>
        <RatingText rating={rating} count={reviewCount} />
      </View>
    </PressableScale>
  );
}

/** Full-width paged photos with a counter, for detail screens. */
export function Gallery({ images, width, height, icon }: { images: string[]; width: number; height: number; icon?: IconName }) {
  const [index, setIndex] = useState(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  if (images.length === 0) return <ListingImage width={width} height={height} icon={icon} />;
  return (
    <View style={{ width, height }}>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll}>
        {images.map((uri) => (
          <ListingImage key={uri} uri={uri} width={width} height={height} />
        ))}
      </ScrollView>
      {images.length > 1 ? (
        <View style={{ position: 'absolute', right: 12, bottom: 12, paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center' }}>
          <Text style={{ fontSize: 11, color: '#FFFFFF' }}>
            {index + 1}/{images.length}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function InfoRow({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={17} color="accent" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="caption" color="textMuted">
          {label}
        </Text>
        <Text variant="bodyMedium">{value}</Text>
      </View>
    </View>
  );
}

export function BulletList({ items, icon = 'checkmark-circle', tone = 'success' }: { items: string[]; icon?: IconName; tone?: 'success' | 'warning' | 'textSecondary' }) {
  return (
    <View style={{ gap: 8 }}>
      {items.map((item) => (
        <View key={item} style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <Icon name={icon} size={17} color={tone} />
          <Text variant="body" style={{ flex: 1 }}>
            {item}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A titled block on detail screens. */
export function DetailSection({ title, children, style }: { title: string; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.xl }, style]}>
      <Text variant="h3" style={{ marginBottom: 10 }}>
        {title}
      </Text>
      {children}
    </View>
  );
}

/**
 * Bottom price bar for listings that can't be booked or bought (sample
 * listings, and everything in demo mode): the action is shown disabled with
 * the reason; nothing pretends to succeed. Real partner listings use `BookBar`.
 */
export function ComingSoonBar({ price, priceSuffix, actionLabel, note }: { price: string; priceSuffix?: string; actionLabel: string; note: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: t.spacing.lg,
        paddingTop: 12,
        paddingBottom: Math.max(insets.bottom, 12),
        backgroundColor: t.colors.surface,
        borderTopWidth: 1,
        borderTopColor: t.colors.border,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text variant="h3" numberOfLines={1}>
          {price}
          {priceSuffix ? <Text variant="bodySm" color="textSecondary">{` ${priceSuffix}`}</Text> : null}
        </Text>
        <Text variant="caption" color="textMuted" numberOfLines={2}>
          {note}
        </Text>
      </View>
      <Button label={actionLabel} disabled size="md" />
    </View>
  );
}
