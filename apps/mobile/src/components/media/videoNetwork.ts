import * as Network from 'expo-network';
import type { ConnectionKind } from './videoSource';

/**
 * The phone's current connection type, kept up to date in the background so a
 * video can choose its rendition the moment it mounts (without waiting for a
 * network lookup, and without reloading if the network changes mid-video).
 */
let current: ConnectionKind | undefined;
let started = false;

function start() {
  if (started) return;
  started = true;
  Network.getNetworkStateAsync()
    .then((s) => {
      current = s.type;
    })
    .catch(() => undefined);
  try {
    Network.addNetworkStateListener((s) => {
      current = s.type;
    });
  } catch {
    // Not available on this platform: stay on the cautious (smaller) rendition.
  }
}

export function currentConnection(): ConnectionKind | undefined {
  start();
  return current;
}
