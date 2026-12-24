import { OfflineManager, TransformRequestManager } from '@maplibre/maplibre-react-native';
import { BRAND } from '../../constants/brand';
import { MAX_TILES_PER_DOWNLOAD, TILE_HOST } from '../../services/maps/tiles';

let done = false;

/**
 * Once per app run: OpenFreeMap asks apps to send a User-Agent that identifies
 * them, and to keep each offline download within its limits. Never throws.
 */
export function ensureMapRequestsIdentified() {
  if (done) return;
  done = true;
  try {
    TransformRequestManager.addHeader({ id: 'tiles-user-agent', match: TILE_HOST, name: 'User-Agent', value: `${BRAND.name}-mobile/${BRAND.version} (MapLibre Native)` });
  } catch {
    // An older native build without this module still draws the map.
  }
  try {
    OfflineManager.setTileCountLimit(MAX_TILES_PER_DOWNLOAD + 200);
  } catch {
    // Same as above.
  }
}
