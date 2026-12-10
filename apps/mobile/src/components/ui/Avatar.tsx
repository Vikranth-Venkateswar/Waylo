import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme';
import type { UserSummary } from '../../types/models';
import { initialsOf } from '../../utils/format';
import { PressableScale } from './Buttons';
import { Icon } from './Icon';
import { Text } from './Text';

const HUES: [string, string][] = [
  ['#FF7A3D', '#FF4D8D'],
  ['#4C8DFF', '#9B7BFF'],
  ['#2ED47A', '#4C8DFF'],
  ['#FFB020', '#FF7A3D'],
  ['#9B7BFF', '#FF4D8D'],
  ['#12B5A6', '#2ED47A'],
  ['#FF4D5E', '#FFB020'],
  ['#5B6CFF', '#12B5A6'],
];

/** Deterministic gradient pair for a user, used for generated avatars. */
export const avatarColors = (seed: number): [string, string] => HUES[Math.abs(seed) % HUES.length];

interface AvatarProps {
  user: Pick<UserSummary, 'name' | 'avatarSeed' | 'avatarUri'>;
  size?: number;
  /** Gradient ring (unseen story) or muted ring (seen story). */
  ring?: 'story' | 'seen' | 'live' | 'none';
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Small status dot colour (e.g. participant status). */
  dot?: string;
}

export function Avatar({ user, size = 40, ring = 'none', onPress, style, dot }: AvatarProps) {
  const t = useTheme();
  const [a, b] = avatarColors(user.avatarSeed);
  const ringW = ring === 'none' ? 0 : Math.max(2, size * 0.045);
  const gap = ring === 'none' ? 0 : Math.max(2, size * 0.04);
  const inner = size - (ringW + gap) * 2;

  const face = user.avatarUri ? (
    <Image source={{ uri: user.avatarUri }} style={{ width: inner, height: inner, borderRadius: inner / 2 }} />
  ) : (
    <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: inner, height: inner, borderRadius: inner / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: t.fonts.displaySemi, fontSize: inner * 0.38, color: '#FFFFFF', lineHeight: inner * 0.48 }}>{initialsOf(user.name)}</Text>
    </LinearGradient>
  );

  const ringColors: [string, string] =
    ring === 'story' ? [t.colors.primary, '#2ED47A'] : ring === 'live' ? [t.colors.danger, '#FF7A3D'] : [t.colors.borderStrong, t.colors.borderStrong];

  const body = (
    <View style={[{ width: size, height: size }, style]}>
      {ring === 'none' ? (
        face
      ) : (
        <LinearGradient colors={ringColors} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: size - ringW * 2, height: size - ringW * 2, borderRadius: size / 2, backgroundColor: t.colors.bg, alignItems: 'center', justifyContent: 'center' }}>{face}</View>
        </LinearGradient>
      )}
      {dot ? (
        <View style={{ position: 'absolute', right: 0, bottom: 0, width: size * 0.28, height: size * 0.28, borderRadius: size * 0.14, backgroundColor: dot, borderWidth: 2, borderColor: t.colors.bg }} />
      ) : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <PressableScale onPress={onPress} scaleTo={0.94} accessibilityLabel={`Open ${user.name}'s profile`}>
      {body}
    </PressableScale>
  );
}

/** Overlapping avatars with a "+N" overflow bubble. */
export function AvatarStack({ users, size = 28, max = 4 }: { users: UserSummary[]; size?: number; max?: number }) {
  const t = useTheme();
  const shown = users.slice(0, max);
  const extra = users.length - shown.length;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((u, i) => (
        <View key={u.id} style={{ marginLeft: i === 0 ? 0 : -size * 0.3, borderRadius: size, borderWidth: 2, borderColor: t.colors.surface }}>
          <Avatar user={u} size={size} />
        </View>
      ))}
      {extra > 0 ? (
        <View
          style={{ marginLeft: -size * 0.3, width: size + 4, height: size + 4, borderRadius: size, backgroundColor: t.colors.surfaceAlt, borderWidth: 2, borderColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: size * 0.36, color: t.colors.textSecondary }}>+{extra}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** "Name ✓" with the verified tick. */
export function UserName({
  user,
  variant = 'label',
  showHandle,
  color,
}: {
  user: Pick<UserSummary, 'name' | 'username' | 'isVerified'>;
  variant?: 'label' | 'title' | 'h3' | 'h2' | 'bodySm';
  /** Show @username instead of the display name. */
  showHandle?: boolean;
  color?: string;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
      <Text variant={variant} numberOfLines={1} style={{ flexShrink: 1 }} color={color ?? 'text'}>
        {showHandle ? user.username : user.name}
      </Text>
      {user.isVerified ? <Icon name="checkmark-circle" size={variant === 'h2' ? 18 : 14} color="info" /> : null}
    </View>
  );
}
