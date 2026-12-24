import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { useSettingsStore } from '../stores/settingsStore';
import {
  activityColors,
  darkColors,
  fonts,
  gradients,
  lightColors,
  radius,
  shadow,
  spacing,
  typography,
  type ThemeColors,
} from './tokens';

export interface Theme {
  dark: boolean;
  colors: ThemeColors;
  /** Brand gradient stops for expo-linear-gradient. */
  gradient: readonly [string, string];
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  fonts: typeof fonts;
  shadow: typeof shadow;
  activityColors: typeof activityColors;
}

const build = (dark: boolean): Theme => ({
  dark,
  colors: dark ? darkColors : lightColors,
  gradient: dark ? gradients.dark : gradients.light,
  spacing,
  radius,
  typography,
  fonts,
  shadow,
  activityColors,
});

const darkTheme = build(true);
const lightTheme = build(false);

const ThemeContext = createContext<Theme>(darkTheme);

export function ThemeProvider({ children, force }: { children: React.ReactNode; force?: 'dark' | 'light' }) {
  const system = useColorScheme();
  const mode = useSettingsStore((s) => s.themeMode);
  const theme = useMemo(() => {
    const resolved = force ?? (mode === 'system' ? (system === 'light' ? 'light' : 'dark') : mode);
    return resolved === 'dark' ? darkTheme : lightTheme;
  }, [mode, system, force]);
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/** Access the active theme. Every screen and component styles itself through this. */
export const useTheme = (): Theme => useContext(ThemeContext);

export { darkTheme, lightTheme };
export * from './tokens';
