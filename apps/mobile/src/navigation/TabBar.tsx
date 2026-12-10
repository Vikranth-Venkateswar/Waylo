import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, PressableScale, Text, tapFeedback, type IconName } from '../components';
import { useUnreadMessageCount } from '../hooks/queries';
import { useActivityStore } from '../stores/activityStore';
import { useTheme } from '../theme';
import type { TabParamList } from './types';

const TABS: Record<keyof TabParamList, { label: string; icon: IconName; active: IconName }> = {
  Home: { label: 'Home', icon: 'home-outline', active: 'home' },
  Explore: { label: 'Explore', icon: 'compass-outline', active: 'compass' },
  Activity: { label: 'Activity', icon: 'pulse-outline', active: 'pulse' },
  LiveMap: { label: 'Live Map', icon: 'map-outline', active: 'map' },
  Messages: { label: 'Messages', icon: 'chatbubbles-outline', active: 'chatbubbles' },
  Profile: { label: 'Profile', icon: 'person-outline', active: 'person' },
};

/** Six-tab bottom bar. The Activity tab is emphasised and pulses while a recording is in progress. */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const unread = useUnreadMessageCount();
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
        const isActivity = name === 'Activity';
        const onPress = () => {
          tapFeedback();
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigation.navigate(route.name);
        };
        const badge = name === 'Messages' ? unread : 0;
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
            <View
              style={{
                width: isActivity ? 46 : 40,
                height: 28,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isActivity ? (recording ? t.colors.danger : t.colors.primary) : focused ? t.colors.accentSoft : 'transparent',
              }}
            >
              <Icon
                name={isActivity && recording ? 'radio-button-on' : focused ? meta.active : meta.icon}
                size={isActivity ? 20 : 21}
                color={isActivity ? (recording ? '#FFFFFF' : t.colors.onPrimary) : focused ? 'accent' : 'textMuted'}
              />
              {badge > 0 ? (
                <View
                  style={{ position: 'absolute', top: -3, right: 0, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: t.colors.danger, borderWidth: 1.5, borderColor: t.colors.tabBar, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 9, lineHeight: 12, color: '#FFFFFF' }}>{badge > 9 ? '9+' : badge}</Text>
                </View>
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              style={{ fontFamily: focused ? t.fonts.bodySemi : t.fonts.bodyMedium, fontSize: 10, lineHeight: 13, color: focused ? t.colors.text : t.colors.textMuted }}
            >
              {isActivity && recording ? 'Recording' : meta.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}
