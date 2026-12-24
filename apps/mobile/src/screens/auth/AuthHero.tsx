import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LogoMark, Text } from '../../components';
import { useTheme } from '../../theme';

/** Full-bleed gradient header used by the sign-in and sign-up screens. */
export function AuthHero({ title, subtitle }: { title: string; subtitle: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={t.gradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{
        paddingTop: insets.top + t.spacing.xxxl,
        paddingBottom: t.spacing.xxxl,
        paddingHorizontal: t.spacing.xl,
        borderBottomLeftRadius: t.radius.xl,
        borderBottomRightRadius: t.radius.xl,
        overflow: 'hidden',
      }}
    >
      {/* Soft light blooms over the brand gradient (decorative). */}
      <View pointerEvents="none" style={{ position: 'absolute', right: -50, top: -40, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(255,255,255,0.10)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: -70, bottom: -110, width: 230, height: 230, borderRadius: 115, backgroundColor: 'rgba(255,255,255,0.07)' }} />
      <LogoMark size={56} background="rgba(255,255,255,0.18)" color="#FFFFFF" />
      <Text variant="display" style={{ marginTop: t.spacing.xl, color: '#FFFFFF' }}>
        {title}
      </Text>
      <Text variant="body" style={{ marginTop: t.spacing.xs, color: 'rgba(255,255,255,0.86)' }}>
        {subtitle}
      </Text>
    </LinearGradient>
  );
}
