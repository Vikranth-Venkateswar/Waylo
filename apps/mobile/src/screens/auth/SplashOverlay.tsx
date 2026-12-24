import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { LogoMark, Text } from '../../components';
import { BRAND } from '../../constants/brand';
import { useTheme } from '../../theme';

/** Branded launch animation shown over the app while the first screen settles. */
export function SplashOverlay({ onDone }: { onDone: () => void }) {
  const t = useTheme();
  const enter = useState(() => new Animated.Value(0))[0];
  const exit = useState(() => new Animated.Value(1))[0];

  useEffect(() => {
    Animated.sequence([
      Animated.timing(enter, { toValue: 1, duration: 520, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }),
      Animated.delay(520),
      Animated.timing(exit, { toValue: 0, duration: 320, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => onDone());
  }, [enter, exit, onDone]);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.bg, alignItems: 'center', justifyContent: 'center', opacity: exit }]}>
      <Animated.View style={{ alignItems: 'center', opacity: enter, transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }}>
        <LinearGradient colors={t.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 88 * 0.28 }}>
          <LogoMark size={88} background="transparent" color="#FFFFFF" />
        </LinearGradient>
        <Text variant="display" style={{ fontFamily: t.fonts.display, fontSize: 40, lineHeight: 48, letterSpacing: -1.2, marginTop: t.spacing.lg }}>
          {BRAND.name.toLowerCase()}
        </Text>
        <Text variant="bodySm" color="textSecondary" style={{ marginTop: t.spacing.xs }}>
          {BRAND.tagline}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}
