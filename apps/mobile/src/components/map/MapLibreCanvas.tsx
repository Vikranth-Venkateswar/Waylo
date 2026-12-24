import { Camera, GeoJSONSource, Layer, Map, Marker, type CameraRef, type MapRef } from '@maplibre/maplibre-react-native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { isDemoMode } from '../../config/runtime';
import { MAP_STYLE } from '../../services/maps/tiles';
import { useTheme } from '../../theme';
import type { LatLng } from '../../types/models';
import { boundsOf } from '../../utils/geo';
import { IconButton } from '../ui/Buttons';
import { SimulatedBadge } from '../ui/Controls';
import { fitKey, useMarkerParts, type MapCanvasProps, type MapMarker, type MapRoute } from './MapCanvas';
import { ensureMapRequestsIdentified } from './mapSetup';

/**
 * MapLibre implementation of the MapCanvas interface: OpenFreeMap vector tiles
 * (OpenStreetMap data, no API key), with areas the rider saved for offline use
 * served from the device. Loaded only in builds that include the native module.
 *
 * It draws what the screens pass in and makes no request per GPS sample; the
 * only network traffic is map tiles, which MapLibre caches.
 */

const POINT_ZOOM = 16;
const POINT_SPAN = 0.0008;

function routeShape(r: MapRoute): GeoJSON.Feature<GeoJSON.LineString> {
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.coords.map((p) => [p.longitude, p.latitude]) } };
}

function CanvasMarker({ marker, onPress }: { marker: MapMarker; onPress?: (m: MapMarker) => void }) {
  const { node, label, size } = useMarkerParts(marker);
  const pressable = !!onPress && marker.kind !== 'dot';
  return (
    <Marker
      id={marker.id}
      lngLat={[marker.coord.longitude, marker.coord.latitude]}
      // The marker's centre (not the label under it) sits on the coordinate.
      anchor="top"
      offset={[0, -size / 2]}
      onPress={pressable ? () => onPress(marker) : undefined}
      accessibilityLabel={marker.label ?? marker.name ?? marker.kind}
    >
      <View pointerEvents={pressable ? 'auto' : 'none'} style={{ alignItems: 'center', minWidth: size, maxWidth: 120, opacity: marker.faded ? 0.6 : 1 }}>
        {node}
        {label}
      </View>
    </Marker>
  );
}

/** Later markers draw on top: selected, then "me", above everyone else. */
const markerOrder = (m: MapMarker) => (m.selected ? 2 : m.kind === 'me' ? 1 : 0);

export function MapLibreCanvas({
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
  const map = useRef<MapRef>(null);
  const camera = useRef<CameraRef>(null);
  const [ready, setReady] = useState(false);
  const [userMoved, setUserMoved] = useState(false);
  const fittedZoom = useRef<number | null>(null);

  useEffect(() => {
    ensureMapRequestsIdentified();
  }, []);

  const key = fitKey(fitTo, routes, markers);
  const framed = useMemo<LatLng[]>(
    () => (fitTo && fitTo.length > 0 ? fitTo : [...routes.flatMap((r) => r.coords), ...markers.map((m) => m.coord)]),
    // Refit only when the framed geometry really changes, not on every coordinate tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  const edge = useMemo(() => ({ top: padding + topInset, right: padding, bottom: padding + bottomInset, left: padding }), [padding, topInset, bottomInset]);

  /** Frames the geometry. Returns the zoom when it is known straight away (a single point). */
  const fit = useCallback(
    (duration: number) => {
      const cam = camera.current;
      const b = framed.length ? boundsOf(framed) : null;
      if (!cam || !b) return;
      const span = Math.max(b.maxLat - b.minLat, b.maxLng - b.minLng);
      if (span < POINT_SPAN) {
        fittedZoom.current = POINT_ZOOM;
        cam.jumpTo({ center: [(b.minLng + b.maxLng) / 2, (b.minLat + b.maxLat) / 2], zoom: POINT_ZOOM, padding: edge });
        return;
      }
      fittedZoom.current = null;
      cam.fitBounds([b.minLng, b.minLat, b.maxLng, b.maxLat], { padding: edge, duration });
    },
    [framed, edge],
  );

  useEffect(() => {
    if (ready && !userMoved && !follow) fit(0);
  }, [ready, userMoved, follow, fit]);

  // Follow mode: keep the point centred until the user pans.
  const followLat = follow?.latitude;
  const followLng = follow?.longitude;
  useEffect(() => {
    const cam = camera.current;
    if (!ready || userMoved || !cam || followLat === undefined || followLng === undefined) return;
    let cancelled = false;
    (async () => {
      if (fittedZoom.current === null) {
        fit(0);
        if (fittedZoom.current === null) fittedZoom.current = (await map.current?.getZoom()) ?? POINT_ZOOM;
      }
      if (cancelled) return;
      const zoom = Math.min(19, (fittedZoom.current ?? POINT_ZOOM) + Math.log2(Math.max(1, followZoom)));
      cam.easeTo({ center: [followLng, followLat], zoom, padding: edge, duration: 600 });
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [ready, userMoved, followLat, followLng, followZoom, fit, edge]);

  useEffect(() => {
    fittedZoom.current = null;
  }, [key]);

  const sorted = useMemo(() => [...markers].sort((a, b) => markerOrder(a) - markerOrder(b)), [markers]);

  return (
    <View style={[{ overflow: 'hidden', borderRadius: radius, backgroundColor: c.mapLand }, style]} pointerEvents={interactive || onPress ? 'auto' : 'none'}>
      <Map
        ref={map}
        style={{ flex: 1 }}
        mapStyle={t.dark ? MAP_STYLE.dark : MAP_STYLE.light}
        // A texture view clips to rounded corners and scrolls smoothly inside lists.
        androidView={radius > 0 || !interactive ? 'texture' : 'surface'}
        dragPan={interactive}
        touchZoom={interactive}
        doubleTapZoom={interactive}
        doubleTapHoldZoom={interactive}
        touchRotate={false}
        touchPitch={false}
        compass={false}
        scaleBar={false}
        logo={false}
        // OpenStreetMap / OpenFreeMap credit: required by the data licence.
        attribution
        attributionPosition={{ bottom: 6 + bottomInset, right: 6 }}
        onDidFinishLoadingMap={() => setReady(true)}
        onRegionWillChange={(e) => {
          if (interactive && e.nativeEvent.userInteraction) setUserMoved(true);
        }}
        onPress={onPress ? () => onPress() : undefined}
      >
        <Camera ref={camera} />
        {routes.map((r) => {
          if (r.coords.length < 2) return null;
          const w = r.width ?? 4.5;
          const casing = r.casing ?? !r.dashed;
          const opacity = Math.max(0, Math.min(1, r.opacity ?? 1));
          return (
            <GeoJSONSource key={r.id} id={`route-${r.id}`} data={routeShape(r)}>
              {casing ? (
                <Layer
                  type="line"
                  id={`route-${r.id}-casing`}
                  layout={{ 'line-cap': 'round', 'line-join': 'round' }}
                  paint={{ 'line-color': c.mapRouteCasing, 'line-width': w + 3.5, 'line-opacity': opacity }}
                />
              ) : null}
              <Layer
                type="line"
                id={`route-${r.id}-line`}
                layout={{ 'line-cap': r.dashed ? 'butt' : 'round', 'line-join': 'round' }}
                paint={{ 'line-color': r.color ?? c.mapRoute, 'line-width': w, 'line-opacity': opacity, ...(r.dashed ? { 'line-dasharray': [1.6, 2] } : {}) }}
              />
            </GeoJSONSource>
          );
        })}
        {sorted.map((m) => (
          <CanvasMarker key={m.id} marker={m} onPress={onMarkerPress} />
        ))}
      </Map>

      {/* Real map tiles, but in demo mode the positions drawn on them are still simulated. */}
      {showSimulatedBadge && isDemoMode ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 10, bottom: 34 + bottomInset }}>
          <SimulatedBadge label="Simulated GPS" />
        </View>
      ) : null}

      {interactive && showControls && userMoved ? (
        <View style={{ position: 'absolute', right: 12, bottom: 34 + bottomInset }}>
          <IconButton icon="locate" onPress={() => setUserMoved(false)} accessibilityLabel="Recentre map" background={c.primary} color={c.onPrimary} size={42} style={t.shadow.card} />
        </View>
      ) : null}
      {children}
    </View>
  );
}
