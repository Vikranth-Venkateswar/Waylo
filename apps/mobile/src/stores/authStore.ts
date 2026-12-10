import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { isLiveMode } from '../config/runtime';
import { onSessionExpired, tokenStore } from '../services/http';
import { authApi } from '../services/http/auth';
import { mapAccount, mapUser, type Account, type MeDto } from '../services/http/dto';
import { ME_ID, userById } from '../services/mock';
import type { User, UserSummary } from '../types/models';
import { STORAGE_KEYS, persistStorage } from './storage';

/**
 * Session state.
 *
 *  - Demo mode: a local-only session on the bundled demo profile. No
 *    credentials are verified or stored.
 *  - Live mode: a real account. Tokens are kept in the device keystore
 *    (services/http/tokenStore); this store only holds the profile.
 */

/** Shown for the instant between sign-out and the next sign-in in live mode. */
const SIGNED_OUT_USER: User = {
  id: '',
  username: '',
  name: '',
  avatarSeed: 0,
  bio: '',
  location: '',
  cover: { id: 'cover_none', type: 'image', scene: 'mountainRoad', seed: 1, aspect: 16 / 9 },
  isCreator: false,
  isPrivate: false,
  followers: 0,
  following: 0,
  postCount: 0,
  interests: [],
  activityTotals: [],
  joinedAt: new Date(0).toISOString(),
};

const initialMe = (): User => (isLiveMode ? SIGNED_OUT_USER : userById(ME_ID));

type SignOutHook = () => Promise<void> | void;
const signOutHooks: SignOutHook[] = [];
/** Live mode: work that must reach the server before the session's tokens are revoked. Capped so sign-out is never held up. */
export function onBeforeSignOut(hook: SignOutHook) {
  signOutHooks.push(hook);
}
function runBeforeSignOut(): Promise<unknown> {
  const all = Promise.all(signOutHooks.map((h) => Promise.resolve().then(h).catch(() => undefined)));
  return Promise.race([all, new Promise((r) => setTimeout(r, 3000))]);
}

interface AuthState {
  hasOnboarded: boolean;
  isAuthenticated: boolean;
  /** The signed-in user's editable profile. */
  me: User;
  /** Live mode only: private account facts (email, verification, settings). */
  account: Account | null;
  hydrated: boolean;
  /** Live mode: false until the stored session has been checked at launch. Always true in demo mode. */
  sessionChecked: boolean;
  completeOnboarding: () => void;
  /** Demo mode sign-in (local only). */
  signIn: (user?: Partial<User>) => void;
  /** Live mode: adopt the profile returned by the API after sign-in / sign-up / refresh. */
  applyMe: (dto: MeDto, extra?: Partial<User>) => void;
  /** Live mode: verify the stored session at launch. Never throws. */
  restoreSession: () => Promise<void>;
  /** Live mode: re-fetch the profile (e.g. after verifying the email). */
  refreshMe: () => Promise<void>;
  signOut: () => void;
  updateProfile: (patch: Partial<User>) => void;
  setHydrated: () => void;
  reset: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      hasOnboarded: false,
      isAuthenticated: false,
      me: initialMe(),
      account: null,
      hydrated: false,
      sessionChecked: !isLiveMode,
      completeOnboarding: () => set({ hasOnboarded: true }),
      signIn: (user) => {
        if (isLiveMode) return; // live sign-in goes through the API (applyMe)
        set((s) => ({ isAuthenticated: true, hasOnboarded: true, me: { ...s.me, ...user, id: ME_ID } }));
      },
      applyMe: (dto, extra) =>
        set((s) => {
          const mapped = mapUser(dto);
          // Cover scenes are a choice kept on this device; a cover photo on the server wins.
          const cover = dto.cover?.uri || s.me.id !== dto.id ? mapped.cover : s.me.cover;
          return { isAuthenticated: true, hasOnboarded: true, me: { ...mapped, cover, ...extra, id: dto.id }, account: mapAccount(dto) };
        }),
      restoreSession: async () => {
        if (!isLiveMode) return;
        try {
          const tokens = await tokenStore.get();
          if (!tokens) {
            set({ isAuthenticated: false, me: SIGNED_OUT_USER, account: null });
            return;
          }
          // Tokens exist: trust the persisted profile immediately so the app opens
          // offline, then confirm with the server in the background.
          if (get().me.id) set({ isAuthenticated: true });
          const confirm = authApi
            .me()
            .then((dto) => get().applyMe(dto))
            .catch(() => undefined); // offline → keep the cached profile; a rejected session signs out via onSessionExpired
          if (!get().me.id) await confirm;
        } finally {
          set({ sessionChecked: true });
        }
      },
      refreshMe: async () => {
        if (!isLiveMode || !get().isAuthenticated) return;
        const dto = await authApi.me();
        get().applyMe(dto);
      },
      signOut: () => {
        if (isLiveMode) {
          // Hooks run first, while the access token still works (stop location sharing, forget the push token).
          void runBeforeSignOut().finally(() => authApi.logout());
          set({ isAuthenticated: false, me: SIGNED_OUT_USER, account: null });
          return;
        }
        set({ isAuthenticated: false });
      },
      updateProfile: (patch) => set((s) => ({ me: { ...s.me, ...patch, id: s.me.id } })),
      setHydrated: () => set({ hydrated: true }),
      reset: () => set({ hasOnboarded: false, isAuthenticated: false, me: initialMe(), account: null }),
    }),
    {
      name: STORAGE_KEYS.auth,
      storage: persistStorage,
      partialize: (s) => ({ hasOnboarded: s.hasOnboarded, isAuthenticated: s.isAuthenticated, me: s.me, account: s.account }),
      onRehydrateStorage: () => (state) => {
        state?.setHydrated();
        void state?.restoreSession();
      },
    },
  ),
);

// A refresh token the server no longer accepts ends the session everywhere in the app.
onSessionExpired(() => {
  useAuthStore.setState({ isAuthenticated: false, me: SIGNED_OUT_USER, account: null });
});

export const useMe = (): User => useAuthStore((s) => s.me);

/**
 * The signed-in user's id. This is the only way the app should ask "who am I":
 * a fixed demo id in demo mode, the account's UUID in live mode.
 */
export const getMyId = (): string => useAuthStore.getState().me.id;
export const useMyId = (): string => useAuthStore((s) => s.me.id);
export const isMe = (userId: string | undefined | null): boolean => !!userId && userId === useAuthStore.getState().me.id;

export const toSummary = (u: User): UserSummary => ({
  id: u.id,
  username: u.username,
  name: u.name,
  avatarSeed: u.avatarSeed,
  avatarUri: u.avatarUri,
  isVerified: u.isVerified,
});

export const getMeSummary = (): UserSummary => toSummary(useAuthStore.getState().me);
