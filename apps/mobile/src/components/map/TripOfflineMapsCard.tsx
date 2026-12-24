import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTripRoute } from '../../hooks/queries';
import { approximateCoordForPlanning } from '../../services/realtime/locationFeed';
import { useOfflineMapStore } from '../../stores/offlineMapStore';
import { useTheme } from '../../theme';
import type { ActivityType, LatLng } from '../../types/models';
import { Button } from '../ui/Buttons';
import { Icon } from '../ui/Icon';
import { Card } from '../ui/Layout';
import { Text } from '../ui/Text';
import { OfflineMapsCard } from './OfflineMapsCard';

/** Without a road route the straight line can be far from the road: save a much wider strip. */
const STRAIGHT_LINE_MARGIN_KM = 15;

/**
 * Offline maps for a solo trip: from the phone's current position (read only
 * if location is already allowed, never prompting) to the chosen destination.
 * Uses the road route from the server, or a wide strip along the straight line.
 */
export function TripOfflineMapsCard({ destination, destinationName, type, style }: { destination: LatLng; destinationName: string; type: ActivityType; style?: object }) {
  const t = useTheme();
  const available = useOfflineMapStore((s) => s.available);
  const recheck = useOfflineMapStore((s) => s.recheck);
  useEffect(() => {
    recheck();
  }, [recheck]);
  /** undefined while looking; otherwise the position, or why there is none. */
  const [start, setStart] = useState<LatLng | 'denied' | 'no_fix' | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!available) return;
    let alive = true;
    void approximateCoordForPlanning().then((r) => {
      if (alive) setStart('coord' in r ? r.coord : r.reason);
    });
    return () => {
      alive = false;
    };
  }, [available, destination.latitude, destination.longitude, attempt]);

  const origin = typeof start === 'object' ? start : null;
  const road = useTripRoute(origin, destination, type);

  if (!available) return null;
  if (start === undefined) {
    return (
      <Card style={style}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <ActivityIndicator color={t.colors.primary} />
          <Text variant="bodySm" color="textSecondary">
            Finding your position for offline maps…
          </Text>
        </View>
      </Card>
    );
  }
  if (!origin) {
    return (
      <Card style={style}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Icon name="cloud-download-outline" size={20} color="textSecondary" />
          <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
            {start === 'denied'
              ? 'Offline maps for this trip need your current location. Start recording once to allow location, then come back here.'
              : 'Could not find your position yet. Make sure GPS is on (outdoors works best), then try again.'}
          </Text>
        </View>
        {start === 'no_fix' ? <Button label="Try again" size="sm" variant="outline" icon="refresh" onPress={() => setAttempt((a) => a + 1)} style={{ marginTop: 10, alignSelf: 'flex-start' }} /> : null}
      </Card>
    );
  }
  if (road.isLoading) {
    return (
      <Card style={style}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <ActivityIndicator color={t.colors.primary} />
          <Text variant="bodySm" color="textSecondary">
            Finding the road to {destinationName}…
          </Text>
        </View>
      </Card>
    );
  }

  const path = road.data && road.data.length >= 2 ? road.data : null;
  const routeKey = `trip:${origin.latitude.toFixed(2)},${origin.longitude.toFixed(2)}>${destination.latitude.toFixed(3)},${destination.longitude.toFixed(3)}`;
  return (
    <OfflineMapsCard
      routeKey={routeKey}
      title={`Trip to ${destinationName}`}
      route={path ?? [origin, destination]}
      marginKm={path ? undefined : STRAIGHT_LINE_MARGIN_KM}
      note={path ? undefined : 'Road route unavailable right now: this saves a wide area along the straight line instead.'}
      style={style}
    />
  );
}
