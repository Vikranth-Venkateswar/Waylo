import { create } from 'zustand';
import { isLiveMode } from '../config/runtime';
import { notificationsApi } from '../services/http/notifications';
import { queryClient } from '../services/queryClient';
import { persist } from 'zustand/middleware';
import type { AppNotification, NotificationTarget, NotificationType, UserSummary } from '../types/models';
import { uid } from '../utils/format';
import { STORAGE_KEYS, persistStorage } from './storage';

interface NotificationState {
  /** Read-state for seeded notifications. */
  readIds: Record<string, boolean>;
  /** Notifications generated on this device (activity saved, emergency demo, …). */
  local: AppNotification[];
  markRead: (id: string) => void;
  markAllRead: (ids: string[]) => void;
  push: (n: { type: NotificationType; text: string; target: NotificationTarget; actor?: UserSummary }) => void;
  /** Live mode: deletes a notification on the server. */
  remove: (id: string) => void;
  reset: () => void;
}

export const useNotificationStore = create<NotificationState>()(
  persist(
    (set) => ({
      readIds: {},
      local: [],
      markRead: (id) =>
        set((s) => ({
          readIds: { ...s.readIds, [id]: true },
          local: s.local.map((n) => (n.id === id ? { ...n, read: true } : n)),
        })),
      markAllRead: (ids) =>
        set((s) => ({
          readIds: { ...s.readIds, ...Object.fromEntries(ids.map((id) => [id, true])) },
          local: s.local.map((n) => ({ ...n, read: true })),
        })),
      push: (n) =>
        set((s) => ({
          local: [{ ...n, id: uid('ntf'), createdAt: new Date().toISOString(), read: false }, ...s.local].slice(0, 40),
        })),
      remove: () => undefined,
      reset: () => set({ readIds: {}, local: [] }),

      // Live mode: notifications are created by the server and live in the query cache; nothing is generated or kept on the device.
      ...(isLiveMode
        ? {
            markRead: (id: string) => {
              const list = queryClient.getQueryData<AppNotification[]>(['notifications']);
              if (list?.find((n) => n.id === id)?.read) return;
              queryClient.setQueryData<AppNotification[]>(['notifications'], (l) => l?.map((n) => (n.id === id ? { ...n, read: true } : n)));
              void notificationsApi.read(id).catch(() => void queryClient.invalidateQueries({ queryKey: ['notifications'] }));
            },
            markAllRead: () => {
              queryClient.setQueryData<AppNotification[]>(['notifications'], (l) => l?.map((n) => ({ ...n, read: true })));
              void notificationsApi.readAll().catch(() => void queryClient.invalidateQueries({ queryKey: ['notifications'] }));
            },
            push: () => undefined,
            remove: (id: string) => {
              queryClient.setQueryData<AppNotification[]>(['notifications'], (l) => l?.filter((n) => n.id !== id));
              void notificationsApi.remove(id).catch(() => void queryClient.invalidateQueries({ queryKey: ['notifications'] }));
            },
          }
        : {}),
    }),
    { name: STORAGE_KEYS.notification, storage: persistStorage, partialize: (s) => (isLiveMode ? {} : { readIds: s.readIds, local: s.local }) },
  ),
);
