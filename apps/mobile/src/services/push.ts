/**
 * Push notifications (live mode, Android builds that ship Firebase).
 *
 * A build ships Firebase when google-services.json was present at build time
 * (see app.config.ts, extra.push). Other builds never ask for notification
 * permission and register no token; in-app notifications still arrive over
 * the realtime connection.
 *
 * - `initPush()` runs once at start-up, before the first render, so a tap that
 *   launched the app is not missed.
 * - The token is registered after sign-in by `registerDevice()` (liveSession),
 *   which calls the provider set here: it creates the channel, asks for
 *   permission once, then reads the phone's FCM token.
 * - Tapping a push opens the same screen as tapping it in the notifications
 *   list, once navigation is ready and the user is signed in.
 */
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { isLiveMode } from '../config/runtime';
import { navigationRef, openNotificationTarget } from '../navigation/notificationTarget';
import type { AppNavigation } from '../navigation/types';
import { useAuthStore } from '../stores/authStore';
import { registerPushToken, setPushTokenProvider } from './http/devices';
import { notificationsApi, targetFromPushData } from './http/notifications';
import { queryClient } from './queryClient';

/** Must match the plugin's defaultChannel in app.config.ts (pushes from the server land here). */
const CHANNEL_ID = 'default';
/** Alerts that pop up even while the app is open. */
const SAFETY_TYPES = new Set(['emergency', 'separation']);

const extraPush = (Constants.expoConfig?.extra as { push?: { android?: boolean } } | undefined)?.push;
export const pushAvailable = isLiveMode && Platform.OS === 'android' && extraPush?.android === true;

type PushData = Record<string, unknown>;
let pending: PushData | null = null;
let lastHandled: string | null = null;

function openFromPush(data: PushData) {
  if (!targetFromPushData(data)) return;
  if (!navigationRef.isReady() || !useAuthStore.getState().isAuthenticated) {
    pending = data; // opened once the app is ready (RootNavigator onReady / sign-in)
    return;
  }
  pending = null;
  const target = targetFromPushData(data)!;
  const id = typeof data.notificationId === 'string' ? data.notificationId : '';
  if (id) {
    void notificationsApi
      .read(id)
      .catch(() => undefined)
      .finally(() => void queryClient.invalidateQueries({ queryKey: ['notifications'] }));
  }
  openNotificationTarget(navigationRef as unknown as Pick<AppNavigation, 'navigate'>, target);
}

/** A push tapped before navigation was ready or before sign-in finished. */
export function flushPendingPushTap() {
  if (pending) openFromPush(pending);
}

function onResponse(r: Notifications.NotificationResponse | null | undefined) {
  if (!r || r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
  const key = r.notification.request.identifier;
  if (key && key === lastHandled) return; // the launch tap can arrive by both routes
  lastHandled = key;
  openFromPush((r.notification.request.content.data ?? {}) as PushData);
}

let started = false;
export function initPush() {
  if (!pushAvailable || started) return;
  started = true;

  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const type = (n.request.content.data as PushData | undefined)?.type;
      const urgent = typeof type === 'string' && SAFETY_TYPES.has(type);
      // While the app is open the in-app list updates live, so only safety alerts also pop up.
      return { shouldShowBanner: urgent, shouldShowList: true, shouldPlaySound: urgent, shouldSetBadge: false };
    },
  });

  Notifications.addNotificationResponseReceivedListener(onResponse);
  void Notifications.getLastNotificationResponseAsync().then(onResponse).catch(() => undefined);

  Notifications.addPushTokenListener((t) => {
    if (typeof t.data === 'string' && t.data && useAuthStore.getState().isAuthenticated) void registerPushToken({ provider: 'fcm', token: t.data });
  });

  setPushTokenProvider(async () => {
    // Android 13+ shows the permission prompt only once a channel exists.
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: 'Notifications', importance: AndroidImportance.HIGH });
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return null;
    const t = await Notifications.getDevicePushTokenAsync();
    return typeof t.data === 'string' && t.data ? { provider: 'fcm', token: t.data } : null;
  });
}
