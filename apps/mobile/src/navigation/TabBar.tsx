import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, PressableScale, Text, tapFeedback, type IconName } from '../components';
import { useActivityStore } from '../stores/activityStore';
import { useTheme } from '../theme';
import type { TabParamList } from './types';

const TABS: Record<keyof TabParamList, { label: string; icon: IconName; active: IconName }> = {
  Home: { label: 'Home', icon: 'home-outline', active: 'home' },
  Explore: { label: 'Explore', icon: 'compass-outline', active: 'compass' },
  Journey: { label: 'Journey', icon: 'navigate-outline', active: 'navigate' },
  Communities: { label: 'Communities', icon: 'people-outline', active: 'people' },
  Profile: { label: 'Profile', icon: 'person-outline', active: 'person' },
};

/**
 * Five tabs. Journey sits in the middle as a round electric-blue button so
 * starting a journey is always one tap away; while recording it turns red
 * and reads "Recording".
 */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const recording = useActivityStore((s) => s.session !== null);

  return (
    <View style={{ backgroundColor: t.colors.bg, paddingHorizontal: 12, paddingTop: 4, paddingBottom: Math.max(insets.bottom, 10) }}>
    <View
      style={[
        {
          flexDirection: 'row',
          backgroundColor: t.colors.tabBar,
          borderRadius: 28,
          borderWidth: 1,
          borderColor: t.dark ? t.colors.border : t.colors.cardBorder,
          paddingVertical: 6,
          paddingHorizontal: 4,
        },
        t.shadow.floating,
        t.dark ? null : { shadowOpacity: 0.1 },
      ]}
    >
      {state.routes.map((route, index) => {
        const name = route.name as keyof TabParamList;
        const meta = TABS[name];
        const focused = state.index === index;
        const isActivity = name === 'Journey';
        const onPress = () => {
          tapFeedback();
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        };
        const live = isActivity && recording;
        return (
          <PressableScale
            key={route.key}
            onPress={onPress}
            scaleTo={0.9}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={meta.label}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: 50, gap: 3 }}
          >
            {isActivity ? (
              <View style={[{ marginTop: -30, borderRadius: 30, padding: 4, backgroundColor: t.colors.tabBar }, live ? null : t.shadow.glow]}>
                <LinearGradient
                  colors={live ? [t.colors.danger, t.colors.danger] : t.gradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Icon name={live ? 'radio-button-on' : 'navigate'} size={24} color="#FFFFFF" />
                </LinearGradient>
              </View>
            ) : (
              <View
                style={{
                  width: 52,
                  height: 30,
                  borderRadius: 15,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: focused ? t.colors.accentSoft : 'transparent',
                }}
              >
                <Icon name={focused ? meta.active : meta.icon} size={22} color={focused ? 'accent' : 'textMuted'} />
              </View>
            )}
            <Text
              numberOfLines={1}
              style={{ fontFamily: focused ? t.fonts.bodyBold : t.fonts.bodyMedium, fontSize: 10.5, lineHeight: 13, color: live ? t.colors.danger : focused ? t.colors.accent : t.colors.textMuted }}
            >
              {live ? 'Recording' : meta.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
    </View>
  );
}
