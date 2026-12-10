import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { useTheme } from '../../theme';
import { PressableScale } from '../ui/Buttons';
import { Text } from '../ui/Text';

export interface BarDatum {
  label: string;
  value: number;
  /** Optional second value stacked on top (e.g. stopped time over moving time). */
  secondary?: number;
}

interface BarChartProps {
  data: BarDatum[];
  height?: number;
  color?: string;
  secondaryColor?: string;
  /** Index of the highlighted bar. */
  selected?: number;
  onSelect?: (index: number) => void;
  formatValue?: (v: number) => string;
  style?: StyleProp<ViewStyle>;
}

/** Animated bar chart with optional stacked secondary series and tap-to-select. */
export function BarChart({ data, height = 150, color, secondaryColor, selected, onSelect, formatValue, style }: BarChartProps) {
  const t = useTheme();
  const max = Math.max(1, ...data.map((d) => d.value + (d.secondary ?? 0)));
  const grow = useRef(new Animated.Value(0)).current;
  const key = data.map((d) => d.value).join(',');
  useEffect(() => {
    grow.setValue(0);
    Animated.timing(grow, { toValue: 1, duration: 450, useNativeDriver: false }).start();
  }, [key, grow]);
  const main = color ?? t.colors.accent;
  const sec = secondaryColor ?? t.colors.borderStrong;
  const plotH = height - 22;
  return (
    <View style={[{ height }, style]}>
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: data.length > 9 ? 4 : 8 }}>
        {data.map((d, i) => {
          const isSel = selected === i;
          const dim = selected !== undefined && !isSel;
          const h1 = (d.value / max) * (plotH - 16);
          const h2 = ((d.secondary ?? 0) / max) * (plotH - 16);
          return (
            <PressableScale
              key={`${d.label}${i}`}
              onPress={onSelect ? () => onSelect(i) : undefined}
              scaleTo={0.96}
              disabled={!onSelect}
              accessibilityLabel={`${d.label}: ${formatValue ? formatValue(d.value) : d.value}`}
              style={{ flex: 1, height: plotH, justifyContent: 'flex-end', alignItems: 'center', opacity: 1 }}
            >
              {isSel && formatValue ? (
                <Text style={{ fontFamily: t.fonts.bodySemi, fontSize: 10, color: t.colors.text, marginBottom: 3 }} numberOfLines={1}>
                  {formatValue(d.value)}
                </Text>
              ) : null}
              {h2 > 0 ? (
                <Animated.View
                  style={{ width: '100%', maxWidth: 30, height: grow.interpolate({ inputRange: [0, 1], outputRange: [0, h2] }), backgroundColor: sec, borderTopLeftRadius: 5, borderTopRightRadius: 5, opacity: dim ? 0.4 : 1 }}
                />
              ) : null}
              <Animated.View
                style={{
                  width: '100%',
                  maxWidth: 30,
                  height: grow.interpolate({ inputRange: [0, 1], outputRange: [0, Math.max(d.value > 0 ? 3 : 2, h1)] }),
                  backgroundColor: d.value > 0 ? main : t.colors.surfaceAlt,
                  borderTopLeftRadius: h2 > 0 ? 0 : 5,
                  borderTopRightRadius: h2 > 0 ? 0 : 5,
                  borderBottomLeftRadius: 2,
                  borderBottomRightRadius: 2,
                  opacity: dim ? 0.4 : 1,
                }}
              />
            </PressableScale>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: data.length > 9 ? 4 : 8, marginTop: 6 }}>
        {data.map((d, i) => (
          <Text key={`${d.label}${i}`} style={{ flex: 1, textAlign: 'center', fontFamily: t.fonts.bodyMedium, fontSize: data.length > 9 ? 9 : 10.5, color: selected === i ? t.colors.text : t.colors.textMuted }} numberOfLines={1}>
            {d.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

interface AreaChartProps {
  /** Evenly spaced samples. */
  values: number[];
  height?: number;
  color?: string;
  /** 0..1 position of a cursor (e.g. replay progress). */
  cursor?: number;
  /** 0..1 positions marked with a dot (e.g. stops). */
  marks?: number[];
  minLabel?: string;
  maxLabel?: string;
  /** Left / right captions under the chart. */
  startLabel?: string;
  endLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** Clamp the y-axis floor to zero instead of the data minimum. */
  zeroBased?: boolean;
}

/** Filled line chart for elevation and speed profiles. */
export function AreaChart({ values, height = 120, color, cursor, marks, minLabel, maxLabel, startLabel, endLabel, style, zeroBased }: AreaChartProps) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const stroke = color ?? t.colors.accent;
  const plotH = height - (startLabel || endLabel ? 18 : 0);
  const id = useRef(`ac${Math.random().toString(36).slice(2, 8)}`).current;

  const geo = useMemo(() => {
    if (w === 0 || values.length < 2) return null;
    // Thin very long series so the path stays light.
    const maxPts = 120;
    const stepN = Math.max(1, Math.ceil(values.length / maxPts));
    const pts: number[] = [];
    for (let i = 0; i < values.length; i += stepN) pts.push(values[i]);
    if (pts[pts.length - 1] !== values[values.length - 1]) pts.push(values[values.length - 1]);
    const min = zeroBased ? 0 : Math.min(...pts);
    const max = Math.max(...pts);
    const range = Math.max(1e-6, max - min);
    const top = 8;
    const bottom = plotH - 4;
    const xy = (i: number, v: number): [number, number] => [(i / (pts.length - 1)) * w, bottom - ((v - min) / range) * (bottom - top)];
    let line = '';
    pts.forEach((v, i) => {
      const [x, y] = xy(i, v);
      line += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)} `;
    });
    const area = `${line}L${w} ${plotH} L0 ${plotH} Z`;
    const at = (p: number): [number, number] => {
      const f = Math.max(0, Math.min(1, p)) * (pts.length - 1);
      const i = Math.floor(f);
      const v = i >= pts.length - 1 ? pts[pts.length - 1] : pts[i] + (pts[i + 1] - pts[i]) * (f - i);
      return xy(f, v);
    };
    return { line, area, at };
  }, [values, w, plotH, zeroBased]);

  const onLayout = (e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width);
  const cur = geo && cursor !== undefined ? geo.at(cursor) : null;

  return (
    <View style={[{ height }, style]} onLayout={onLayout}>
      {geo ? (
        <Svg width={w} height={plotH}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={stroke} stopOpacity="0.35" />
              <Stop offset="1" stopColor={stroke} stopOpacity="0.02" />
            </LinearGradient>
          </Defs>
          <Line x1={0} y1={plotH - 0.5} x2={w} y2={plotH - 0.5} stroke={t.colors.border} strokeWidth={1} />
          <Path d={geo.area} fill={`url(#${id})`} />
          <Path d={geo.line} stroke={stroke} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {marks?.map((m, i) => {
            const [x, y] = geo.at(m);
            return <Circle key={i} cx={x} cy={y} r={3.5} fill={t.colors.bg} stroke="#FF7A3D" strokeWidth={2} />;
          })}
          {cur ? (
            <>
              <Line x1={cur[0]} y1={0} x2={cur[0]} y2={plotH} stroke={t.colors.text} strokeWidth={1} strokeOpacity={0.5} />
              <Circle cx={cur[0]} cy={cur[1]} r={5} fill={stroke} stroke={t.colors.bg} strokeWidth={2} />
            </>
          ) : null}
        </Svg>
      ) : (
        <View style={{ height: plotH }} />
      )}
      {maxLabel ? (
        <Text variant="caption" color="textMuted" style={{ position: 'absolute', top: 0, right: 0 }}>
          {maxLabel}
        </Text>
      ) : null}
      {minLabel ? (
        <Text variant="caption" color="textMuted" style={{ position: 'absolute', top: plotH - 20, right: 0 }}>
          {minLabel}
        </Text>
      ) : null}
      {startLabel || endLabel ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <Text variant="caption" color="textMuted">
            {startLabel}
          </Text>
          <Text variant="caption" color="textMuted">
            {endLabel}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Proportional segmented bar with a legend (e.g. moving vs stopped time, distance by type). */
export function SplitBar({ parts, style }: { parts: { label: string; value: number; color: string; display?: string }[]; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const total = Math.max(1e-6, parts.reduce((s, p) => s + p.value, 0));
  return (
    <View style={style}>
      <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: t.colors.surfaceAlt, gap: 2 }}>
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <View key={p.label} style={{ flex: p.value / total, backgroundColor: p.color }} />
          ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 6, marginTop: 10 }}>
        {parts.map((p) => (
          <View key={p.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.color }} />
            <Text variant="caption" color="textSecondary">
              {p.label}
            </Text>
            <Text variant="caption" color="text">
              {p.display ?? `${Math.round((p.value / total) * 100)}%`}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
