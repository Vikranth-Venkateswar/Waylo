import React, { memo, useMemo } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { SceneKind } from '../../types/models';
import { mulberry32 } from '../../utils/geo';

/**
 * Illustrated sample imagery.
 *
 * The prototype ships without stock photography, so every seeded post, story,
 * cover and reel poster is drawn here as a vector landscape matched to its
 * content (coast road, ghat road, forest trail, city run …). The `seed` varies
 * composition so no two posts look identical. Real photos picked from the
 * device are rendered by `MediaView` instead.
 */

const W = 100;
const H = 125;
const HORIZON = 70;

interface ScenePalette {
  sky: [string, string];
  sun?: string;
  layers: string[];
  road?: string;
  roadLine?: string;
  water?: [string, string];
  accent?: string;
}

const PALETTES: Record<SceneKind, ScenePalette> = {
  mountainRoad: { sky: ['#272A6B', '#F58A6A'], sun: '#FFD27A', layers: ['#7A6AA8', '#55488A', '#352E66', '#1C1840'], road: '#15122E', roadLine: '#FFD27A' },
  coast: { sky: ['#1F6FA9', '#FBC9A2'], sun: '#FFF2CC', layers: ['#3E7C6B', '#2A5C50', '#1B3F38'], water: ['#3A9BC9', '#135E86'], road: '#22313A', roadLine: '#F4F1E6' },
  city: { sky: ['#17123D', '#8A4594'], sun: '#FFB68A', layers: ['#4A3A80', '#2C2259', '#17113A'], road: '#0E0A26', roadLine: '#FFD27A', accent: '#FFD27A' },
  forest: { sky: ['#8FD0C2', '#EAF6DC'], sun: '#FFFDF0', layers: ['#86BBA0', '#559E7E', '#2F7C5E', '#1A5741'], road: '#3A2F28', roadLine: '#E9DFC8' },
  desert: { sky: ['#F4845F', '#F9C784'], sun: '#FFF4D8', layers: ['#E39A62', '#CB7443', '#A5562E', '#7A3C20'], road: '#3B2418', roadLine: '#FBE3B5' },
  nightRide: { sky: ['#050A22', '#1D2D63'], sun: '#E9EEFF', layers: ['#18244F', '#101938', '#080E24'], road: '#0B1232', roadLine: '#C6F432', accent: '#C6F432' },
  trail: { sky: ['#7FC0E6', '#FDE9BC'], sun: '#FFF8E0', layers: ['#ADCB8A', '#7FA75F', '#52803E', '#375C2B'], road: '#C9A877', roadLine: '#C9A877' },
  lake: { sky: ['#78B2E4', '#FBD8C6'], sun: '#FFF6E6', layers: ['#8494C6', '#5A6AA1', '#3D4B80'], water: ['#78AEDB', '#3C6BA4'] },
  sunriseRun: { sky: ['#FF8F6B', '#FFE4B5'], sun: '#FFF7E0', layers: ['#D5798A', '#A2587F', '#6B3D69', '#432A4E'], road: '#2F1F3A', roadLine: '#FFE4B5', accent: '#FFE4B5' },
  highway: { sky: ['#3B7AB8', '#D4EAF7'], sun: '#FFFFFF', layers: ['#A6C583', '#77A25A', '#507A3C', '#37582B'], road: '#2A2F36', roadLine: '#F5F5F0' },
};

type Rnd = () => number;

/** A ridge line across the frame. `sharp` gives low-poly peaks, otherwise rolling hills. */
function ridge(rnd: Rnd, baseY: number, amp: number, sharp: boolean, floorY: number = H): string {
  const n = sharp ? 9 : 7;
  const pts: [number, number][] = [];
  const p1 = rnd() * 6.28;
  const p2 = rnd() * 6.28;
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * W;
    const wave = Math.sin(i * 1.3 + p1) * 0.55 + Math.sin(i * 2.7 + p2) * 0.3 + (rnd() - 0.5) * 0.5;
    pts.push([x, baseY - amp * (0.5 + 0.5 * wave)]);
  }
  let d = `M0 ${floorY} L0 ${pts[0][1].toFixed(1)}`;
  if (sharp) {
    for (const [x, y] of pts.slice(1)) d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  } else {
    for (let i = 1; i < pts.length; i++) {
      const [px, py] = pts[i - 1];
      const [x, y] = pts[i];
      const mx = (px + x) / 2;
      d += ` C${mx.toFixed(1)} ${py.toFixed(1)} ${mx.toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
  }
  return `${d} L${W} ${floorY} Z`;
}

function roadPaths(rnd: Rnd, vanishY: number) {
  const vx = 38 + rnd() * 24;
  const bend = (rnd() - 0.5) * 40;
  const c1x = 50 + bend;
  const c2x = vx - bend * 0.5;
  const midY = (H + vanishY) / 2;
  const surface = `M28 ${H} C${c1x - 16} ${midY + 14} ${c2x - 5} ${vanishY + 14} ${vx - 0.6} ${vanishY} L${vx + 0.6} ${vanishY} C${c2x + 5} ${vanishY + 14} ${c1x + 16} ${midY + 14} 72 ${H} Z`;
  const centre = `M50 ${H} C${c1x} ${midY + 14} ${c2x} ${vanishY + 14} ${vx} ${vanishY}`;
  return { surface, centre, vx };
}

interface SceneImageProps {
  scene: SceneKind;
  seed?: number;
  style?: StyleProp<ViewStyle>;
  /** Corner radius applied to the clipping container. */
  radius?: number;
}

export const SceneImage = memo(function SceneImage({ scene, seed = 1, style, radius = 0 }: SceneImageProps) {
  const p = PALETTES[scene];
  const id = `${scene}${seed}`;

  const art = useMemo(() => {
    const rnd = mulberry32(seed * 7919 + scene.length * 131);
    const flip = rnd() > 0.5;
    const sunX = 22 + rnd() * 56;
    const sunY = scene === 'nightRide' ? 22 + rnd() * 14 : HORIZON - 8 - rnd() * 18;
    const sunR = scene === 'desert' ? 11 : scene === 'nightRide' ? 5 : 7;
    const sharp = scene === 'mountainRoad' || scene === 'nightRide' || scene === 'lake';
    const hasWater = !!p.water;
    const count = p.layers.length;

    const layers = p.layers.map((color, i) => {
      // Far layers sit near the horizon; near layers fill the foreground.
      const depth = i / Math.max(1, count - 1);
      const base = hasWater ? HORIZON + 1 : HORIZON + depth * 26;
      const amp = hasWater ? 16 - i * 4 : (scene === 'mountainRoad' || scene === 'forest' ? 30 : 20) * (1 - depth * 0.45);
      // Over water, ridges are distant headlands that stop at the waterline.
      return { color, d: ridge(rnd, base, Math.max(4, amp), sharp && i < count - 1, hasWater ? HORIZON + 1.5 : H) };
    });

    const stars =
      scene === 'nightRide' || scene === 'city'
        ? Array.from({ length: 26 }, () => ({ x: rnd() * W, y: rnd() * (HORIZON - 12), r: 0.18 + rnd() * 0.35, o: 0.4 + rnd() * 0.6 }))
        : [];

    const buildingCount = scene === 'city' ? 13 : 9;
    const buildings =
      scene === 'city' || scene === 'sunriseRun'
        ? Array.from({ length: buildingCount }, (_, i) => {
            const w = W / buildingCount;
            const h = (scene === 'city' ? 16 : 7) + rnd() * (scene === 'city' ? 30 : 12);
            return { x: i * w - 0.3, w: w + 0.6, h, lit: Array.from({ length: 5 }, () => rnd() > 0.45) };
          })
        : [];

    const trees =
      scene === 'forest' || scene === 'trail'
        ? Array.from({ length: scene === 'forest' ? 15 : 7 }, () => {
            const x = rnd() * W;
            const s = 5 + rnd() * 9;
            return { x, y: HORIZON + 8 + rnd() * 20, s };
          }).sort((a, b) => a.y - b.y)
        : [];

    const shimmer = hasWater
      ? Array.from({ length: 7 }, (_, i) => ({ y: HORIZON + 5 + i * 7 + rnd() * 3, x: 8 + rnd() * 50, w: 14 + rnd() * 30 }))
      : [];

    const road = p.road && !hasWater ? roadPaths(rnd, scene === 'city' || scene === 'sunriseRun' ? HORIZON + 4 : HORIZON + 6) : null;
    const coastRoad = scene === 'coast' ? roadPaths(rnd, HORIZON + 22) : null;
    const bank = scene === 'lake' ? ridge(rnd, H - 2, 12, false) : null;
    return { flip, sunX, sunY, sunR, layers, stars, buildings, trees, shimmer, road, coastRoad, bank };
  }, [scene, seed, p]);

  return (
    <View style={[{ overflow: 'hidden', borderRadius: radius, backgroundColor: p.sky[1] }, style]}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id={`sky${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={p.sky[0]} />
            <Stop offset="0.62" stopColor={p.sky[1]} />
          </LinearGradient>
          <RadialGradient id={`glow${id}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={p.sun ?? '#FFFFFF'} stopOpacity="0.55" />
            <Stop offset="1" stopColor={p.sun ?? '#FFFFFF'} stopOpacity="0" />
          </RadialGradient>
          {p.water ? (
            <LinearGradient id={`water${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={p.water[0]} />
              <Stop offset="1" stopColor={p.water[1]} />
            </LinearGradient>
          ) : null}
          <LinearGradient id={`shade${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.55" stopColor="#000000" stopOpacity="0" />
            <Stop offset="1" stopColor="#000000" stopOpacity="0.28" />
          </LinearGradient>
        </Defs>

        <G transform={art.flip ? `translate(${W} 0) scale(-1 1)` : undefined}>
          <Rect x="0" y="0" width={W} height={H} fill={`url(#sky${id})`} />

          {art.stars.map((s, i) => (
            <Circle key={`s${i}`} cx={s.x} cy={s.y} r={s.r} fill="#FFFFFF" opacity={s.o} />
          ))}

          {p.sun ? (
            <>
              <Circle cx={art.sunX} cy={art.sunY} r={art.sunR * 3.4} fill={`url(#glow${id})`} />
              <Circle cx={art.sunX} cy={art.sunY} r={art.sunR} fill={p.sun} opacity={0.96} />
            </>
          ) : null}

          {/* Distant skyline */}
          {art.buildings.map((b, i) => (
            <G key={`b${i}`}>
              <Rect x={b.x} y={HORIZON + 5 - b.h} width={b.w} height={b.h + 2} fill={p.layers[scene === 'city' ? i % 2 : 0]} />
              {scene === 'city'
                ? b.lit.map((on, k) =>
                    on && b.h > 8 + k * 5 ? (
                      <Rect key={k} x={b.x + 1.6 + (k % 2) * 2.4} y={HORIZON + 7 - b.h + k * 4.4} width={1} height={1.5} fill={p.accent} opacity={0.85} />
                    ) : null,
                  )
                : null}
            </G>
          ))}

          {/* Water sits behind headlands */}
          {p.water ? (
            <>
              <Rect x="0" y={HORIZON} width={W} height={H - HORIZON} fill={`url(#water${id})`} />
              <Ellipse cx={art.sunX} cy={HORIZON + 14} rx={5} ry={26} fill={p.sun ?? '#FFFFFF'} opacity={0.2} />
              {art.shimmer.map((s, i) => (
                <Rect key={`w${i}`} x={s.x} y={s.y} width={s.w} height={0.5} rx={0.25} fill="#FFFFFF" opacity={0.22} />
              ))}
            </>
          ) : null}

          {scene !== 'city' ? art.layers.map((l, i) => <Path key={`l${i}`} d={l.d} fill={l.color} />) : null}
          {scene === 'city' ? <Rect x="0" y={HORIZON + 5} width={W} height={H} fill={p.layers[2]} /> : null}

          {scene === 'forest' ? <Rect x="0" y={HORIZON - 4} width={W} height={14} fill="#FFFFFF" opacity={0.16} /> : null}

          {art.trees.map((tr, i) => (
            <Path
              key={`t${i}`}
              d={`M${tr.x} ${tr.y - tr.s * 2.1} L${tr.x + tr.s * 0.62} ${tr.y} L${tr.x - tr.s * 0.62} ${tr.y} Z`}
              fill={p.layers[p.layers.length - 1]}
              opacity={0.55 + (i / art.trees.length) * 0.45}
            />
          ))}

          {scene === 'coast' ? (
            <>
              <Path d={`M0 ${H} L0 ${HORIZON + 13} C28 ${HORIZON + 9} 62 ${HORIZON + 22} ${W} ${HORIZON + 40} L${W} ${H} Z`} fill="#E9C893" />
              <Path d={`M0 ${H} L0 ${HORIZON + 17} C28 ${HORIZON + 13} 60 ${HORIZON + 27} ${W} ${HORIZON + 47} L${W} ${H} Z`} fill={p.layers[2]} />
            </>
          ) : null}
          {art.bank ? <Path d={art.bank} fill="#27335E" /> : null}

          {(art.road ?? art.coastRoad) && p.road ? (
            <>
              <Path d={(art.road ?? art.coastRoad)!.surface} fill={p.road} opacity={scene === 'trail' ? 0.9 : 1} />
              {scene !== 'trail' ? (
                <Path d={(art.road ?? art.coastRoad)!.centre} stroke={p.roadLine} strokeWidth={0.7} strokeDasharray="3 3.4" fill="none" opacity={0.9} />
              ) : null}
            </>
          ) : null}

          <Rect x="0" y="0" width={W} height={H} fill={`url(#shade${id})`} />
        </G>
      </Svg>
    </View>
  );
});
