import React from 'react';
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';
import { useTheme, type ThemeColors, type TypographyVariant } from '../../theme';

export interface TextProps extends RNTextProps {
  variant?: TypographyVariant;
  /** Theme colour key, or any colour string. */
  color?: keyof ThemeColors | (string & {});
  align?: TextStyle['textAlign'];
  /** Use tabular figures so changing numbers do not jitter. */
  tabular?: boolean;
}

export function Text({ variant = 'body', color = 'text', align, tabular, style, ...rest }: TextProps) {
  const t = useTheme();
  const resolved = (t.colors as unknown as Record<string, string>)[color] ?? color;
  return (
    <RNText
      allowFontScaling
      maxFontSizeMultiplier={1.3}
      {...rest}
      style={[
        t.typography[variant],
        { color: resolved },
        align ? { textAlign: align } : null,
        tabular ? { fontVariant: ['tabular-nums'] } : null,
        style,
      ]}
    />
  );
}
