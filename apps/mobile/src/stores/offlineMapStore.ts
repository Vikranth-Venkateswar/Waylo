import { create } from 'zustand';
import { deleteSavedMap, listSavedMaps, offlineMapsAvailable, resumeSavedMap, saveMapSection, type MapStyleKey, type SavedMap, type SaveProgress } from '../services/maps/offlineMaps';
import type { MapSection } from '../services/maps/tiles';
import { toast } from './toastStore';

/** Saved offline map areas. Screens read `saved` / `progress` and call the actions. */
interface OfflineMapState {
  available: boolean;
  loaded: boolean;
  saved: SavedMap[];
  /** Live progress by saved-map id while a download runs. */
  progress: Record<string, SaveProgress>;
  /** Sections being started, by `${routeKey}#${section}`, so a double tap cannot start two downloads. */
  starting: Record<string, boolean>;
  /** Checks again whether this build can save maps (the first check runs very early at start-up). */
  recheck: () => boolean;
  refresh: () => Promise<void>;
  saveSection: (args: { routeKey: string; title: string; section: MapSection; sections: number; style: MapStyleKey }) => Promise<void>;
  resume: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  removeRoute: (routeKey: string) => Promise<void>;
}

export const sectionKey = (routeKey: string, section: number) => `${routeKey}#${section}`;

export const useOfflineMapStore = create<OfflineMapState>((set, get) => {
  const onProgress = (id: string) => (p: SaveProgress) => {
    set((s) => ({ progress: { ...s.progress, [id]: p } }));
    if (p.state === 'complete' || p.percentage >= 100) {
      void get().refresh();
    }
  };
  const onError = (message: string) => toast(`Map download problem: ${message}`, 'danger');

  return {
    available: offlineMapsAvailable(),
    loaded: false,
    saved: [],
    progress: {},
    starting: {},

    recheck: () => {
      if (get().available) return true;
      const ok = offlineMapsAvailable();
      if (ok) set({ available: true });
      return ok;
    },

    refresh: async () => {
      if (!get().recheck()) return set({ loaded: true });
      try {
        set({ saved: await listSavedMaps(), loaded: true });
      } catch {
        set({ loaded: true });
      }
    },

    saveSection: async ({ routeKey, title, section, sections, style }) => {
      const key = sectionKey(routeKey, section.index);
      if (get().starting[key]) return;
      set((s) => ({ starting: { ...s.starting, [key]: true } }));
      try {
        let id = '';
        id = await saveMapSection({ routeKey, title, section: section.index, sections, style }, section.bounds, (p) => onProgress(id)(p), onError);
        await get().refresh();
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Could not start the map download', 'danger');
      } finally {
        set((s) => {
          const next = { ...s.starting };
          delete next[key];
          return { starting: next };
        });
      }
    },

    resume: async (id) => {
      try {
        await resumeSavedMap(id, onProgress(id), onError);
        await get().refresh();
      } catch {
        toast('Could not continue the download', 'danger');
      }
    },

    remove: async (id) => {
      try {
        await deleteSavedMap(id);
      } finally {
        set((s) => {
          const progress = { ...s.progress };
          delete progress[id];
          return { progress };
        });
        await get().refresh();
      }
    },

    removeRoute: async (routeKey) => {
      for (const m of get().saved.filter((x) => x.routeKey === routeKey)) await deleteSavedMap(m.id).catch(() => undefined);
      await get().refresh();
    },
  };
});
