// The page's small charts and meters (src/client/widgets/system/parts.tsx),
// drawn natively

import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Circle, G, Line, Path, Svg } from 'react-native-svg';

import { areaPath, CHART_HEIGHT, layOutChart, linePath, type ChartPoint } from '../../src/client/widgets/system/chart.ts';
import { ago, HISTORY_MS, nearest } from '../../src/client/widgets/system/model.ts';
import { toneColor, Words, type Tone } from './parts.tsx';
import { useTheme } from './theme.ts';

// The last minutes of one or two series, on one scale from 0 to max; under a
// finger, their values there
export function TrendChart({ label, names, points, end, max, format }: {
  label: string;
  names: string[];
  points: ChartPoint[];
  // The latest sample's time: the right edge
  end: number;
  max: number;
  format: (value: number) => string;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const [touched, setTouched] = useState<number | null>(null);
  const { shown, lines, x, y, at } = layOutChart(points, names.length, end, max, width);
  const current = touched === null ? null : (shown.find((point) => point.at === touched) ?? null);
  const pick = (px: number) => setTouched(nearest(shown, at(px))?.at ?? null);
  const latest = shown[shown.length - 1];
  const value = (point: ChartPoint, i: number) => (point.values[i] === null ? '?' : format(point.values[i]!));
  const read = current ?? latest;
  return (
    <View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${label}, the last ${HISTORY_MS / 60_000} minutes: ${latest ? names.map((name, i) => `${names.length > 1 ? `${name} ` : ''}${value(latest, i)}`).join(', ') : 'unknown'}`}
        style={styles.chart}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onTouchStart={({ nativeEvent }) => pick(nativeEvent.locationX)}
        onTouchMove={({ nativeEvent }) => pick(nativeEvent.locationX)}
        onTouchEnd={() => setTouched(null)}
        onTouchCancel={() => setTouched(null)}
      >
        {width > 0 && (
          <Svg width={width} height={CHART_HEIGHT} pointerEvents="none">
            {[0.5, CHART_HEIGHT / 2, CHART_HEIGHT - 0.5].map((level) => (
              <Line key={level} x1={0} x2={width} y1={level} y2={level} stroke={theme.border} strokeWidth={1} />
            ))}
            {names.length === 1 &&
              lines[0].map((line, i) => <Path key={i} d={areaPath(line)} fill={theme.series[0]} fillOpacity={0.12} />)}
            {lines.map((parts, series) =>
              parts.map((line, i) => (
                <Path
                  key={`${series} ${i}`}
                  d={linePath(line)}
                  stroke={theme.series[series]}
                  strokeWidth={1.7}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  fill="none"
                />
              )),
            )}
            {current && (
              <G>
                <Line x1={x(current.at)} x2={x(current.at)} y1={0} y2={CHART_HEIGHT} stroke={theme.textMuted} strokeWidth={1} />
                {current.values.map(
                  (each, i) => each !== null && <Circle key={i} cx={x(current.at)} cy={y(each)} r={4} fill={theme.series[i]} />,
                )}
              </G>
            )}
          </Svg>
        )}
        <Words size={10} tone="muted" style={styles.max}>
          {format(max)}
        </Words>
      </View>
      <View style={styles.times}>
        <Words size={10} tone="muted">
          {current && read ? `${ago(end - read.at)}: ${names.map((_, i) => value(read, i)).join(', ')}` : `${HISTORY_MS / 60_000} min ago`}
        </Words>
        <Words size={10} tone="muted">
          now
        </Words>
      </View>
    </View>
  );
}

export function Legend({ names, values, format }: { names: string[]; values: number[]; format: (value: number) => string }) {
  const theme = useTheme();
  return (
    <View style={styles.legend}>
      {names.map((name, i) => (
        <View key={name} style={styles.legendItem}>
          <View style={[styles.key, { backgroundColor: theme.series[i] }]} />
          <Words size={12} tone="muted">
            {name} <Words size={12} bold>{format(values[i] ?? 0)}</Words>
          </Words>
        </View>
      ))}
    </View>
  );
}

// A share of a whole; a second, lighter part after it (cached memory)
export function Meter({ share, extra = 0, tone = 'accent', label }: { share: number; extra?: number; tone?: Tone; label: string }) {
  const theme = useTheme();
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const color = toneColor(theme, tone);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamp(share) * 100) }}
      style={[styles.meter, { backgroundColor: theme.surface3 }]}
    >
      <View style={{ width: `${clamp(share) * 100}%`, backgroundColor: color }} />
      {extra > 0 && <View style={{ width: `${clamp(Math.min(extra, 1 - share)) * 100}%`, backgroundColor: color, opacity: 0.4 }} />}
    </View>
  );
}

export function Card({ title, figure, figureTone, detail, children }: {
  title: string;
  figure?: string;
  figureTone?: Tone;
  detail?: ReactNode;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { borderColor: theme.border, backgroundColor: theme.surface2 }]}>
      <View style={styles.head}>
        <Words bold size={14} style={styles.title}>
          {title}
        </Words>
        {figure !== undefined && (
          <Words bold size={18} tone={figureTone} style={styles.figure}>
            {figure}
          </Words>
        )}
      </View>
      {typeof detail === 'string' ? (
        <Words size={12} tone="muted">
          {detail}
        </Words>
      ) : (
        detail
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { height: CHART_HEIGHT, marginTop: 4 },
  max: { position: 'absolute', right: 2, top: 1 },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  key: { width: 12, height: 3, borderRadius: 2 },
  meter: { flexDirection: 'row', flex: 1, minWidth: 40, height: 7, borderRadius: 4, overflow: 'hidden' },
  card: { gap: 6, padding: 12, borderWidth: 1, borderRadius: 10 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  title: { flex: 1 },
  figure: { fontVariant: ['tabular-nums'] },
});
