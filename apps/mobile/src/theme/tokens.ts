import type { ActivityType } from '../types/models';

export const palette = {
  /** Brand: midnight navy and electric blue. */
  navy: '#0B1530',
  electric: '#2F7BFF',
  electricDeep: '#1F5FE0',
  ink: '#0B1530',
  blue: '#4C8DFF',
  green: '#2ED47A',
  amber: '#FFB020',
  red: '#FF4D5E',
  pink: '#FF4D8D',
  violet: '#9B7BFF',
  orange: '#FF7A3D',
  white: '#FFFFFF',
} as const;

export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  elevated: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  /** Brand fill colour (buttons, active pills). Always pair with `onPrimary`. */
  primary: string;
  onPrimary: string;
  /** Brand colour that is legible as text / icons on `bg` and `surface`. */
  accent: string;
  accentSoft: string;
  info: string;
  infoSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  overlay: string;
  scrim: string;
  tabBar: string;
  skeleton: string;
  mapLand: string;
  mapLandAlt: string;
  mapWater: string;
  mapRoad: string;
  mapRoadMajor: string;
  mapLabel: string;
  mapRoute: string;
  mapRouteCasing: string;
}

export const darkColors: ThemeColors = {
  bg: palette.navy,
  surface: '#111D3B',
  surfaceAlt: '#172647',
  elevated: '#1C2D54',
  border: '#22335C',
  borderStrong: '#33477A',
  text: '#F3F6FC',
  textSecondary: '#A9B5CF',
  textMuted: '#6E7D9E',
  primary: palette.electric,
  onPrimary: '#FFFFFF',
  accent: '#5C9BFF',
  accentSoft: 'rgba(47,123,255,0.18)',
  info: '#38BDF8',
  infoSoft: 'rgba(56,189,248,0.16)',
  success: '#2ED47A',
  successSoft: 'rgba(46,212,122,0.16)',
  warning: '#FFB020',
  warningSoft: 'rgba(255,176,32,0.16)',
  danger: '#FF4D5E',
  dangerSoft: 'rgba(255,77,94,0.16)',
  overlay: 'rgba(3,8,20,0.6)',
  scrim: 'rgba(11,21,48,0.72)',
  tabBar: '#0D1834',
  skeleton: '#18264A',
  mapLand: '#101B36',
  mapLandAlt: '#14213F',
  mapWater: '#0A1A33',
  mapRoad: '#1F2D52',
  mapRoadMajor: '#2B3C68',
  mapLabel: '#7D8BAA',
  mapRoute: '#5C9BFF',
  mapRouteCasing: palette.navy,
};

export const lightColors: ThemeColors = {
  bg: '#F4F6FB',
  surface: '#FFFFFF',
  surfaceAlt: '#ECF0F7',
  elevated: '#FFFFFF',
  border: '#E0E5EF',
  borderStrong: '#C6CEDD',
  text: palette.navy,
  textSecondary: '#475473',
  textMuted: '#8590A8',
  primary: palette.electric,
  onPrimary: '#FFFFFF',
  accent: palette.electricDeep,
  accentSoft: 'rgba(47,123,255,0.12)',
  info: '#0284C7',
  infoSoft: 'rgba(2,132,199,0.10)',
  success: '#12A150',
  successSoft: 'rgba(18,161,80,0.12)',
  warning: '#C97A00',
  warningSoft: 'rgba(201,122,0,0.12)',
  danger: '#E02D44',
  dangerSoft: 'rgba(224,45,68,0.10)',
  overlay: 'rgba(11,21,48,0.45)',
  scrim: 'rgba(255,255,255,0.82)',
  tabBar: '#FFFFFF',
  skeleton: '#E6E9EF',
  mapLand: '#ECEFF3',
  mapLandAlt: '#E3E8EE',
  mapWater: '#CFE2F5',
  mapRoad: '#FFFFFF',
  mapRoadMajor: '#FBE9B8',
  mapLabel: '#6B7385',
  mapRoute: palette.electric,
  mapRouteCasing: '#FFFFFF',
};

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;
export const radius = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;

export const fonts = {
  display: 'Outfit_700Bold',
  displaySemi: 'Outfit_600SemiBold',
  displayMedium: 'Outfit_500Medium',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
} as const;

export const typography = {
  display: { fontFamily: fonts.display, fontSize: 34, lineHeight: 40, letterSpacing: -0.6 },
  h1: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
  h2: { fontFamily: fonts.displaySemi, fontSize: 22, lineHeight: 28, letterSpacing: -0.2 },
  h3: { fontFamily: fonts.displaySemi, fontSize: 18, lineHeight: 24 },
  title: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  bodyMedium: { fontFamily: fonts.bodyMedium, fontSize: 15, lineHeight: 22 },
  bodySm: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 12, lineHeight: 16 },
  micro: { fontFamily: fonts.bodySemi, fontSize: 10.5, lineHeight: 14, letterSpacing: 0.8, textTransform: 'uppercase' as const },
  /** Big numerals: timers, distance, speed. */
  statXl: { fontFamily: fonts.display, fontSize: 56, lineHeight: 60, letterSpacing: -1.5 },
  statLg: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, letterSpacing: -0.6 },
  stat: { fontFamily: fonts.displaySemi, fontSize: 22, lineHeight: 26, letterSpacing: -0.2 },
  statSm: { fontFamily: fonts.displaySemi, fontSize: 16, lineHeight: 20 },
} as const;

export type TypographyVariant = keyof typeof typography;

export const activityColors: Record<ActivityType, string> = {
  motorcycle: '#FF7A3D',
  car: '#4C8DFF',
  cycling: '#2ED47A',
  running: '#FF4D8D',
  walking: '#FFC145',
  hiking: '#9B7BFF',
};

export const shadow = {
  card: {
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  floating: {
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
} as const;
