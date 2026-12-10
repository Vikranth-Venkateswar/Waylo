import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE, Polyline, type Camera, type MapStyleElement } from 'react-native-maps';
import { isDemoMode } from '../../config/runtime';
import { useTheme } from '../../theme';
import type { LatLng } from '../../types/models';
import { boundsOf } from '../../utils/geo';
import { IconButton } from '../ui/Buttons';
import { SimulatedBadge } from '../ui/Controls';
import { fitKey, useMarkerParts, type MapCanvasProps, type MapMarker } from './MapCanvas';

/**
 * Google Maps implementation of the MapCanvas interface (react-native-maps,
 * PROVIDER_GOOGLE on Android and iOS). Only loaded in a development or
 * production build that was built with a Google Maps key for the platform.
 *
 * It draws what the screens pass in (routes, markers, the user's dot) and never
 * calls a Google web service itself: no request is made per GPS sample.
 */

/** Zoom used when there is a single point to show (a recording that has just started). */
const POINT_ZOOM = 16;
/** Below this span (degrees) the geometry is treated as a single point. */
const POINT_SPAN = 0.0008;
const LABEL_HEIGHT = 21;

const DARK_STYLE: MapStyleElement[] = [
  { elementType: 'geometry', stylers: [{ color: '#12161D' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8B95A7' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0A0C10' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#222A36' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#2F3A4B' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0B1E33' }] },
  { featureType: 'administrative', elementType: 'geometry', stylers: [{ color: '#2A3342' }] },
];
const LIGHT_STYLE: MapStyleElement[] = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

function CanvasMarker({ marker, onPress }: { marker: MapMarker; onPress?: (m: MapMarker) => void }) {
  const { node, label, size } = useMarkerParts(marker);
  // Custom marker views are rasterised once; re-render them only when their look changes.
  const look = `${marker.kind}|${marker.color}|${marker.label}|${marker.selected}|${marker.faded}|${marker.index}|${marker.icon}|${marker.name}`;
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setSettled(look), 400);
    return () => clearTimeout(id);
  }, [look]);
  const track = settled !== look;
  const total = size + (label ? LABEL_HEIGHT : 0);
  return (
    <Marker
      coordinate={marker.coord}
      anchor={{ x: 0.5, y: size / 2 / total }}
      tracksViewChanges={track}
      zIndex={marker.selected ? 5 : marker.kind === 'me' ? 4 : 1}
      opacity={marker.faded ? 0.6 : 1}
      tappable={!!onPress && marker.kind !== 'dot'}
      onPress={onPress && marker.kind !== 'dot' ? () => onPress(marker) : undefined}
      accessibilityLabel={marker.label ?? marker.name ?? marker.kind}
    >
      <View style={{ alignItems: 'center', minWidth: size, maxWidth: 120 }}>
        {node}
        {label}
      </View>
    </Marker>
  );
}

export function GoogleMapCanvas({
  routes = [],
  markers = [],
  fitTo,
  follow,
  followZoom = 1,
  interactive = true,
  showControls = true,
  showSimulatedBadge = true,
  onMarkerPress,
  onPress,
  padding = 44,
  style,
  radius = 0,
  bottomInset = 0,
  topInset = 0,
  children,
}: MapCanvasProps) {
  const t = useTheme();
  const c = t.colors;
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const [userMoved, setUserMoved] = useState(false);
  /** Zoom of the fitted view; follow mode zooms relative to it, like the vector canvas. */
  const fittedZoom = useRef<number | null>(null);

  const key = fitKey(fitTo, routes, markers);
  const framed = useMemo<LatLng[]>(
    () => (fitTo && fitTo.length > 0 ? fitTo : [...routes.flatMap((r) => r.coords), ...markers.map((m) => m.coord)]),
    // Refit only when the framed geometry really changes, not on every coordinate tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  const fit = useCallback(
    (animated: boolean) => {
      const view = map.current;
      if (!view || framed.length === 0) return;
      const b = boundsOf(framed);
      if (!b) return;
      const span = Math.max(b.maxLat - b.minLat, b.maxLng - b.minLng);
      if (span < POINT_SPAN) {
        fittedZoom.current = POINT_ZOOM;
        view.setCamera({ center: { latitude: (b.minLat + b.maxLat) / 2, longitude: (b.minLng + b.maxLng) / 2 }, zoom: POINT_ZOOM });
        return;
      }
      fittedZoom.current = null;
      view.fitToCoordinates(framed, { edgePadding: { top: padding, right: padding, bottom: padding, left: padding }, animated });
    },
    [framed, padding],
  );

  // Initial fit and refits (unless the user has taken control or the camera is following).
  useEffect(() => {
    if (ready && !userMoved && !follow) fit(false);
  }, [ready, userMoved, follow, fit]);

  // Follow mode: keep the point centred until the user pans.
  const followLat = follow?.latitude;
  const followLng = follow?.longitude;
  useEffect(() => {
    const view = map.current;
    if (!ready || userMoved || !view || followLat === undefined || followLng === undefined) return;
    let cancelled = false;
    (async () => {
      if (fittedZoom.current === null) {
        fit(false);
        if (fittedZoom.current === null) {
          const cam: Camera = await view.getCamera();
          fittedZoom.current = cam.zoom ?? POINT_ZOOM;
        }
      }
      if (cancelled) return;
      const zoom = Math.min(19, (fittedZoom.current ?? POINT_ZOOM) + Math.log2(Math.max(1, followZoom)));
      view.animateCamera({ center: { latitude: followLat, longitude: followLng }, zoom }, { duration: 600 });
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [ready, userMoved, followLat, followLng, followZoom, fit]);

  // A new framed geometry invalidates the remembered zoom.
  useEffect(() => {
    fittedZoom.current = null;
  }, [key]);

  const recenter = () => setUserMoved(false);

  return (
    <View style={[{ overflow: 'hidden', borderRadius: radius, backgroundColor: c.mapLand }, style]}>
      <MapView
        ref={map}
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        customMapStyle={t.dark ? DARK_STYLE : LIGHT_STYLE}
        userInterfaceStyle={t.dark ? 'dark' : 'light'}
        // Keeps the Google logo and the framed area clear of the panels that overlap the map.
        mapPadding={{ top: topInset, right: 0, bottom: bottomInset, left: 0 }}
        onMapReady={() => setReady(true)}
        onPanDrag={interactive ? () => setUserMoved(true) : undefined}
        onPress={onPress ? () => onPress() : undefined}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        showsCompass={false}
        showsMyLocationButton={false}
        showsIndoors={false}
        showsBuildings={false}
        showsTraffic={false}
        // Static previews on Android render as a lightweight bitmap.
        liteMode={Platform.OS === 'android' && !interactive}
        moveOnMarkerPress={false}
        pointerEvents={interactive || onPress ? 'auto' : 'none'}
      >
        {routes.map((r) => {
          if (r.coords.length < 2) return null;
          const w = r.width ?? 4.5;
          const casing = r.casing ?? !r.dashed;
          const alpha = Math.round(Math.max(0, Math.min(1, r.opacity ?? 1)) * 255)
            .toString(16)
            .padStart(2, '0');
          const color = r.color ?? c.mapRoute;
          return (
            <React.Fragment key={r.id}>
              {casing ? <Polyline coordinates={r.coords} strokeColor={c.mapRouteCasing} strokeWidth={w + 3.5} lineCap="round" lineJoin="round" zIndex={1} /> : null}
              <Polyline
                coordinates={r.coords}
                strokeColor={/^#[0-9a-f]{6}$/i.test(color) ? `${color}${alpha}` : color}
                strokeWidth={w}
                lineCap="round"
                lineJoin="round"
                lineDashPattern={r.dashed ? [w * 1.6, w * 2] : undefined}
                zIndex={2}
              />
            </React.Fragment>
          );
        })}
        {markers.map((m) => (
          <CanvasMarker key={m.id} marker={m} onPress={onMarkerPress} />
        ))}
      </MapView>

      {/* Real map tiles, but in demo mode the positions drawn on them are still simulated. */}
      {showSimulatedBadge && isDemoMode ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 10, bottom: 34 + bottomInset }}>
          <SimulatedBadge label="Simulated GPS" />
        </View>
      ) : null}

      {interactive && showControls && userMoved ? (
        <View style={{ position: 'absolute', right: 12, bottom: 12 + bottomInset }}>
          <IconButton icon="locate" onPress={recenter} accessibilityLabel="Recentre map" background={c.primary} color={c.onPrimary} size={42} style={t.shadow.card} />
        </View>
      ) : null}
      {children}
    </View>
  );
}
