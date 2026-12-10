import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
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
    <View
      style={{
        flexDirection: 'row',
        backgroundColor: t.colors.tabBar,
        borderTopWidth: 1,
        borderTopColor: t.colors.border,
        paddingBottom: Math.max(insets.bottom, 6),
        paddingTop: 6,
        paddingHorizontal: 4,
      }}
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
              <View
                style={[
                  { width: 46, height: 46, borderRadius: 23, marginTop: -16, alignItems: 'center', justifyContent: 'center', backgroundColor: live ? t.colors.danger : t.colors.primary, borderWidth: 3, borderColor: t.colors.tabBar },
                  t.shadow.card,
                ]}
              >
                <Icon name={live ? 'radio-button-on' : 'navigate'} size={21} color="#FFFFFF" />
              </View>
            ) : (
              <View
                style={{
                  width: 48,
                  height: 28,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: focused ? t.colors.accentSoft : 'transparent',
                }}
              >
                <Icon name={focused ? meta.active : meta.icon} size={21} color={focused ? 'accent' : 'textMuted'} />
              </View>
            )}
            <Text
              numberOfLines={1}
              style={{ fontFamily: focused ? t.fonts.bodySemi : t.fonts.bodyMedium, fontSize: 10, lineHeight: 13, color: live ? t.colors.danger : focused ? t.colors.text : t.colors.textMuted }}
            >
              {live ? 'Recording' : meta.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}
