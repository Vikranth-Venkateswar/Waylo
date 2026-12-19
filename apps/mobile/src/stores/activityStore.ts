import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  addManualStop,
  confirmPendingStop,
  createSession,
  sessionToActivity,
  tickSession,
  type RecordingSession,
  type SessionStop,
  type StartOptions,
} from '../services/sim/recording';
import { isLiveMode } from '../config/runtime';
import { activitiesApi, mapActivity } from '../services/http/activities';
import { queryClient } from '../services/queryClient';
import { tracker } from '../tracking/engine';
import { defaultActivityTitle, toProvisionalActivity, toSession } from '../tracking/session';
import type { TripDestination } from '../tracking/types';
import type { Activity, StopCategory, Visibility } from '../types/models';
import { getMeSummary, getMyId, useAuthStore } from './authStore';
import { useNotificationStore } from './notificationStore';
import { STORAGE_KEYS, persistStorage } from './storage';
import { toast } from './toastStore';

interface ActivityState {
  /** Activities created on this device (recorded sessions and locally completed group rides). */
  recorded: Activity[];
  visibilityOverrides: Record<string, Visibility>;
  deletedIds: Record<string, boolean>;
  /** The in-progress recording, if any. Not persisted. */
  session: RecordingSession | null;
  /**
   * Live mode: device id → server id for recordings made on this phone, so a
   * screen opened with the device id keeps working once the upload completes.
   */
  serverIds: Record<string, string>;
  /** Live mode: recordings the server refused (device id → reason). Their data stays on the phone. */
  syncFailures: Record<string, string>;

  /** Demo mode: starts the simulator. */
  startRecording: (opts: StartOptions) => void;
  /** Live mode: starts a real GPS recording. Location permission must already be granted. */
  startLiveRecording: (opts: Omit<StartOptions, 'routeKey' | 'simRate'>) => Promise<void>;
  /** Live mode: ends the recording and returns it as measured on the phone; the upload continues in the background. */
  finishLiveRecording: () => Promise<Activity | null>;
  /** Live mode: set, change or clear (null) the destination while recording. */
  setLiveDestination: (destination: TripDestination | null) => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  setSessionSimRate: (rate: number) => void;
  confirmStop: (name: string, category: StopCategory, note?: string) => void;
  ignoreStop: () => void;
  addStop: (name: string, category: StopCategory, note?: string) => void;
  editStop: (stopId: string, patch: Partial<Pick<SessionStop, 'name' | 'category' | 'note'>>) => void;
  removeStop: (stopId: string) => void;
  /** Ends the recording, saves it and returns the new activity (null if nothing was recorded). */
  finishRecording: () => Activity | null;
  discardRecording: () => void;

  addActivities: (activities: Activity[]) => void;
  updateActivity: (id: string, patch: Partial<Pick<Activity, 'title' | 'description' | 'visibility' | 'media'>>) => void;
  setVisibility: (id: string, visibility: Visibility) => void;
  deleteActivity: (id: string) => void;
  reset: () => void;
}

/** Server ids are UUIDs; a recording that has not been uploaded yet only has its device id, which the API does not know. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isServerId = (id: string) => UUID_RE.test(id) && !useActivityStore.getState().recorded.some((a) => a.id === id);

/** Live mode: send an edit to the server. The local change is already applied. */
function pushActivityChange(id: string, patch: Partial<Pick<Activity, 'title' | 'description' | 'visibility'>>) {
  const body = { title: patch.title, description: patch.description, visibility: patch.visibility };
  if (!isServerId(id) || Object.values(body).every((v) => v === undefined)) return;
  activitiesApi
    .update(id, body)
    .then((dto) => queryClient.setQueryData(['activity', id], mapActivity(dto)))
    .catch(() => toast('Could not save the change. Check your connection and try again.', 'danger'));
}

let timer: ReturnType<typeof setInterval> | null = null;

const stopTimer = () => {
  if (timer) clearInterval(timer);
  timer = null;
};

export const useActivityStore = create<ActivityState>()(
  persist(
    (set, get) => {
      const startTimer = () => {
        stopTimer();
        timer = setInterval(() => {
          const s = get().session;
          if (!s) return stopTimer();
          if (s.status === 'recording') set({ session: tickSession(s) });
        }, 1000);
      };
      const patchSession = (fn: (s: RecordingSession) => RecordingSession) => {
        const s = get().session;
        if (s) set({ session: fn(s) });
      };

      return {
        recorded: [],
        visibilityOverrides: {},
        deletedIds: {},
        session: null,
        serverIds: {},
        syncFailures: {},

        startRecording: (opts) => {
          if (isLiveMode) return; // real recordings start through startLiveRecording
          set({ session: createSession(opts) });
          startTimer();
        },
        startLiveRecording: async (opts) => {
          await tracker.start({
            userId: getMyId(),
            type: opts.type,
            title: opts.title?.trim() || defaultActivityTitle(opts.type),
            visibility: opts.visibility,
            groupId: opts.groupId,
            destination: opts.destination ?? null,
          });
        },
        setLiveDestination: (destination) => tracker.setDestination(destination),
        finishLiveRecording: async () => {
          const snap = await tracker.finish();
          if (!snap) return null;
          const activity = toProvisionalActivity(snap, getMeSummary());
          set((st) => ({ recorded: [activity, ...st.recorded.filter((a) => a.id !== activity.id)], session: null }));
          return activity;
        },
        pauseRecording: () => {
          if (isLiveMode) return void tracker.pause();
          patchSession((s) => ({ ...s, status: 'paused', currentSpeedKmh: 0 }));
        },
        resumeRecording: () => {
          if (isLiveMode) return void tracker.resume();
          patchSession((s) => ({ ...s, status: 'recording' }));
          if (!timer) startTimer();
        },
        setSessionSimRate: (rate) => {
          if (isLiveMode) return;
          patchSession((s) => ({ ...s, simRate: rate }));
        },
        confirmStop: (name, category, note) => {
          if (isLiveMode) return void tracker.confirmStop(name, category, note);
          patchSession((s) => confirmPendingStop(s, name, category, note));
        },
        ignoreStop: () => {
          if (isLiveMode) return void tracker.ignoreStop();
          patchSession((s) => ({ ...s, pendingStop: null }));
        },
        addStop: (name, category, note) => {
          if (isLiveMode) return void tracker.addManualStop(name, category, note);
          patchSession((s) => addManualStop(s, name, category, note));
        },
        editStop: (stopId, patch) => {
          if (isLiveMode) return void tracker.editStop(stopId, patch);
          patchSession((s) => ({ ...s, stops: s.stops.map((st) => (st.id === stopId ? { ...st, ...patch } : st)) }));
        },
        removeStop: (stopId) => {
          if (isLiveMode) return void tracker.removeStop(stopId);
          patchSession((s) => ({
            ...s,
            stops: s.stops.filter((st) => st.id !== stopId),
            activeStopId: s.activeStopId === stopId ? null : s.activeStopId,
          }));
        },
        finishRecording: () => {
          if (isLiveMode) return null; // use finishLiveRecording
          const s = get().session;
          stopTimer();
          if (!s) return null;
          const activity = sessionToActivity(s, getMeSummary());
          set((st) => ({ recorded: [activity, ...st.recorded], session: null }));
          useNotificationStore.getState().push({
            type: 'activityComplete',
            text: `Your ${s.type === 'running' ? 'run' : 'activity'} "${activity.title}" was saved. ${activity.stats.stopCount} stop${activity.stats.stopCount === 1 ? '' : 's'} recorded.`,
            target: { kind: 'activity', activityId: activity.id },
          });
          return activity;
        },
        discardRecording: () => {
          if (isLiveMode) return void tracker.discard();
          stopTimer();
          set({ session: null });
        },

        addActivities: (activities) => set((s) => ({ recorded: [...activities, ...s.recorded] })),
        updateActivity: (id, patch) => {
          if (isLiveMode) pushActivityChange(get().serverIds[id] ?? id, patch);
          set((s) => ({
            recorded: s.recorded.map((a) => (a.id === id ? { ...a, ...patch } : a)),
            visibilityOverrides: patch.visibility ? { ...s.visibilityOverrides, [id]: patch.visibility } : s.visibilityOverrides,
          }));
        },
        setVisibility: (id, visibility) => {
          if (isLiveMode) pushActivityChange(get().serverIds[id] ?? id, { visibility });
          set((s) => ({
            visibilityOverrides: { ...s.visibilityOverrides, [id]: visibility },
            recorded: s.recorded.map((a) => (a.id === id ? { ...a, visibility } : a)),
          }));
        },
        deleteActivity: (id) => {
          if (isLiveMode) {
            const realId = get().serverIds[id] ?? id;
            if (isServerId(realId)) {
              activitiesApi
                .remove(realId)
                .then(() => queryClient.invalidateQueries({ queryKey: ['activities'] }))
                .catch(() => toast('Could not delete the activity. Check your connection and try again.', 'danger'));
            }
          }
          set((s) => ({ recorded: s.recorded.filter((a) => a.id !== id), deletedIds: { ...s.deletedIds, [id]: true } }));
        },
        reset: () => {
          stopTimer();
          if (isLiveMode) void tracker.wipe();
          set({ recorded: [], visibilityOverrides: {}, deletedIds: {}, session: null, serverIds: {}, syncFailures: {} });
        },
      };
    },
    {
      name: STORAGE_KEYS.activity,
      storage: persistStorage,
      partialize: (s) => ({
        recorded: s.recorded,
        visibilityOverrides: s.visibilityOverrides,
        deletedIds: s.deletedIds,
        serverIds: s.serverIds,
        syncFailures: s.syncFailures,
      }),
    },
  ),
);

/** Apply the user's local visibility changes to an activity coming from the API. */
export function applyActivityOverrides(a: Activity, overrides: Record<string, Visibility>): Activity {
  const v = overrides[a.id];
  return v && v !== a.visibility ? { ...a, visibility: v } : a;
}

/* ───────── Live mode: connect the tracking engine ───────── */

if (isLiveMode) {
  // The engine is the source of truth for the recording in progress.
  tracker.subscribe((state) => useActivityStore.setState({ session: toSession(state) }));

  tracker.setEvents({
    // The server now has the finished activity: swap the phone's provisional copy for the processed one.
    onFinished: (clientId, serverId) => {
      useActivityStore.setState((s) => ({ serverIds: { ...s.serverIds, [clientId]: serverId } }));
      const local = useActivityStore.getState().recorded.find((a) => a.id === clientId);
      activitiesApi
        .get(serverId)
        .then(async (fetched) => {
          let dto = fetched;
          // Edits made on the summary screen while the upload was still running.
          if (local) {
            const patch = {
              title: local.title !== dto.title ? local.title : undefined,
              description: (local.description ?? '') !== (dto.description ?? '') ? (local.description ?? null) : undefined,
              visibility: local.visibility !== dto.visibility ? local.visibility : undefined,
            };
            if (Object.values(patch).some((v) => v !== undefined)) dto = await activitiesApi.update(serverId, patch);
          }
          queryClient.setQueryData(['activity', serverId], mapActivity(dto));
          useActivityStore.setState((s) => ({ recorded: s.recorded.filter((a) => a.id !== clientId) }));
        })
        .catch(() => undefined) // keep showing the provisional copy; the next open refetches
        .finally(() => {
          void queryClient.invalidateQueries({ queryKey: ['activities'] });
          void queryClient.invalidateQueries({ queryKey: ['records'] });
        });
    },
    onDiscarded: () => undefined,
    onFailed: (clientId, code) => {
      useActivityStore.setState((s) => ({ syncFailures: { ...s.syncFailures, [clientId]: code } }));
      toast('An activity could not be uploaded. It is still saved on this phone.', 'danger');
    },
  });

  // Start (and recover) when an account is signed in; stop collecting location on sign-out.
  let activeUser: string | null = null;
  const follow = () => {
    const { isAuthenticated, sessionChecked, me } = useAuthStore.getState();
    const next = isAuthenticated && sessionChecked && me.id ? me.id : null;
    if (next === activeUser) return;
    activeUser = next;
    if (next) void tracker.init(next).catch(() => undefined);
    else void tracker.handleSignOut().catch(() => undefined);
  };
  useAuthStore.subscribe(follow);
  follow();
}
