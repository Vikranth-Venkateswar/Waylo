import React, { useEffect, useMemo } from 'react';
import { View } from 'react-native';
import { MAX_TILES_PER_DOWNLOAD, ROUTE_MARGIN_KM, splitRouteIntoSections, thinRoute } from '../../services/maps/tiles';
import { sectionKey, useOfflineMapStore } from '../../stores/offlineMapStore';
import { useTheme } from '../../theme';
import type { LatLng } from '../../types/models';
import { Button } from '../ui/Buttons';
import { ProgressBar } from '../ui/Controls';
import { Icon } from '../ui/Icon';
import { Card } from '../ui/Layout';
import { Text } from '../ui/Text';

export const formatMb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * "Save maps for offline use" for one route. The route is split into sections
 * that each fit one download; the rider starts each section themselves (a
 * condition of the free map service). Renders nothing in builds without
 * MapLibre (Expo Go).
 */
export function OfflineMapsCard({
  routeKey,
  title,
  route,
  marginKm = ROUTE_MARGIN_KM,
  note,
  style,
}: {
  routeKey: string;
  title: string;
  route: LatLng[];
  /** Area saved on each side of the route. */
  marginKm?: number;
  /** Extra line under the heading (e.g. "approximate area"). */
  note?: string;
  style?: object;
}) {
  const t = useTheme();
  const c = t.colors;
  const { available, saved, progress, starting, refresh, saveSection, resume, removeRoute } = useOfflineMapStore();
  const sections = useMemo(() => (route.length >= 2 ? splitRouteIntoSections(thinRoute(route), MAX_TILES_PER_DOWNLOAD, marginKm) : []), [route, marginKm]);

  useEffect(() => {
    void refresh(); // also re-checks availability
  }, [refresh]);

  if (!available || sections.length === 0) return null;

  const mine = saved.filter((m) => m.routeKey === routeKey && m.sections === sections.length);
  const done = mine.filter((m) => (progress[m.id]?.state ?? m.state) === 'complete' || (progress[m.id]?.percentage ?? m.percentage) >= 100).length;
  const totalBytes = mine.reduce((n, m) => n + (progress[m.id]?.bytes ?? m.bytes), 0);
  const styleKey = t.dark ? 'dark' : 'light';

  return (
    <Card style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft }}>
          <Icon name="cloud-download-outline" size={20} color={c.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="title">Offline maps</Text>
          <Text variant="caption" color="textSecondary">
            {done === sections.length ? `Saved on this phone · ${formatMb(totalBytes)}` : `Save the map along this route before you lose signal. ${sections.length === 1 ? 'One download' : `${sections.length} downloads, up to 50 MB each`}, best on Wi-Fi.`}
          </Text>
          {note ? (
            <Text variant="caption" color="warning" style={{ marginTop: 2 }}>
              {note}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={{ marginTop: 12, gap: 10 }}>
        {sections.map((s) => {
          const m = mine.find((x) => x.section === s.index);
          const p = m ? (progress[m.id] ?? { state: m.state, percentage: m.percentage, bytes: m.bytes }) : null;
          const complete = !!p && (p.state === 'complete' || p.percentage >= 100);
          const running = !!p && !complete && p.state === 'active';
          const label = sections.length === 1 ? 'Whole route' : `Section ${s.index} of ${sections.length}`;
          return (
            <View key={s.index} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text variant="bodyMedium">{label}</Text>
                  <Text variant="caption" color="textSecondary">
                    {complete ? `Saved · ${formatMb(p.bytes)}${m && m.style !== styleKey ? ` · ${m.style} map` : ''}` : running ? `Downloading · ${Math.floor(p.percentage)}%` : p ? `Paused at ${Math.floor(p.percentage)}%` : `${s.tiles.toLocaleString('en-IN')} map tiles`}
                  </Text>
                </View>
                {complete ? (
                  <Icon name="checkmark-circle" size={22} color={c.success} />
                ) : running ? null : m ? (
                  <Button label="Continue" size="sm" variant="outline" onPress={() => void resume(m.id)} />
                ) : (
                  <Button
                    label="Download"
                    icon="download-outline"
                    size="sm"
                    variant="outline"
                    loading={!!starting[sectionKey(routeKey, s.index)]}
                    onPress={() => void saveSection({ routeKey, title, section: s, sections: sections.length, style: styleKey })}
                  />
                )}
              </View>
              {running ? <ProgressBar progress={p.percentage / 100} /> : null}
            </View>
          );
        })}
      </View>

      {mine.length > 0 ? (
        <Button label="Delete saved maps for this ride" variant="ghost" size="sm" style={{ marginTop: 10, alignSelf: 'flex-start' }} onPress={() => void removeRoute(routeKey)} />
      ) : null}
    </Card>
  );
}
