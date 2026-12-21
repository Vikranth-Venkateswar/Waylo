import { useNavigation } from '@react-navigation/native';
import React, { useEffect, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  View,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme';
import { IconButton, PressableScale } from './Buttons';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

interface ScreenProps {
  children: React.ReactNode;
  /** Wrap content in a ScrollView. */
  scroll?: boolean;
  /** Apply top safe-area padding. Turn off when a Header is used (it handles the inset). */
  safeTop?: boolean;
  safeBottom?: boolean;
  padded?: boolean;
  /** Lift content above the keyboard (forms, chat). */
  keyboard?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  scrollProps?: ScrollViewProps;
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Sticky element rendered below the content (e.g. a primary action bar). */
  footer?: React.ReactNode;
}

/** Standard screen container: themed background, safe areas, optional scrolling. */
export function Screen({
  children,
  scroll,
  safeTop = false,
  safeBottom = false,
  padded,
  keyboard,
  style,
  contentStyle,
  scrollProps,
  onRefresh,
  refreshing,
  footer,
}: ScreenProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pad = padded ? { paddingHorizontal: t.spacing.lg } : null;
  // A <Header> placed first inside a scrolling screen is pinned above the scroll area.
  const kids = React.Children.toArray(children);
  const first = kids[0];
  const pinned = scroll && React.isValidElement(first) && first.type === Header ? first : null;
  if (pinned) children = kids.slice(1);
  const body = scroll ? (
    <ScrollView
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      {...scrollProps}
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.colors.accent} colors={[t.colors.accent]} /> : undefined
      }
      contentContainerStyle={[pad, { paddingBottom: (safeBottom ? insets.bottom : 0) + t.spacing.xxl }, contentStyle]}
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, pad, safeBottom && !footer ? { paddingBottom: insets.bottom } : null, contentStyle]}>{children}</View>
  );
  const inner = (
    <View style={[{ flex: 1, backgroundColor: t.colors.bg, paddingTop: safeTop ? insets.top : 0 }, style]}>
      {pinned}
      {body}
      {footer ? (
        <View
          style={{
            paddingHorizontal: t.spacing.lg,
            paddingTop: t.spacing.md,
            paddingBottom: Math.max(insets.bottom, t.spacing.md),
            borderTopWidth: 1,
            borderTopColor: t.colors.border,
            backgroundColor: t.colors.bg,
          }}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );
  if (!keyboard) return inner;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: t.colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {inner}
    </KeyboardAvoidingView>
  );
}

export interface HeaderAction {
  icon: IconName;
  onPress: () => void;
  label: string;
  badge?: number | boolean;
}

interface HeaderProps {
  title?: string;
  subtitle?: string;
  /** Show a back button (default true). */
  back?: boolean;
  onBack?: () => void;
  /** Use a close (✕) icon instead of a back arrow, for modal-style screens. */
  close?: boolean;
  actions?: HeaderAction[];
  /** Custom node on the right, used instead of `actions`. */
  right?: React.ReactNode;
  /** Custom node in place of the title. */
  center?: React.ReactNode;
  /** Large left-aligned title for top-level tab screens. */
  large?: boolean;
  transparent?: boolean;
  border?: boolean;
}

/** App bar. Handles the top safe-area inset itself. */
export function Header({ title, subtitle, back = true, onBack, close, actions, right, center, large, transparent, border }: HeaderProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const nav = useNavigation();
  const goBack = onBack ?? (() => (nav.canGoBack() ? nav.goBack() : undefined));
  return (
    <View
      style={{
        paddingTop: insets.top,
        backgroundColor: transparent ? 'transparent' : t.colors.bg,
        borderBottomWidth: border ? 1 : 0,
        borderBottomColor: t.colors.border,
      }}
    >
      <View style={{ height: 54, flexDirection: 'row', alignItems: 'center', paddingHorizontal: large ? t.spacing.lg : t.spacing.xs }}>
        {!large && back ? (
          <IconButton icon={close ? 'close' : 'chevron-back'} onPress={goBack} accessibilityLabel={close ? 'Close' : 'Go back'} size={44} />
        ) : null}
        <View style={{ flex: 1, paddingHorizontal: large ? 0 : back ? 2 : t.spacing.md }}>
          {center ?? (
            <>
              <Text variant={large ? 'h1' : 'h3'} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text variant="caption" color="textSecondary" numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </>
          )}
        </View>
        {right ??
          actions?.map((a) => (
            <IconButton key={a.label} icon={a.icon} onPress={a.onPress} accessibilityLabel={a.label} badge={a.badge} size={44} />
          ))}
      </View>
    </View>
  );
}

interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  /** Use the alternate (slightly raised) surface colour. */
  alt?: boolean;
  bordered?: boolean;
}

export function Card({ children, onPress, style, padded = true, alt, bordered = true }: CardProps) {
  const t = useTheme();
  const base: ViewStyle = {
    backgroundColor: alt ? t.colors.surfaceAlt : t.colors.surface,
    borderRadius: t.radius.lg,
    borderWidth: bordered ? 1 : 0,
    borderColor: t.colors.border,
    padding: padded ? t.spacing.lg : 0,
    overflow: 'hidden',
  };
  if (onPress) {
    return (
      <PressableScale onPress={onPress} scaleTo={0.985} style={[base, style]}>
        {children}
      </PressableScale>
    );
  }
  return <View style={[base, style]}>{children}</View>;
}

export function Divider({ inset = 0, style }: { inset?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ height: 1, backgroundColor: t.colors.border, marginLeft: inset }, style]} />;
}

export function Row({
  children,
  gap = 8,
  align = 'center',
  justify,
  wrap,
  style,
}: {
  children: React.ReactNode;
  gap?: number;
  align?: ViewStyle['alignItems'];
  justify?: ViewStyle['justifyContent'];
  wrap?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: align, justifyContent: justify, gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>
      {children}
    </View>
  );
}

export function SectionHeader({
  title,
  action,
  onAction,
  subtitle,
  style,
}: {
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: t.spacing.md }, style]}>
      <View style={{ flex: 1 }}>
        <Text variant="h3">{title}</Text>
        {subtitle ? (
          <Text variant="bodySm" color="textSecondary" style={{ marginTop: 2 }}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {action && onAction ? (
        <PressableScale onPress={onAction} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text variant="label" color="accent">
            {action}
          </Text>
          <Icon name="chevron-forward" size={14} color="accent" />
        </PressableScale>
      ) : null}
    </View>
  );
}

export function EmptyState({
  icon = 'sparkles-outline',
  title,
  message,
  action,
  onAction,
  style,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  return (
    <View style={[{ alignItems: 'center', paddingVertical: t.spacing.huge, paddingHorizontal: t.spacing.xxxl }, style]}>
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          backgroundColor: t.colors.surfaceAlt,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: t.spacing.lg,
        }}
      >
        <Icon name={icon} size={28} color="textSecondary" />
      </View>
      <Text variant="h3" align="center">
        {title}
      </Text>
      {message ? (
        <Text variant="bodySm" color="textSecondary" align="center" style={{ marginTop: 6 }}>
          {message}
        </Text>
      ) : null}
      {action && onAction ? (
        <PressableScale
          onPress={onAction}
          style={{ marginTop: t.spacing.lg, paddingHorizontal: 18, height: 40, borderRadius: 20, backgroundColor: t.colors.primary, justifyContent: 'center' }}
        >
          <Text variant="label" color="onPrimary">
            {action}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** Pulsing placeholder block for loading states. */
export function Skeleton({ width, height = 16, radius = 8, style }: { width?: ViewStyle['width']; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const opacity = useState(() => new Animated.Value(0.5))[0];
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[{ width: width ?? '100%', height, borderRadius: radius, backgroundColor: t.colors.skeleton, opacity }, style]} />;
}

/** Full-screen centred loading placeholder. */
export function LoadingState() {
  const t = useTheme();
  return (
    <View style={{ padding: t.spacing.lg, gap: t.spacing.md }}>
      <Skeleton height={180} radius={t.radius.lg} />
      <Skeleton width="60%" />
      <Skeleton width="85%" />
      <Skeleton height={90} radius={t.radius.lg} />
    </View>
  );
}
