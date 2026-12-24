import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTripRoute } from '../../hooks/queries';
import { currentCoordIfPermitted } from '../../services/realtime/locationFeed';
import { useOfflineMapStore } from '../../stores/offlineMapStore';
import { useTheme } from '../../theme';
import type { ActivityType, LatLng } from '../../types/models';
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
  const [start, setStart] = useState<LatLng | null | undefined>(undefined);

  useEffect(() => {
    if (!available) return;
    let alive = true;
    void currentCoordIfPermitted().then((c) => {
      if (alive) setStart(c ?? null);
    });
    return () => {
      alive = false;
    };
  }, [available, destination.latitude, destination.longitude]);

  const road = useTripRoute(start ?? null, destination, type);

  if (!available || start === undefined) return null;
  if (start === null) {
    return (
      <Card style={style}>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <Icon name="cloud-download-outline" size={20} color="textSecondary" />
          <Text variant="bodySm" color="textSecondary" style={{ flex: 1 }}>
            Offline maps for this trip need your current location. Start recording once to allow location, then come back here.
          </Text>
        </View>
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
  const routeKey = `trip:${start.latitude.toFixed(2)},${start.longitude.toFixed(2)}>${destination.latitude.toFixed(3)},${destination.longitude.toFixed(3)}`;
  return (
    <OfflineMapsCard
      routeKey={routeKey}
      title={`Trip to ${destinationName}`}
      route={path ?? [start, destination]}
      marginKm={path ? undefined : STRAIGHT_LINE_MARGIN_KM}
      note={path ? undefined : 'Road route unavailable right now: this saves a wide area along the straight line instead.'}
      style={style}
    />
  );
}
