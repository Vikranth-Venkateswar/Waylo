/**
 * Saved (offline) map areas, stored on the device by MapLibre Native.
 *
 * The native library is required lazily and only when this build includes it,
 * so importing this file is safe in Expo Go (everything reports "unavailable").
 * Each download is one route section the rider started themselves (see tiles.ts).
 */
import { canUseMapLibre } from '../../config/runtime';
import { MAP_STYLE, OFFLINE_MAX_ZOOM, OFFLINE_MIN_ZOOM, type Bounds } from './tiles';

type MapLibre = typeof import('@maplibre/maplibre-react-native');
let lib: MapLibre | null | undefined;
/**
 * Loaded once. Requires ./maplibreLib (an ES import of the package), never the
 * package itself: require() would load a second copy of the library and crash.
 */
function mapLibre(): MapLibre | null {
  if (lib !== undefined) return lib;
  if (!canUseMapLibre) return (lib = null);
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    lib = (require('./maplibreLib') as { default: MapLibre }).default;
  } catch (e) {
    console.warn(`Offline maps: map library did not load (${e instanceof Error ? e.message : String(e)})`);
    lib = null;
  }
  return lib;
}

export const offlineMapsAvailable = () => mapLibre() !== null;

export type MapStyleKey = keyof typeof MAP_STYLE;

export interface SavedMapMeta {
  /** Identifies the route the section belongs to, e.g. `group:<id>`. */
  routeKey: string;
  /** Shown in the saved-maps list, e.g. "Manali → Leh". */
  title: string;
  section: number;
  sections: number;
  style: MapStyleKey;
  savedAt: string;
}

export interface SavedMap extends SavedMapMeta {
  id: string;
  state: 'inactive' | 'active' | 'complete';
  /** 0..100 */
  percentage: number;
  bytes: number;
}

export interface SaveProgress {
  state: SavedMap['state'];
  percentage: number;
  bytes: number;
}

function toMeta(m: Record<string, unknown> | undefined): SavedMapMeta | null {
  if (!m || typeof m.routeKey !== 'string' || typeof m.section !== 'number') return null;
  return {
    routeKey: m.routeKey,
    title: typeof m.title === 'string' ? m.title : 'Saved map',
    section: m.section,
    sections: typeof m.sections === 'number' ? m.sections : 1,
    style: m.style === 'dark' ? 'dark' : 'light',
    savedAt: typeof m.savedAt === 'string' ? m.savedAt : '',
  };
}

export async function listSavedMaps(): Promise<SavedMap[]> {
  const ml = mapLibre();
  if (!ml) return [];
  const packs = await ml.OfflineManager.getPacks();
  const out: SavedMap[] = [];
  for (const p of packs) {
    const meta = toMeta(p.metadata);
    if (!meta) continue;
    const s = await p.status().catch(() => null);
    out.push({ ...meta, id: p.id, state: s?.state ?? 'inactive', percentage: s ? Math.min(100, s.percentage) : 0, bytes: s?.completedResourceSize ?? 0 });
  }
  return out.sort((a, b) => (a.routeKey === b.routeKey ? a.section - b.section : b.savedAt.localeCompare(a.savedAt)));
}

const progressOf = (s: { state: SavedMap['state']; percentage: number; completedResourceSize: number }): SaveProgress => ({
  state: s.state,
  percentage: Math.min(100, s.percentage),
  bytes: s.completedResourceSize,
});

/** Starts downloading one section. Resolves with the new saved map's id once the download has started. */
export async function saveMapSection(meta: Omit<SavedMapMeta, 'savedAt'>, bounds: Bounds, onProgress: (p: SaveProgress) => void, onError: (message: string) => void): Promise<string> {
  const ml = mapLibre();
  if (!ml) throw new Error('Offline maps need the full app build');
  const metadata: SavedMapMeta = { ...meta, savedAt: new Date().toISOString() };
  const pack = await ml.OfflineManager.createPack(
    { mapStyle: MAP_STYLE[meta.style], bounds, minZoom: OFFLINE_MIN_ZOOM, maxZoom: OFFLINE_MAX_ZOOM, metadata: { ...metadata } },
    (_p, s) => onProgress(progressOf(s)),
    (_p, e) => onError(e.message),
  );
  return pack.id;
}

/** Continues a download that was interrupted (app closed, connection lost). */
export async function resumeSavedMap(id: string, onProgress: (p: SaveProgress) => void, onError: (message: string) => void): Promise<void> {
  const ml = mapLibre();
  if (!ml) return;
  const pack = await ml.OfflineManager.getPack(id);
  await ml.OfflineManager.addListener(id, (_p, s) => onProgress(progressOf(s)), (_p, e) => onError(e.message));
  await pack.resume();
}

export async function deleteSavedMap(id: string): Promise<void> {
  const ml = mapLibre();
  if (!ml) return;
  ml.OfflineManager.removeListener(id);
  await ml.OfflineManager.deletePack(id);
}
