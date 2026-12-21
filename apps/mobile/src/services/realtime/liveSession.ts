/**
 * Ties the realtime connection and push registration to the signed-in session
 * (live mode only). Mounted once from App.tsx.
 */
import { useEffect } from 'react';
import { isLiveMode } from '../../config/runtime';
import { onBeforeSignOut, useAuthStore } from '../../stores/authStore';
import { useGroupStore } from '../../stores/groupStore';
import { useMessageStore } from '../../stores/messageStore';
import type { AppNotification } from '../../types/models';
import { registerDevice, unregisterDevice } from '../http/devices';
import { groupsApi } from '../http/groups';
import { mapNotification, type NotificationDto } from '../http/notifications';
import { flushPendingPushTap } from '../push';
import { queryClient } from '../queryClient';
import { realtime } from './index';
import { stopLocationFeed } from './locationFeed';

const TOKEN_SYNC_MS = 20_000;
const MINE = ['groups', 'group', 'conversations', 'thread', 'notifications'];

let wired = false;
function wireOnce() {
  if (wired) return;
  wired = true;
  realtime.on('notification:new', (m: { notification: NotificationDto; unreadCount: number }) => {
    const n = mapNotification(m.notification);
    const had = queryClient.getQueryData<AppNotification[]>(['notifications']);
    if (had) queryClient.setQueryData<AppNotification[]>(['notifications'], [n, ...had.filter((x) => x.id !== n.id)]);
    else void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  });
  // Anything missed while the connection was down.
  realtime.onReady(() => void queryClient.invalidateQueries({ queryKey: ['notifications'] }));

  // Runs while the access token is still valid: stop sharing location everywhere and forget this device's push token.
  onBeforeSignOut(async () => {
    stopLocationFeed();
    const sharing = useGroupStore.getState().sharing;
    await Promise.all([
      ...Object.keys(sharing)
        .filter((id) => sharing[id])
        .map((id) => groupsApi.stopSharing(id).catch(() => undefined)),
      unregisterDevice(),
    ]);
  });
}

export function useLiveSession() {
  const signedIn = useAuthStore((s) => s.isAuthenticated && !!s.me.id);
  useEffect(() => {
    if (!isLiveMode || !signedIn) return;
    wireOnce();
    realtime.start();
    void registerDevice();
    // A push tapped while signed out opens once the signed-in screens are mounted.
    const pushTap = setTimeout(flushPendingPushTap, 400);
    const timer = setInterval(() => void realtime.syncToken(), TOKEN_SYNC_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(pushTap);
      realtime.stop();
      stopLocationFeed();
      // The next person to sign in on this phone must not see this account's rides, chats or notifications.
      useGroupStore.getState().reset();
      useMessageStore.getState().reset();
      for (const key of MINE) queryClient.removeQueries({ queryKey: [key] });
    };
  }, [signedIn]);
}
