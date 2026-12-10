import type { ActivityType } from '../types/models';

export const palette = {
  volt: '#C6F432',
  voltDeep: '#4C7A00',
  ink: '#0A0C10',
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
  bg: '#0A0C10',
  surface: '#13161D',
  surfaceAlt: '#1A1E27',
  elevated: '#202531',
  border: '#232936',
  borderStrong: '#343C4D',
  text: '#F4F6FA',
  textSecondary: '#A7AFBF',
  textMuted: '#6B7385',
  primary: palette.volt,
  onPrimary: '#0A0C10',
  accent: palette.volt,
  accentSoft: 'rgba(198,244,50,0.14)',
  info: '#5B9BFF',
  infoSoft: 'rgba(91,155,255,0.16)',
  success: '#2ED47A',
  successSoft: 'rgba(46,212,122,0.16)',
  warning: '#FFB020',
  warningSoft: 'rgba(255,176,32,0.16)',
  danger: '#FF4D5E',
  dangerSoft: 'rgba(255,77,94,0.16)',
  overlay: 'rgba(0,0,0,0.6)',
  scrim: 'rgba(10,12,16,0.72)',
  tabBar: '#0E1117',
  skeleton: '#1C212B',
  mapLand: '#141922',
  mapLandAlt: '#18202A',
  mapWater: '#0C1826',
  mapRoad: '#222A38',
  mapRoadMajor: '#2F394B',
  mapLabel: '#7C8698',
  mapRoute: palette.volt,
  mapRouteCasing: '#0A0C10',
};

export const lightColors: ThemeColors = {
  bg: '#F5F6F8',
  surface: '#FFFFFF',
  surfaceAlt: '#EEF0F4',
  elevated: '#FFFFFF',
  border: '#E3E6EC',
  borderStrong: '#CBD0DA',
  text: '#0D1016',
  textSecondary: '#4B5363',
  textMuted: '#8A92A2',
  primary: palette.volt,
  onPrimary: '#0A0C10',
  accent: palette.voltDeep,
  accentSoft: 'rgba(120,180,0,0.16)',
  info: '#2468E8',
  infoSoft: 'rgba(36,104,232,0.10)',
  success: '#12A150',
  successSoft: 'rgba(18,161,80,0.12)',
  warning: '#C97A00',
  warningSoft: 'rgba(201,122,0,0.12)',
  danger: '#E02D44',
  dangerSoft: 'rgba(224,45,68,0.10)',
  overlay: 'rgba(10,12,16,0.45)',
  scrim: 'rgba(255,255,255,0.82)',
  tabBar: '#FFFFFF',
  skeleton: '#E6E9EF',
  mapLand: '#ECEFF3',
  mapLandAlt: '#E3E8EE',
  mapWater: '#CFE2F5',
  mapRoad: '#FFFFFF',
  mapRoadMajor: '#FBE9B8',
  mapLabel: '#6B7385',
  mapRoute: '#2468E8',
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
