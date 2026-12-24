import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path, Polygon, Polyline, Rect } from 'react-native-svg';
import { canUseGoogleMaps, canUseMapLibre, isLiveMode } from '../../config/runtime';
import { EAST_COAST, HIGHWAYS, PLACES, WEST_COAST } from '../../services/mock';
import { useTheme } from '../../theme';
import type { LatLng } from '../../types/models';
import { boundsOf, hash2 } from '../../utils/geo';
import { initialsOf } from '../../utils/format';
import { IconButton, PressableScale } from '../ui/Buttons';
import { SimulatedBadge } from '../ui/Controls';
import { Icon, MciIcon, type MciName } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * Reusable map surface.
 *
 * Screens only use this interface; the renderer behind it is chosen once per
 * build (see "Provider selection" at the end of this file).
 */

export interface MapRoute {
  id: string;
  coords: LatLng[];
  color?: string;
  width?: number;
  dashed?: boolean;
  opacity?: number;
  /** Draw a contrasting outline under the line (default true for solid lines). */
  casing?: boolean;
}

export type MapMarkerKind = 'start' | 'end' | 'stop' | 'checkpoint' | 'participant' | 'me' | 'alert' | 'dot';

export interface MapMarker {
  id: string;
  coord: LatLng;
  kind: MapMarkerKind;
  /** Small text label rendered under the marker. */
  label?: string;
  color?: string;
  /** For `participant`: the name used to derive initials. */
  name?: string;
  /** For `stop`: MaterialCommunityIcons glyph. */
  icon?: MciName;
  selected?: boolean;
  /** Dim the marker (e.g. offline participant). */
  faded?: boolean;
  /** Number shown inside a `stop` / `checkpoint` marker instead of an icon. */
  index?: number;
}

export interface MapCanvasProps {
  routes?: MapRoute[];
  markers?: MapMarker[];
  /** Coordinates the camera should frame. Defaults to all routes and markers. */
  fitTo?: LatLng[];
  /** When set, the camera keeps this point centred until the user pans. */
  follow?: LatLng | null;
  /** Zoom multiplier applied while following (1 = fitted view). */
  followZoom?: number;
  interactive?: boolean;
  showControls?: boolean;
  /** Show the map badge (default true): "simulated GPS" in demo mode, "demo basemap" on the vector canvas in live mode. */
  showSimulatedBadge?: boolean;
  onMarkerPress?: (marker: MapMarker) => void;
  onPress?: () => void;
  padding?: number;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** Extra bottom offset for controls when a panel overlaps the map. */
  bottomInset?: number;
  topInset?: number;
  children?: React.ReactNode;
}

interface Camera {
  lat: number;
  lng: number;
  /** Pixels per degree of latitude. */
  scale: number;
}

const MIN_SCALE = 18;
const MAX_SCALE = 90000;

function niceStep(span: number): number {
  const raw = span / 7;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / pow;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * pow;
}

/**
 * The app-wide map. Screens only ever use this component and its props.
 *
 *  - MapLibre with OpenFreeMap tiles (and saved offline areas) when the build
 *    includes its native module: development and production builds.
 *  - Google Maps (react-native-maps) in an older build that has a Google Maps
 *    key but not MapLibre.
 *  - Otherwise (Expo Go) the built-in vector canvas below, labelled as a demo basemap.
 *
 * Recording GPS never depends on which renderer is active.
 */
export function MapCanvas(props: MapCanvasProps) {
  const Native = MapLibreCanvasImpl ?? GoogleCanvas;
  return Native ? <Native {...props} /> : <VectorMapCanvas {...props} />;
}

function VectorMapCanvas({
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
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [camera, setCamera] = useState<Camera | null>(null);
  const [userMoved, setUserMoved] = useState(false);
  const cameraRef = useRef<Camera | null>(null);
  useLayoutEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize((s) => (Math.abs(s.w - width) > 1 || Math.abs(s.h - height) > 1 ? { w: width, h: height } : s));
  }, []);

  /** Camera that frames the requested coordinates. */
  const frameKey = fitKey(fitTo, routes, markers);
  const fitted = useMemo<Camera | null>(() => {
    if (size.w === 0 || size.h === 0) return null;
    const pts = fitTo && fitTo.length > 0 ? fitTo : [...routes.flatMap((r) => r.coords), ...markers.map((m) => m.coord)];
    const b = boundsOf(pts);
    if (!b) return { lat: 12.2, lng: 78.9, scale: 70 };
    const lat = (b.minLat + b.maxLat) / 2;
    const lng = (b.minLng + b.maxLng) / 2;
    const cos = Math.cos((lat * Math.PI) / 180);
    const dLat = Math.max(0.004, b.maxLat - b.minLat);
    const dLng = Math.max(0.004, b.maxLng - b.minLng);
    const availW = Math.max(40, size.w - padding * 2);
    const availH = Math.max(40, size.h - padding * 2 - bottomInset - topInset);
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(availW / (dLng * cos), availH / dLat)));
    // Shift the centre so the framed area sits in the unobstructed part of the map.
    const shiftPx = (bottomInset - topInset) / 2;
    return { lat: lat - shiftPx / scale, lng, scale };
    // Refit only when the framed geometry changes size, not on every coordinate tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h, padding, bottomInset, topInset, frameKey]);

  // Initial fit and refits (unless the user has taken control).
  // Camera moves follow outside inputs (fit changes, follow position); kept as effects on purpose.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (fitted && !userMoved && !follow) setCamera(fitted);
  }, [fitted, userMoved, follow]);

  // Follow mode.
  useEffect(() => {
    if (!follow || userMoved || !fitted) return;
    const scale = Math.min(MAX_SCALE, fitted.scale * followZoom);
    const shiftPx = (bottomInset - topInset) / 2;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCamera({ lat: follow.latitude - shiftPx / scale, lng: follow.longitude, scale });
  }, [follow?.latitude, follow?.longitude, followZoom, userMoved, fitted, bottomInset, topInset, follow]);

  const start = useRef<Camera | null>(null);
  const pan = useMemo(
    () =>
      // The handlers read refs only when a gesture event fires, never during render.
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => interactive && (Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6),
        onPanResponderGrant: () => {
          start.current = cameraRef.current;
        },
        onPanResponderMove: (_, g) => {
          const s = start.current;
          if (!s) return;
          const cos = Math.cos((s.lat * Math.PI) / 180);
          setUserMoved(true);
          setCamera({ ...s, lat: s.lat + g.dy / s.scale, lng: s.lng - g.dx / (s.scale * cos) });
        },
        onPanResponderTerminationRequest: () => true,
      }),
    [interactive],
  );

  const zoom = (factor: number) => {
    setUserMoved(true);
    setCamera((cam) => (cam ? { ...cam, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, cam.scale * factor)) } : cam));
  };
  const recenter = () => setUserMoved(false);

  const view = camera;
  const cos = view ? Math.cos((view.lat * Math.PI) / 180) : 1;
  const project = useCallback(
    (p: LatLng): [number, number] => {
      if (!view) return [0, 0];
      return [(p.longitude - view.lng) * cos * view.scale + size.w / 2, (view.lat - p.latitude) * view.scale + size.h / 2];
    },
    [view, cos, size.w, size.h],
  );
  const toPoints = useCallback((coords: LatLng[]) => coords.map((p) => project(p).map((n) => n.toFixed(1)).join(',')).join(' '), [project]);

  const base = useMemo(() => {
    if (!view || size.w === 0) return null;
    const halfLat = size.h / 2 / view.scale;
    const halfLng = size.w / 2 / (view.scale * cos);
    const minLat = view.lat - halfLat;
    const maxLat = view.lat + halfLat;
    const minLng = view.lng - halfLng;
    const maxLng = view.lng + halfLng;
    const span = Math.max(maxLat - minLat, maxLng - minLng);

    // Procedural minor road grid, anchored to absolute coordinates so it stays put while panning.
    const step = niceStep(span);
    const lines: string[] = [];
    const jitter = step * 0.2;
    const sub = step / 2;
    for (let i = Math.floor(minLat / step) - 1; i <= Math.ceil(maxLat / step) + 1; i++) {
      const pts: LatLng[] = [];
      for (let j = Math.floor(minLng / sub) - 1; j <= Math.ceil(maxLng / sub) + 1; j++) {
        pts.push({ latitude: i * step + (hash2(i * 3 + 11, j) - 0.5) * jitter * 2, longitude: j * sub });
      }
      lines.push(toPoints(pts));
    }
    for (let j = Math.floor(minLng / step) - 1; j <= Math.ceil(maxLng / step) + 1; j++) {
      const pts: LatLng[] = [];
      for (let i = Math.floor(minLat / sub) - 1; i <= Math.ceil(maxLat / sub) + 1; i++) {
        pts.push({ latitude: i * sub, longitude: j * step + (hash2(j * 5 + 7, i) - 0.5) * jitter * 2 });
      }
      lines.push(toPoints(pts));
    }

    // Sea polygons: coastline closed far out to sea.
    const east = toPoints([...EAST_COAST, { latitude: 8.08, longitude: 84 }, { latitude: 15.5, longitude: 84 }]);
    const west = toPoints([...WEST_COAST, { latitude: 15.5, longitude: 71 }, { latitude: 8.08, longitude: 71 }]);
    const south = toPoints([
      { latitude: 8.08, longitude: 71 },
      { latitude: 8.08, longitude: 84 },
      { latitude: 5, longitude: 84 },
      { latitude: 5, longitude: 71 },
    ]);
    const highways = HIGHWAYS.map(toPoints);

    const maxRank = span > 4.5 ? 1 : span > 0.9 ? 2 : 3;
    const places = PLACES.filter(
      (p) => p.rank <= maxRank && p.latitude > minLat && p.latitude < maxLat && p.longitude > minLng && p.longitude < maxLng,
    ).map((p) => ({ ...p, xy: project(p) }));
    return { lines, east, west, south, highways, places };
  }, [view, cos, size.w, size.h, toPoints, project]);

  const body =
    view && base ? (
      <>
        <Svg width={size.w} height={size.h} style={{ position: 'absolute' }}>
          <Rect x={0} y={0} width={size.w} height={size.h} fill={c.mapLand} />
          <Polygon points={base.east} fill={c.mapWater} />
          <Polygon points={base.west} fill={c.mapWater} />
          <Polygon points={base.south} fill={c.mapWater} />
          {base.lines.map((pts, i) => (
            <Polyline key={`g${i}`} points={pts} stroke={c.mapRoad} strokeWidth={i % 3 === 0 ? 2.2 : 1.2} fill="none" strokeLinejoin="round" />
          ))}
          {base.highways.map((pts, i) => (
            <Polyline key={`h${i}`} points={pts} stroke={c.mapRoadMajor} strokeWidth={3.2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {routes.map((r) => {
            if (r.coords.length < 2) return null;
            const pts = toPoints(r.coords);
            const w = r.width ?? 4.5;
            const casing = r.casing ?? !r.dashed;
            return (
              <React.Fragment key={r.id}>
                {casing ? (
                  <Polyline points={pts} stroke={c.mapRouteCasing} strokeWidth={w + 3.5} fill="none" strokeLinejoin="round" strokeLinecap="round" opacity={(r.opacity ?? 1) * 0.9} />
                ) : null}
                <Polyline
                  points={pts}
                  stroke={r.color ?? c.mapRoute}
                  strokeWidth={w}
                  fill="none"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={r.dashed ? `${w * 1.6} ${w * 2}` : undefined}
                  opacity={r.opacity ?? 1}
                />
              </React.Fragment>
            );
          })}
        </Svg>

        {base.places.map((p) => (
          <View key={p.name} pointerEvents="none" style={{ position: 'absolute', left: p.xy[0] - 60, top: p.xy[1] - 7, width: 120, alignItems: 'center' }}>
            <Text
              numberOfLines={1}
              style={{ fontFamily: p.rank === 1 ? t.fonts.bodySemi : t.fonts.bodyMedium, fontSize: p.rank === 1 ? 11.5 : 10, color: c.mapLabel, letterSpacing: 0.2 }}
            >
              {p.name}
            </Text>
          </View>
        ))}

        {markers.map((m) => {
          const [x, y] = project(m.coord);
          if (x < -40 || y < -40 || x > size.w + 40 || y > size.h + 40) return null;
          return <MarkerView key={m.id} marker={m} x={x} y={y} onPress={onMarkerPress} />;
        })}
      </>
    ) : null;

  return (
    <View
      onLayout={onLayout}
      style={[{ overflow: 'hidden', borderRadius: radius, backgroundColor: c.mapLand }, style]}
      {...(interactive ? pan.panHandlers : {})}
    >
      {onPress && !interactive ? (
        <PressableScale onPress={onPress} scaleTo={1} accessibilityLabel="Open map" style={{ width: size.w || '100%', height: size.h || '100%' }}>
          {body}
        </PressableScale>
      ) : (
        body
      )}

      {showSimulatedBadge ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 10, bottom: 10 + bottomInset }}>
          <SimulatedBadge label={isLiveMode ? 'Demo basemap · not a real map' : 'Demo map · simulated GPS'} />
        </View>
      ) : null}

      {interactive && showControls ? (
        <View style={{ position: 'absolute', right: 12, bottom: 12 + bottomInset, gap: 8 }}>
          {userMoved ? (
            <IconButton icon="locate" onPress={recenter} accessibilityLabel="Recentre map" background={c.primary} color={c.onPrimary} size={42} style={t.shadow.card} />
          ) : null}
          <View style={[{ borderRadius: 21, backgroundColor: c.elevated, borderWidth: 1, borderColor: c.border }, t.shadow.card]}>
            <IconButton icon="add" onPress={() => zoom(1.6)} accessibilityLabel="Zoom in" size={42} />
            <View style={{ height: 1, backgroundColor: c.border, marginHorizontal: 8 }} />
            <IconButton icon="remove" onPress={() => zoom(1 / 1.6)} accessibilityLabel="Zoom out" size={42} />
          </View>
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Cheap signature of the framed geometry so the camera refits only when it really changes. */
export function fitKey(fitTo: LatLng[] | undefined, routes: MapRoute[], markers: MapMarker[]): string {
  if (fitTo && fitTo.length > 0) {
    const b = boundsOf(fitTo);
    return b ? `f${b.minLat.toFixed(3)}${b.maxLat.toFixed(3)}${b.minLng.toFixed(3)}${b.maxLng.toFixed(3)}` : 'f';
  }
  return `r${routes.map((r) => `${r.id}:${r.coords.length > 0 ? Math.round(r.coords.length / 20) : 0}`).join('|')}m${markers.length}`;
}

const MARKER_COLORS = { start: '#2ED47A', end: '#FF4D5E', checkpoint: '#4C8DFF', alert: '#FF4D5E' } as const;

/** The marker artwork shared by both renderers: the glyph, its optional label and the glyph size. */
export function useMarkerParts(m: MapMarker): { node: React.ReactNode; label: React.ReactNode; size: number } {
  const t = useTheme();
  const c = t.colors;
  let size = 26;
  let node: React.ReactNode;

  if (m.kind === 'dot') {
    size = 10;
    node = <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: m.color ?? c.textMuted, borderWidth: 2, borderColor: c.mapRouteCasing }} />;
  } else if (m.kind === 'me') {
    size = 30;
    node = (
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: (m.color ?? c.info) + '40', alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: m.color ?? c.info, borderWidth: 3, borderColor: '#FFFFFF' }} />
      </View>
    );
  } else if (m.kind === 'participant') {
    size = m.selected ? 40 : 34;
    const ringColor = m.color ?? c.info;
    node = (
      <View
        style={[
          { width: size, height: size, borderRadius: size / 2, backgroundColor: c.elevated, borderWidth: 3, borderColor: ringColor, alignItems: 'center', justifyContent: 'center', opacity: m.faded ? 0.55 : 1 },
          t.shadow.card,
        ]}
      >
        <Text style={{ fontFamily: t.fonts.displaySemi, fontSize: size * 0.34, color: c.text }}>{initialsOf(m.name ?? '?')}</Text>
      </View>
    );
  } else if (m.kind === 'alert') {
    size = 34;
    node = (
      <View style={[{ width: 34, height: 34, borderRadius: 17, backgroundColor: MARKER_COLORS.alert, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFFFFF' }, t.shadow.card]}>
        <Icon name="warning" size={16} color="#FFFFFF" />
      </View>
    );
  } else if (m.kind === 'start' || m.kind === 'end') {
    size = 26;
    node = (
      <View style={[{ width: 26, height: 26, borderRadius: 13, backgroundColor: MARKER_COLORS[m.kind], alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFFFFF' }, t.shadow.card]}>
        <Icon name={m.kind === 'start' ? 'play' : 'flag'} size={11} color="#FFFFFF" />
      </View>
    );
  } else {
    // stop / checkpoint
    size = m.selected ? 34 : 28;
    const bg = m.color ?? (m.kind === 'checkpoint' ? MARKER_COLORS.checkpoint : '#FF7A3D');
    node = (
      <View
        style={[
          { width: size, height: size, borderRadius: m.kind === 'checkpoint' ? 9 : size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFFFFF' },
          t.shadow.card,
        ]}
      >
        {m.index !== undefined ? (
          <Text style={{ fontFamily: t.fonts.displaySemi, fontSize: 12, color: '#FFFFFF' }}>{m.index}</Text>
        ) : m.icon ? (
          <MciIcon name={m.icon} size={size * 0.5} color="#FFFFFF" />
        ) : (
          <Icon name={m.kind === 'checkpoint' ? 'flag-outline' : 'pause'} size={12} color="#FFFFFF" />
        )}
      </View>
    );
  }

  const label = m.label ? (
    <View style={{ marginTop: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: c.scrim, maxWidth: 120 }}>
      <Text numberOfLines={1} style={{ fontFamily: t.fonts.bodySemi, fontSize: 10.5, color: c.text }}>
        {m.label}
      </Text>
    </View>
  ) : null;
  return { node, label, size };
}

function MarkerView({ marker: m, x, y, onPress }: { marker: MapMarker; x: number; y: number; onPress?: (m: MapMarker) => void }) {
  const { node, label, size } = useMarkerParts(m);
  const wrap: ViewStyle = { position: 'absolute', left: x - 60, top: y - size / 2, width: 120, alignItems: 'center', zIndex: m.selected ? 5 : m.kind === 'me' ? 4 : 1 };
  if (onPress && m.kind !== 'dot') {
    return (
      <View style={wrap} pointerEvents="box-none">
        <PressableScale onPress={() => onPress(m)} hitSlop={10} scaleTo={0.9} accessibilityLabel={m.label ?? m.name ?? m.kind} style={{ alignItems: 'center' }}>
          {node}
          {label}
        </PressableScale>
      </View>
    );
  }
  return (
    <View style={wrap} pointerEvents="none">
      {node}
      {label}
    </View>
  );
}

/* ───────────────────────── Route thumbnail ───────────────────────── */

interface RouteThumbProps {
  coords: LatLng[];
  color?: string;
  width?: number;
  height?: number;
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** Transparent background (for overlaying on images). */
  bare?: boolean;
}

/** Small static route outline for cards and list rows. */
export function RouteThumb({ coords, color, width = 72, height = 72, strokeWidth = 2.5, style, radius = 14, bare }: RouteThumbProps) {
  const t = useTheme();
  const d = useMemo(() => {
    const b = boundsOf(coords);
    if (!b || coords.length < 2) return '';
    const pad = Math.max(8, strokeWidth * 3);
    const cosLat = Math.cos((((b.minLat + b.maxLat) / 2) * Math.PI) / 180);
    const dLng = Math.max(0.0005, (b.maxLng - b.minLng) * cosLat);
    const dLat = Math.max(0.0005, b.maxLat - b.minLat);
    const s = Math.min((width - pad * 2) / dLng, (height - pad * 2) / dLat);
    const ox = (width - dLng * s) / 2;
    const oy = (height - dLat * s) / 2;
    return coords
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${(ox + (p.longitude - b.minLng) * cosLat * s).toFixed(1)} ${(oy + (b.maxLat - p.latitude) * s).toFixed(1)}`)
      .join(' ');
  }, [coords, width, height, strokeWidth]);
  const first = d.match(/^M([\d.-]+) ([\d.-]+)/);
  const last = d.match(/L([\d.-]+) ([\d.-]+)$/);
  const stroke = color ?? t.colors.accent;
  // A light map-style backdrop (street grid and two soft roads) so a route never floats on a blank box.
  // Seeded from the route itself, so the same journey always gets the same backdrop.
  const backdrop = useMemo(() => {
    if (bare || width < 120) return null;
    const seed = coords.length ? Math.round(coords[0].latitude * 1e4) : 1;
    const step = 46;
    const grid: string[] = [];
    for (let x = step; x < width; x += step) grid.push(`M${x} 0L${x} ${height}`);
    for (let y = step; y < height; y += step) grid.push(`M0 ${y}L${width} ${y}`);
    const r1 = hash2(seed, 1);
    const r2 = hash2(seed, 2);
    const roads = [
      `M0 ${(height * (0.2 + r1 * 0.5)).toFixed(0)} C${(width * 0.35).toFixed(0)} ${(height * r2).toFixed(0)} ${(width * 0.6).toFixed(0)} ${(height * (1 - r1)).toFixed(0)} ${width} ${(height * (0.3 + r2 * 0.4)).toFixed(0)}`,
      `M${(width * (0.15 + r2 * 0.6)).toFixed(0)} 0 C${(width * r1).toFixed(0)} ${(height * 0.4).toFixed(0)} ${(width * (1 - r2)).toFixed(0)} ${(height * 0.7).toFixed(0)} ${(width * (0.2 + r1 * 0.6)).toFixed(0)} ${height}`,
    ];
    return { grid: grid.join(' '), roads };
  }, [bare, width, height, coords]);
  const big = width >= 120;
  const dot = big ? 6 : 3;
  return (
    <View style={[{ width, height, borderRadius: radius, backgroundColor: bare ? 'transparent' : big ? t.colors.mapLand : t.colors.surfaceAlt, overflow: 'hidden' }, style]}>
      <Svg width={width} height={height}>
        {backdrop ? (
          <>
            <Path d={backdrop.grid} stroke={t.colors.mapRoad} strokeWidth={1} strokeOpacity={t.dark ? 0.45 : 0.6} fill="none" />
            {backdrop.roads.map((r, i) => (
              <Path key={i} d={r} stroke={i === 0 ? t.colors.mapRoadMajor : t.colors.mapRoad} strokeWidth={i === 0 ? 7 : 5} fill="none" strokeLinecap="round" />
            ))}
          </>
        ) : null}
        {bare ? <Path d={d} stroke="#000000" strokeOpacity={0.35} strokeWidth={strokeWidth + 2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
        {big ? <Path d={d} stroke={t.colors.mapRouteCasing} strokeWidth={strokeWidth + 4} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
        <Path d={d} stroke={stroke} strokeWidth={strokeWidth} fill="none" strokeLinejoin="round" strokeLinecap="round" />
        {first ? <Rect x={Number(first[1]) - dot} y={Number(first[2]) - dot} width={dot * 2} height={dot * 2} rx={dot} fill="#2ED47A" stroke="#FFFFFF" strokeWidth={big ? 2.5 : 1} /> : null}
        {last ? <Rect x={Number(last[1]) - dot} y={Number(last[2]) - dot} width={dot * 2} height={dot * 2} rx={dot} fill="#FF4D5E" stroke="#FFFFFF" strokeWidth={big ? 2.5 : 1} /> : null}
      </Svg>
    </View>
  );
}

/* ───────────────────────── Provider selection ───────────────────────── */

/**
 * Resolved once, at the end of this module so everything GoogleMapCanvas
 * imports from here already exists. The native maps module is only required
 * when it can actually be used (a build with a key, outside Expo Go).
 */
function loadGoogleCanvas(): React.ComponentType<MapCanvasProps> | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('./GoogleMapCanvas') as typeof import('./GoogleMapCanvas')).GoogleMapCanvas;
  } catch {
    return null;
  }
}

function loadMapLibreCanvas(): React.ComponentType<MapCanvasProps> | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('./MapLibreCanvas') as typeof import('./MapLibreCanvas')).MapLibreCanvas;
  } catch {
    return null;
  }
}

const MapLibreCanvasImpl: React.ComponentType<MapCanvasProps> | null = canUseMapLibre ? loadMapLibreCanvas() : null;
const GoogleCanvas: React.ComponentType<MapCanvasProps> | null = !MapLibreCanvasImpl && canUseGoogleMaps ? loadGoogleCanvas() : null;
