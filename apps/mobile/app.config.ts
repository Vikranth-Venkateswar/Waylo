import type { ConfigContext, ExpoConfig } from 'expo/config';
import fs from 'node:fs';
import path from 'node:path';
import {
  type ConfigPlugin,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
} from 'expo/config-plugins';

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

/**
 * Release builds: sign with the private upload key when the build machine has
 * one, and shrink the app with R8.
 *
 * The key never lives in the repo. A build machine sets, in its user-level
 * ~/.gradle/gradle.properties:
 *   WAYLO_UPLOAD_STORE_FILE=<path to .jks>
 *   WAYLO_UPLOAD_PASSWORD_FILE=<path to a file holding the store/key password>
 *   WAYLO_UPLOAD_KEY_ALIAS=waylo-upload
 * Without them, release builds fall back to the debug key (fine for local
 * testing, never for a store upload). EAS builds inject their own signing.
 */
const SIGNING_MARK = '// waylo:release-signing';
const PROGUARD_MARK = '# waylo:keep-rules';
const WAYLO_PROGUARD_RULES = `
${PROGUARD_MARK}
# WorkManager creates its Room database (WorkDatabase_Impl) by reflection;
# without these R8 strips it and the app crashes at launch.
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.WorkDatabase_Impl { *; }
-keep class androidx.work.** { *; }
`;
const withReleaseBuild: ConfigPlugin = (cfg) => {
  cfg = withAppBuildGradle(cfg, (c) => {
    let g = c.modResults.contents;
    if (!g.includes(SIGNING_MARK)) {
      g = g.replace(
        /signingConfigs\s*\{/,
        `signingConfigs {
        ${SIGNING_MARK}
        if (findProperty('WAYLO_UPLOAD_STORE_FILE')) {
            release {
                def uploadPassword = file(findProperty('WAYLO_UPLOAD_PASSWORD_FILE')).text.trim()
                storeFile file(findProperty('WAYLO_UPLOAD_STORE_FILE'))
                storePassword uploadPassword
                keyAlias(findProperty('WAYLO_UPLOAD_KEY_ALIAS') ?: 'waylo-upload')
                keyPassword uploadPassword
            }
        }`,
      );
      g = g.replace(
        /(release\s*\{[^}]*?)signingConfig signingConfigs\.debug/,
        `$1signingConfig(findProperty('WAYLO_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug)`,
      );
    }
    c.modResults.contents = g;
    return c;
  });
  cfg = withGradleProperties(cfg, (c) => {
    c.modResults = c.modResults.filter(
      (p) => !(p.type === 'property' && p.key === 'android.enableMinifyInReleaseBuilds'),
    );
    c.modResults.push({ type: 'property', key: 'android.enableMinifyInReleaseBuilds', value: 'true' });
    return c;
  });
  return withDangerousMod(cfg, [
    'android',
    async (c) => {
      const file = path.join(c.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro');
      const rules = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (!rules.includes(PROGUARD_MARK)) fs.writeFileSync(file, rules + WAYLO_PROGUARD_RULES);
      return c;
    },
  ]);
};

/**
 * Push notifications on Android need Firebase: put the app's google-services.json
 * (Firebase console > Project settings > Your apps > Android, package com.waylo.app)
 * at apps/mobile/google-services.json, or point GOOGLE_SERVICES_JSON at it. Without
 * the file the build has no push and never asks for notification permission.
 * This file is not a secret (it identifies the app); the server's service-account
 * key is, and only ever goes in the API's environment.
 */
const GOOGLE_SERVICES_JSON = process.env.GOOGLE_SERVICES_JSON?.trim() || './google-services.json';
const HAS_FIREBASE = fs.existsSync(path.resolve(__dirname, GOOGLE_SERVICES_JSON));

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
  backgroundColor: '#0B1530',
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
    ...(HAS_FIREBASE ? { googleServicesFile: GOOGLE_SERVICES_JSON } : {}),
    adaptiveIcon: {
      backgroundColor: '#0B1530',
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
    withReleaseBuild as never,
    ...(ALLOW_CLEARTEXT ? [withCleartextTraffic as never] : []),
    'expo-status-bar',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#0B1530',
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
    [
      'expo-notifications',
      {
        icon: './assets/notification-icon.png',
        color: '#2F7BFF',
        defaultChannel: 'default',
      },
    ],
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
    // Map renderer: MapLibre Native with OpenFreeMap tiles (no key) and offline areas.
    '@maplibre/maplibre-react-native',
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
    // Whether this build can receive pushes (src/services/push.ts). iOS needs APNs first.
    push: { android: HAS_FIREBASE, ios: false },
  },
});
