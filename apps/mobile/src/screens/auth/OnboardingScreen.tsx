import React, { useRef, useState } from 'react';
import { FlatList, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Icon, Logo, PressableScale, SceneImage, Text, type IconName } from '../../components';
import { BRAND } from '../../constants/brand';
import type { ScreenProps } from '../../navigation/types';
import { useAuthStore } from '../../stores/authStore';
import { useTheme } from '../../theme';
import type { SceneKind } from '../../types/models';

interface Page {
  key: string;
  scene: SceneKind;
  seed: number;
  icon: IconName;
  eyebrow: string;
  title: string;
  body: string;
}

const PAGES: Page[] = [
  {
    key: 'social',
    scene: 'coast',
    seed: 12,
    icon: 'images-outline',
    eyebrow: 'Social',
    title: 'A feed for people who move',
    body: 'Photos, reels and stories from riders, drivers, cyclists, runners and hikers. Follow creators, or just browse.',
  },
  {
    key: 'track',
    scene: 'mountainRoad',
    seed: 4,
    icon: 'pulse-outline',
    eyebrow: 'Activity',
    title: 'Every journey, stop by stop',
    body: 'Record distance, moving time, speed and elevation. Each stop along the way becomes part of the story you share.',
  },
  {
    key: 'group',
    scene: 'highway',
    seed: 9,
    icon: 'people-outline',
    eyebrow: 'Group rides',
    title: 'Ride together, stay together',
    body: 'Plan a group activity, see everyone on one live map and get a heads-up when someone falls behind.',
  },
  {
    key: 'privacy',
    scene: 'forest',
    seed: 21,
    icon: 'lock-closed-outline',
    eyebrow: 'Your call',
    title: 'You decide what is public',
    body: 'Every activity can be public, followers-only or private. Tracking is optional — the social side works without it.',
  },
];

export function OnboardingScreen({ navigation }: ScreenProps<'Onboarding'>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<Page>>(null);
  const complete = useAuthStore((s) => s.completeOnboarding);
  const artH = Math.min(height * 0.46, 420);
  const last = index === PAGES.length - 1;

  const finish = (target: 'SignUp' | 'SignIn') => {
    // Navigate first: completing onboarding removes this screen from the stack.
    navigation.navigate(target);
    complete();
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width));

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <FlatList
        ref={list}
        data={PAGES}
        keyExtractor={(p) => p.key}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScroll}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item }) => (
          <View style={{ width }}>
            <View style={{ height: artH + insets.top }}>
              <SceneImage scene={item.scene} seed={item.seed} style={{ width, height: artH + insets.top, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }} />
              <View
                style={{ position: 'absolute', left: t.spacing.xl, bottom: -26, width: 56, height: 56, borderRadius: 18, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: t.colors.bg }}
              >
                <Icon name={item.icon} size={24} color={t.colors.onPrimary} />
              </View>
            </View>
            <View style={{ paddingHorizontal: t.spacing.xl, paddingTop: 44 }}>
              <Text variant="micro" color="accent">
                {item.eyebrow}
              </Text>
              <Text variant="h1" style={{ marginTop: 8 }}>
                {item.title}
              </Text>
              <Text variant="body" color="textSecondary" style={{ marginTop: 10 }}>
                {item.body}
              </Text>
            </View>
          </View>
        )}
      />

      <View style={{ position: 'absolute', top: insets.top + 10, left: t.spacing.lg, right: t.spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ backgroundColor: t.colors.scrim, borderRadius: 18, paddingHorizontal: 10, paddingVertical: 6 }}>
          <Logo size={18} />
        </View>
        {!last ? (
          <PressableScale onPress={() => finish('SignUp')} hitSlop={10} accessibilityLabel="Skip introduction" style={{ backgroundColor: t.colors.scrim, borderRadius: 16, paddingHorizontal: 14, height: 32, justifyContent: 'center' }}>
            <Text variant="label">Skip</Text>
          </PressableScale>
        ) : null}
      </View>

      <View style={{ paddingHorizontal: t.spacing.xl, paddingBottom: Math.max(insets.bottom, 16) + 4, paddingTop: 12 }}>
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 18 }}>
          {PAGES.map((p, i) => (
            <View key={p.key} style={{ width: i === index ? 22 : 7, height: 7, borderRadius: 4, backgroundColor: i === index ? t.colors.accent : t.colors.borderStrong }} />
          ))}
        </View>
        <Button
          label={last ? 'Get started' : 'Next'}
          iconRight={last ? undefined : 'arrow-forward'}
          size="lg"
          full
          onPress={() => (last ? finish('SignUp') : list.current?.scrollToIndex({ index: index + 1, animated: true }))}
        />
        <PressableScale onPress={() => finish('SignIn')} hitSlop={8} style={{ alignSelf: 'center', marginTop: 14, paddingVertical: 4 }}>
          <Text variant="bodySm" color="textSecondary">
            I already have an account · <Text variant="label" color="accent">Sign in</Text>
          </Text>
        </PressableScale>
        <Text variant="caption" color="textMuted" align="center" style={{ marginTop: 10 }}>
          {BRAND.phase}
        </Text>
      </View>
    </View>
  );
}
