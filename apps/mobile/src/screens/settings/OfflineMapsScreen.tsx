import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, ConfirmDialog, Icon, LoadingState, Text, formatMb } from '../../components';
import { useOfflineMapStore } from '../../stores/offlineMapStore';
import { useTheme } from '../../theme';
import { SettingsGroup, SettingsPage } from './SettingsPage';

interface RouteGroup {
  routeKey: string;
  title: string;
  sections: number;
  saved: number;
  bytes: number;
  savedAt: string;
}

/** Map areas saved on this phone, grouped by ride. */
export function OfflineMapsScreen() {
  const t = useTheme();
  const c = t.colors;
  const { available, loaded, saved, progress, refresh, removeRoute } = useOfflineMapStore();
  const [confirm, setConfirm] = useState<RouteGroup | null>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const groups = useMemo<RouteGroup[]>(() => {
    const byRoute = new Map<string, RouteGroup>();
    for (const m of saved) {
      const g = byRoute.get(m.routeKey) ?? { routeKey: m.routeKey, title: m.title, sections: m.sections, saved: 0, bytes: 0, savedAt: m.savedAt };
      const p = progress[m.id];
      if ((p?.state ?? m.state) === 'complete' || (p?.percentage ?? m.percentage) >= 100) g.saved += 1;
      g.bytes += p?.bytes ?? m.bytes;
      if (m.savedAt > g.savedAt) g.savedAt = m.savedAt;
      byRoute.set(m.routeKey, g);
    }
    return [...byRoute.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }, [saved, progress]);
  const total = groups.reduce((n, g) => n + g.bytes, 0);

  return (
    <SettingsPage title="Offline maps" subtitle={available && groups.length ? `${formatMb(total)} on this phone` : undefined}>
      {!available ? (
        <Banner tone="info" icon="information-circle-outline" title="Needs the installed app" text="Offline maps work in the installed app, not in Expo Go." />
      ) : !loaded ? (
        <LoadingState />
      ) : groups.length === 0 ? (
        <Card>
          <View style={{ alignItems: 'center', paddingVertical: 12, gap: 8 }}>
            <Icon name="cloud-download-outline" size={30} color={c.primary} />
            <Text variant="title">No saved maps yet</Text>
            <Text variant="bodySm" color="textSecondary" align="center">
              Set a destination when starting a trip, or open a group ride, and tap Download under Offline maps. The map along the route then works with no signal.
            </Text>
          </View>
        </Card>
      ) : (
        <SettingsGroup title="Saved trips and rides">
          {groups.map((g) => (
            <View key={g.routeKey} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 }}>
              <Icon name="map-outline" size={20} color={c.primary} />
              <View style={{ flex: 1 }}>
                <Text variant="bodyMedium" numberOfLines={1}>
                  {g.title}
                </Text>
                <Text variant="caption" color="textSecondary">
                  {g.saved === g.sections ? 'Complete' : `${g.saved} of ${g.sections} sections`} · {formatMb(g.bytes)}
                </Text>
              </View>
              <Button label="Delete" size="sm" variant="dangerSoft" onPress={() => setConfirm(g)} />
            </View>
          ))}
        </SettingsGroup>
      )}

      <SettingsGroup title="How it works" footer="Map data © OpenStreetMap contributors · Tiles by OpenFreeMap">
        <View style={{ padding: 14, gap: 6 }}>
          <Text variant="bodySm" color="textSecondary">
            Saved maps include roads, places and terrain along the route down to street level. Your position and the recorded route still show with no signal. Seeing other riders needs a connection.
          </Text>
          <Text variant="bodySm" color="textSecondary">
            Maps are saved for the colour theme you were using (light or dark).
          </Text>
        </View>
      </SettingsGroup>

      <ConfirmDialog
        visible={!!confirm}
        title="Delete saved maps?"
        message={confirm ? `${confirm.title} (${formatMb(confirm.bytes)}) will be removed from this phone.` : ''}
        confirmLabel="Delete"
        danger
        onConfirm={() => {
          if (confirm) void removeRoute(confirm.routeKey);
          setConfirm(null);
        }}
        onCancel={() => setConfirm(null)}
      />
    </SettingsPage>
  );
}
