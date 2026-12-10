import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { View } from 'react-native';
import { useTheme, type ThemeColors } from '../../theme';
import type { ActivityType, EmergencyType, StopCategory } from '../../types/models';

export type IconName = keyof typeof Ionicons.glyphMap;
export type MciName = keyof typeof MaterialCommunityIcons.glyphMap;

interface IconProps {
  name: IconName;
  size?: number;
  color?: keyof ThemeColors | (string & {});
}

/** The app's icon system: Ionicons, tinted from the theme. */
export function Icon({ name, size = 22, color = 'text' }: IconProps) {
  const t = useTheme();
  const resolved = (t.colors as unknown as Record<string, string>)[color] ?? color;
  return <Ionicons name={name} size={size} color={resolved} />;
}

export const ACTIVITY_ICONS: Record<ActivityType, MciName> = {
  motorcycle: 'motorbike',
  car: 'car-sports',
  cycling: 'bike',
  running: 'run-fast',
  walking: 'walk',
  hiking: 'hiking',
};

export function ActivityIcon({ type, size = 20, color }: { type: ActivityType; size?: number; color?: string }) {
  const t = useTheme();
  return <MaterialCommunityIcons name={ACTIVITY_ICONS[type]} size={size} color={color ?? t.activityColors[type]} />;
}

/** Activity icon inside a tinted rounded square. */
export function ActivityBadge({ type, size = 40 }: { type: ActivityType; size?: number }) {
  const t = useTheme();
  const c = t.activityColors[type];
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.3,
        backgroundColor: c + '26',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <ActivityIcon type={type} size={size * 0.55} />
    </View>
  );
}

export const STOP_ICONS: Record<StopCategory, MciName> = {
  food: 'silverware-fork-knife',
  fuel: 'gas-station',
  rest: 'coffee',
  photo: 'camera',
  mechanical: 'wrench',
  traffic: 'traffic-light',
  other: 'map-marker',
};

export const STOP_COLORS: Record<StopCategory, string> = {
  food: '#FF7A3D',
  fuel: '#4C8DFF',
  rest: '#9B7BFF',
  photo: '#FF4D8D',
  mechanical: '#FFB020',
  traffic: '#FF4D5E',
  other: '#8A92A2',
};

export function StopIcon({ category, size = 18, color }: { category: StopCategory; size?: number; color?: string }) {
  return <MaterialCommunityIcons name={STOP_ICONS[category]} size={size} color={color ?? STOP_COLORS[category]} />;
}

export function StopBadge({ category, size = 36 }: { category: StopCategory; size?: number }) {
  const c = STOP_COLORS[category];
  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c + '26', alignItems: 'center', justifyContent: 'center' }}
    >
      <StopIcon category={category} size={size * 0.5} />
    </View>
  );
}

export const EMERGENCY_ICONS: Record<EmergencyType, MciName> = {
  accident: 'car-emergency',
  medical: 'medical-bag',
  breakdown: 'tow-truck',
  puncture: 'tire',
  mechanical: 'wrench',
  other: 'alert-circle',
};

export function MciIcon({ name, size = 22, color = 'text' }: { name: MciName; size?: number; color?: keyof ThemeColors | (string & {}) }) {
  const t = useTheme();
  const resolved = (t.colors as unknown as Record<string, string>)[color] ?? color;
  return <MaterialCommunityIcons name={name} size={size} color={resolved} />;
}
