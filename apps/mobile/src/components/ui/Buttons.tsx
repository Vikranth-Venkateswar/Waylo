import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  View,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme, type ThemeColors } from '../../theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

/** Light tap feedback. Safe to call on devices without a haptic engine. */
export const tapFeedback = () => {
  Haptics.selectionAsync().catch(() => undefined);
};
export const impactFeedback = (heavy = false) => {
  Haptics.impactAsync(heavy ? Haptics.ImpactFeedbackStyle.Heavy : Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
};

interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** Scale while pressed. */
  scaleTo?: number;
  haptic?: boolean;
  children?: React.ReactNode;
}

/** Pressable with a subtle spring scale — the base for every tappable surface. */
export function PressableScale({ style, scaleTo = 0.97, haptic, onPress, children, disabled, ...rest }: PressableScaleProps) {
  const scale = useState(() => new Animated.Value(1))[0];
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 4 }).start();
  const handlePress = (e: GestureResponderEvent) => {
    if (haptic) tapFeedback();
    onPress?.(e);
  };
  // The Pressable itself is the animated, styled element so layout styles
  // (flex, width, alignSelf) apply to the node that sits in the parent's layout.
  return (
    <AnimatedPressable
      accessibilityRole="button"
      {...rest}
      disabled={disabled}
      onPress={handlePress}
      onPressIn={() => to(scaleTo)}
      onPressOut={() => to(1)}
      style={[style, { transform: [{ scale }] }, disabled ? { opacity: 0.45 } : null]}
    >
      {children}
    </AnimatedPressable>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'dangerSoft';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the container width. */
  full?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  iconRight,
  loading,
  disabled,
  full,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const t = useTheme();
  const c = t.colors;
  const palette: Record<ButtonVariant, { bg: string; fg: string; border?: string }> = {
    primary: { bg: c.primary, fg: c.onPrimary },
    secondary: { bg: c.surfaceAlt, fg: c.text },
    outline: { bg: 'transparent', fg: c.text, border: c.borderStrong },
    ghost: { bg: 'transparent', fg: c.accent },
    danger: { bg: c.danger, fg: '#FFFFFF' },
    dangerSoft: { bg: c.dangerSoft, fg: c.danger },
  };
  const dims = { sm: { h: 34, px: 14, font: 13, icon: 15 }, md: { h: 46, px: 18, font: 15, icon: 18 }, lg: { h: 54, px: 22, font: 16, icon: 20 } }[size];
  const p = palette[variant];
  return (
    <PressableScale
      onPress={loading ? undefined : onPress}
      disabled={disabled}
      haptic
      accessibilityLabel={accessibilityLabel ?? label}
      style={[
        {
          height: dims.h,
          paddingHorizontal: dims.px,
          borderRadius: t.radius.pill,
          backgroundColor: p.bg,
          borderWidth: p.border ? 1 : 0,
          borderColor: p.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          alignSelf: full ? 'stretch' : 'flex-start',
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={p.fg} size="small" />
      ) : (
        <>
          {icon ? <Icon name={icon} size={dims.icon} color={p.fg} /> : null}
          <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: dims.font, color: p.fg }} numberOfLines={1}>
            {label}
          </Text>
          {iconRight ? <Icon name={iconRight} size={dims.icon} color={p.fg} /> : null}
        </>
      )}
    </PressableScale>
  );
}

interface IconButtonProps {
  icon: IconName;
  onPress?: () => void;
  size?: number;
  color?: keyof ThemeColors | (string & {});
  /** Draw a filled circular background. */
  filled?: boolean;
  background?: string;
  badge?: number | boolean;
  accessibilityLabel: string;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}

export function IconButton({ icon, onPress, size = 40, color = 'text', filled, background, badge, accessibilityLabel, style, disabled }: IconButtonProps) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.9}
      hitSlop={8}
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: background ?? (filled ? t.colors.surfaceAlt : 'transparent'),
        },
        style,
      ]}
    >
      <Icon name={icon} size={Math.round(size * 0.55)} color={color} />
      {badge ? (
        <View
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            minWidth: typeof badge === 'number' ? 16 : 9,
            height: typeof badge === 'number' ? 16 : 9,
            borderRadius: 8,
            paddingHorizontal: typeof badge === 'number' ? 4 : 0,
            backgroundColor: t.colors.danger,
            borderWidth: 1.5,
            borderColor: t.colors.bg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {typeof badge === 'number' ? (
            <Text style={{ fontSize: 9, lineHeight: 12, fontFamily: t.fonts.bodySemi, color: '#FFFFFF' }}>{badge > 99 ? '99+' : badge}</Text>
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  );
}
