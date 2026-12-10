import type { ConfigContext, ExpoConfig } from 'expo/config';
import { type ConfigPlugin, withAndroidManifest } from 'expo/config-plugins';

/**
 * App configuration.
 *
 * The product name is deliberately not hard-coded: set EXPO_PUBLIC_APP_NAME
 * (see .env.example) to rename the launcher label and every in-app mention.
 * Change ANDROID_PACKAGE / IOS_BUNDLE_ID before the first store submission.
 */
const APP_NAME = process.env.EXPO_PUBLIC_APP_NAME ?? 'Waylo';
const SLUG = APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const ANDROID_PACKAGE = process.env.ANDROID_PACKAGE ?? 'com.waylo.app';
const IOS_BUNDLE_ID = process.env.IOS_BUNDLE_ID ?? 'com.waylo.app';

/**
 * Google Maps keys are read from the build environment only (local .env, EAS
 * secrets or CI). They are written into the native projects by the
 * react-native-maps config plugin and are never committed or bundled into JS:
 * the app only learns whether a key exists (see extra.googleMaps).
 * Use a separate, restricted key per platform.
 */
const GOOGLE_MAPS_ANDROID_API_KEY = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim() || undefined;
const GOOGLE_MAPS_IOS_API_KEY = process.env.GOOGLE_MAPS_IOS_API_KEY?.trim() || undefined;

/**
 * Development only: when the API address is plain http:// (the backend on a PC
 * on the same Wi-Fi), Android must be told to allow it. Builds pointed at an
 * https:// API keep Android's default and refuse unencrypted traffic.
 */
const ALLOW_CLEARTEXT = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().toLowerCase().startsWith('http://');
const withCleartextTraffic: ConfigPlugin = (cfg) =>
  withAndroidManifest(cfg, (c) => {
    const application = c.modResults.manifest.application?.[0];
    if (application) application.$['android:usesCleartextTraffic'] = 'true';
    return c;
  });

const LOCATION_WHEN_IN_USE = `${APP_NAME} uses your location to record the route, distance and speed of activities you start, and to show your position to a group only while you choose to share it.`;
const LOCATION_ALWAYS = `${APP_NAME} keeps recording an activity you started when the screen is locked or the app is in the background. Location is never collected when you are not recording or sharing.`;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: SLUG,
  scheme: SLUG,
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#0A0C10',
  ios: {
    supportsTablet: false,
    bundleIdentifier: IOS_BUNDLE_ID,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSLocationWhenInUseUsageDescription: LOCATION_WHEN_IN_USE,
      NSLocationAlwaysAndWhenInUseUsageDescription: LOCATION_ALWAYS,
      UIBackgroundModes: ['location'],
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    adaptiveIcon: {
      backgroundColor: '#C6F432',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    permissions: [
      'ACCESS_COARSE_LOCATION',
      'ACCESS_FINE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_LOCATION',
      'POST_NOTIFICATIONS',
    ],
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-font',
    ...(ALLOW_CLEARTEXT ? [withCleartextTraffic as never] : []),
    'expo-status-bar',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#0A0C10',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: `Allow ${APP_NAME} to access your photos so you can add them to posts, messages and your profile.`,
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    'expo-sqlite',
    'expo-video',
    'expo-secure-store',
    [
      'expo-location',
      {
        locationWhenInUsePermission: LOCATION_WHEN_IN_USE,
        locationAlwaysAndWhenInUsePermission: LOCATION_ALWAYS,
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    [
      'react-native-maps',
      {
        ...(GOOGLE_MAPS_ANDROID_API_KEY ? { androidGoogleMapsApiKey: GOOGLE_MAPS_ANDROID_API_KEY } : {}),
        ...(GOOGLE_MAPS_IOS_API_KEY ? { iosGoogleMapsApiKey: GOOGLE_MAPS_IOS_API_KEY } : {}),
      },
    ],
  ],
  extra: {
    ...config.extra,
    // Presence flags only. Never put the key values here: extra ships inside the JS bundle.
    googleMaps: { android: !!GOOGLE_MAPS_ANDROID_API_KEY, ios: !!GOOGLE_MAPS_IOS_API_KEY },
  },
});
