import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isLiveMode } from '../config/runtime';
import { HttpError } from '../services/http/client';
import type { MeDto, MeSettingsDto } from '../services/http/dto';
import { usersApi, type UpdateSettingsBody } from '../services/http/users';
import { queryClient } from '../services/queryClient';
import type { NotificationType, Visibility } from '../types/models';
import { useAuthStore } from './authStore';
import { STORAGE_KEYS, persistStorage } from './storage';
import { toast } from './toastStore';

export type ThemeMode = 'system' | 'light' | 'dark';
export type LiveLocationAudience = 'group' | 'followers' | 'nobody';

export interface PrivacySettings {
  privateAccount: boolean;
  defaultActivityVisibility: Visibility;
  /** Who can see the user's live position during a group activity. */
  liveLocationAudience: LiveLocationAudience;
  /** Hide the first and last 500 m of every route (home / work privacy zone). */
  hideStartEnd: boolean;
  showActivityStatsOnProfile: boolean;
  allowMessageRequests: boolean;
  allowMentions: boolean;
}

interface SettingsState {
  themeMode: ThemeMode;
  notificationPrefs: Record<NotificationType, boolean>;
  pauseAllNotifications: boolean;
  privacy: PrivacySettings;
  blockedUserIds: string[];
  /** Simulator speed multiplier used by activity recording. */
  simRate: number;
  twoFactorEnabled: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  setNotificationPref: (type: NotificationType, enabled: boolean) => void;
  setPauseAll: (paused: boolean) => void;
  setPrivacy: (patch: Partial<PrivacySettings>) => void;
  blockUser: (id: string) => void;
  unblockUser: (id: string) => void;
  setSimRate: (rate: number) => void;
  setTwoFactor: (enabled: boolean) => void;
  reset: () => void;
}

const defaults = {
  themeMode: 'light' as ThemeMode,
  notificationPrefs: {
    follow: true,
    followRequest: true,
    like: true,
    comment: true,
    mention: true,
    message: true,
    groupInvite: true,
    joinRequest: true,
    groupUpdate: true,
    separation: true,
    emergencyDemo: true,
    activityComplete: true,
  } as Record<NotificationType, boolean>,
  pauseAllNotifications: false,
  privacy: {
    privateAccount: false,
    defaultActivityVisibility: 'public',
    liveLocationAudience: 'group',
    hideStartEnd: true,
    showActivityStatsOnProfile: true,
    allowMessageRequests: true,
    allowMentions: true,
  } as PrivacySettings,
  blockedUserIds: [] as string[],
  simRate: 20,
  twoFactorEnabled: false,
};

/* ───────── Live mode: settings the server stores and enforces ───────── */

/** The app calls the type "emergencyDemo"; the server calls it "emergency". */
const serverPrefKey = (type: NotificationType) => (type === 'emergencyDemo' ? 'emergency' : type);
/** Distance trimmed from each end of a shared route when "hide start and end" is on. */
const HIDE_ENDS_M = 500;

const failed = (e: unknown, fallback: string) =>
  toast(e instanceof HttpError && e.isNetwork ? 'No connection. Your change was not saved.' : e instanceof HttpError && e.status < 500 && e.message ? e.message : fallback, 'danger');

/** Saves to the server; the answer (the full account) becomes the new local truth. On failure `undo` runs. */
function push(call: Promise<MeDto>, undo: () => void) {
  call
    .then((dto) => useAuthStore.getState().applyMe(dto, { cover: useAuthStore.getState().me.cover }))
    .catch((e) => {
      undo();
      failed(e, 'Your change could not be saved. Try again.');
    });
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      ...defaults,
      setThemeMode: (themeMode) => set({ themeMode }),
      setNotificationPref: (type, enabled) => {
        const before = get().notificationPrefs[type];
        set((s) => ({ notificationPrefs: { ...s.notificationPrefs, [type]: enabled } }));
        if (isLiveMode) {
          push(usersApi.updateSettings({ notificationPrefs: { [serverPrefKey(type)]: enabled } }), () =>
            set((s) => ({ notificationPrefs: { ...s.notificationPrefs, [type]: before } })),
          );
        }
      },
      setPauseAll: (pauseAllNotifications) => {
        const before = get().pauseAllNotifications;
        set({ pauseAllNotifications });
        if (isLiveMode) push(usersApi.updateSettings({ pushPaused: pauseAllNotifications }), () => set({ pauseAllNotifications: before }));
      },
      setPrivacy: (patch) => {
        const before = get().privacy;
        set((s) => ({ privacy: { ...s.privacy, ...patch } }));
        if (!isLiveMode) return;
        const undo = () => set({ privacy: before });
        if (patch.privateAccount !== undefined && patch.privateAccount !== before.privateAccount) {
          push(usersApi.updateMe({ isPrivate: patch.privateAccount }), undo);
        }
        const body: UpdateSettingsBody = {};
        if (patch.defaultActivityVisibility !== undefined) body.defaultActivityVisibility = patch.defaultActivityVisibility;
        if (patch.hideStartEnd !== undefined) body.hideRouteEndsM = patch.hideStartEnd ? HIDE_ENDS_M : 0;
        if (patch.showActivityStatsOnProfile !== undefined) body.showActivityTotals = patch.showActivityStatsOnProfile;
        // Off means nobody can start a new conversation; on means people you don't follow arrive as requests.
        if (patch.allowMessageRequests !== undefined) body.allowMessagesFrom = patch.allowMessageRequests ? 'following' : 'none';
        // liveLocationAudience and allowMentions have no server setting yet: they stay on this device.
        if (Object.keys(body).length > 0) push(usersApi.updateSettings(body), undo);
      },
      blockUser: (id) => {
        if (get().blockedUserIds.includes(id)) return;
        set((s) => ({ blockedUserIds: [...s.blockedUserIds, id] }));
        if (!isLiveMode) return;
        usersApi
          .block(id)
          // Blocking removes follows both ways and hides their content everywhere: reload what is on screen.
          .then(() => void queryClient.invalidateQueries())
          .catch((e) => {
            set((s) => ({ blockedUserIds: s.blockedUserIds.filter((b) => b !== id) }));
            failed(e, 'That person could not be blocked. Try again.');
          });
      },
      unblockUser: (id) => {
        if (!get().blockedUserIds.includes(id)) return;
        set((s) => ({ blockedUserIds: s.blockedUserIds.filter((b) => b !== id) }));
        if (!isLiveMode) return;
        usersApi
          .unblock(id)
          .then(() => void queryClient.invalidateQueries())
          .catch((e) => {
            set((s) => ({ blockedUserIds: s.blockedUserIds.includes(id) ? s.blockedUserIds : [...s.blockedUserIds, id] }));
            failed(e, 'That person could not be unblocked. Try again.');
          });
      },
      setSimRate: (simRate) => set({ simRate }),
      setTwoFactor: (twoFactorEnabled) => set({ twoFactorEnabled }),
      reset: () => set({ ...defaults }),
    }),
    {
      name: STORAGE_KEYS.settings,
      storage: persistStorage,
      // v1: the app opens in light mode. Installs that saved the old dark default switch once; people can still pick dark.
      version: 1,
      migrate: (persisted, version) => {
        const state = (persisted ?? {}) as Partial<SettingsState>;
        return (version < 1 ? { ...state, themeMode: 'light' } : state) as SettingsState;
      },
    },
  ),
);

/** Live mode: adopt the settings the server holds for this account. Device-only choices are kept. */
export function applyServerSettings(settings: MeSettingsDto, isPrivate: boolean) {
  useSettingsStore.setState((s) => {
    const privacy: PrivacySettings = {
      ...s.privacy,
      privateAccount: isPrivate,
      defaultActivityVisibility: settings.defaultActivityVisibility ?? s.privacy.defaultActivityVisibility,
      hideStartEnd: settings.hideRouteEndsM === undefined ? s.privacy.hideStartEnd : settings.hideRouteEndsM > 0,
      showActivityStatsOnProfile: settings.showActivityTotals ?? s.privacy.showActivityStatsOnProfile,
      allowMessageRequests: settings.allowMessagesFrom === undefined ? s.privacy.allowMessageRequests : settings.allowMessagesFrom !== 'none',
    };
    const notificationPrefs = { ...s.notificationPrefs };
    for (const type of Object.keys(notificationPrefs) as NotificationType[]) {
      // The server only stores the types that are switched off.
      notificationPrefs[type] = settings.notificationPrefs?.[serverPrefKey(type)] !== false;
    }
    const same =
      JSON.stringify(privacy) === JSON.stringify(s.privacy) &&
      JSON.stringify(notificationPrefs) === JSON.stringify(s.notificationPrefs) &&
      (settings.pushPaused ?? s.pauseAllNotifications) === s.pauseAllNotifications;
    return same ? s : { privacy, notificationPrefs, pauseAllNotifications: settings.pushPaused ?? s.pauseAllNotifications };
  });
}
