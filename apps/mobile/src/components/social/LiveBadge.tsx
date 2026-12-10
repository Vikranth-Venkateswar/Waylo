import React, { useEffect, useState } from 'react';
import { Animated, type StyleProp, View, type ViewStyle } from 'react-native';
import { palette, useTheme } from '../../theme';
import { PressableScale } from '../ui/Buttons';
import { Text } from '../ui/Text';

/**
 * The red LIVE marker shown beside someone who is broadcasting right now
 * (profile header, live list, live screens). Pass `onPress` to open the session.
 */
export function LiveBadge({ onPress, size = 'md', style, label = 'LIVE' }: { onPress?: () => void; size?: 'sm' | 'md'; style?: StyleProp<ViewStyle>; label?: string }) {
  const t = useTheme();
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const small = size === 'sm';
  const body = (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center', gap: small ? 4 : 5, paddingHorizontal: small ? 6 : 8, height: small ? 18 : 22, borderRadius: t.radius.xs, backgroundColor: palette.red, alignSelf: 'flex-start' },
        onPress ? null : style,
      ]}
    >
      <Animated.View style={{ width: small ? 5 : 6, height: small ? 5 : 6, borderRadius: 3, backgroundColor: palette.white, opacity: pulse }} />
      <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: small ? 9.5 : 11, lineHeight: small ? 12 : 14, letterSpacing: 0.6, color: palette.white }}>{label}</Text>
    </View>
  );
  if (!onPress) return body;
  return (
    <PressableScale onPress={onPress} hitSlop={8} accessibilityLabel="Watch live" style={style}>
      {body}
    </PressableScale>
  );
}
