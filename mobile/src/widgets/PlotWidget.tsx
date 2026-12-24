// The page's Plot (src/client/widgets/plot), drawn natively. A finger scrolls
// it through time, two zoom, a tap shows the values there, two go back live.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { CloseIcon, DownloadIcon, PauseIcon, PlayIcon, PlusIcon, SlidersIcon } from '../../../src/client/icons.tsx';
import { useConnection } from '../../../src/client/target.tsx';
import type { Point } from '../../../src/client/widgets/affine.ts';
import { LIST_ITEMS, SHOWN_FIELDS, useSeriesChoice } from '../../../src/client/widgets/plot/choice.ts';
import {
  clockTime,
  fieldLabel,
  MAX_SERIES,
  panView,
  seriesPath,
  seriesText,
  valueText,
  zoomView,
  type Series,
  type View as PlotView,
} from '../../../src/client/widgets/plot/model.ts';
import { chartNow, paintPlot, shareOf, type ChartSeries, type Frame, type PlotColors, type Reading } from '../../../src/client/widgets/plot/paint.ts';
import { plot as base, usePlot, type PlotConfig } from '../../../src/client/widgets/plot/plot.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Field, Item, SearchField } from '../fields.tsx';
import { Button, IconButton, Scroll, Words } from '../parts.tsx';
import { usePointers } from '../pointers.ts';
import { Sheet } from '../sheet.tsx';
import { SurfaceView, useSurface } from '../surface.tsx';
import { useTheme, type Theme } from '../theme.ts';

// Live, drawn this many times a second at most
const FRAME_RATE = 30;
// A finger going less is a tap
const TAP_PX = 6;
const DOUBLE_TAP_MS = 320;

const colorAt = (theme: Theme, name: string) => theme.series[Number(name.replace('--plot-', '')) - 1] ?? theme.text;

export interface PlotChartProps {
  series: ChartSeries[];
  view: PlotView;
  onView: (view: PlotView) => void;
  defaultSpan: number;
  range: { min: number; max: number } | null;
  label: string;
  message: string | null;
  // Drawn, but not touched
  disabled?: boolean;
  // By default the time of the server the widget reaches
  now?: () => number;
  timeText?: (at: number, step: number) => string;
}

export function PlotChart(props: PlotChartProps) {
  const theme = useTheme();
  const connection = useConnection();
  const surface = useSurface();
  const [reading, setReading] = useState<Reading | null>(null);
  const [width, setWidth] = useState(0);
  const latest = useRef(props);
  latest.current = props;
  const now = () => latest.current.now?.() ?? chartNow(connection);
  const frame = useRef<Frame>({ left: 0, right: 1, top: 0, bottom: 1, from: 0, to: 1 });
  const pointer = useRef<number | null>(null);
  const dirty = useRef(true);
  dirty.current = true;
  const colors = useMemo<PlotColors>(
    () => ({
      series: new Map(theme.series.map((color, i) => [`--plot-${i + 1}`, color])),
      text: theme.textMuted,
      grid: theme.border,
      axis: theme.borderStrong,
      crosshair: theme.textMuted,
      selection: theme.accentSoft,
      surface: theme.surface,
      font: '11px sans-serif',
    }),
    [theme],
  );

  const change = (view: PlotView) => {
    latest.current = { ...latest.current, view };
    dirty.current = true;
    latest.current.onView(view);
  };

  useEffect(() => {
    let request = 0;
    let painted = 0;
    const loop = (time: number) => {
      request = requestAnimationFrame(loop);
      if (!dirty.current && !(latest.current.view.live && time - painted >= 1000 / FRAME_RATE - 2)) {
        return;
      }
      dirty.current = false;
      painted = time;
      surface.draw((context, w, h, ratio) => {
        const { series, view, range, timeText = clockTime } = latest.current;
        context.setTransform({ a: ratio, b: 0, c: 0, d: ratio, e: 0, f: 0 });
        const picture = { series, view, range, now: now(), timeText, colors, pointer: pointer.current, chosen: null };
        const result = paintPlot(context, w / ratio, h / ratio, picture);
        if (result) {
          frame.current = result.frame;
        }
        setReading(result?.reading ?? null);
      });
    };
    request = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(request);
  }, [surface, colors, connection]);

  const fingers = useRef(new Map<number, Point>());
  const touch = useRef<{ start: number; moved: boolean; distance: number | null }>({ start: 0, moved: false, distance: null });
  const tapped = useRef(0);
  const apart = () => {
    const [a, b] = [...fingers.current.values()];
    return { distance: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), middle: (a.x + b.x) / 2 };
  };
  const gesture = usePointers(
    {
      down: (id, point) => {
        fingers.current.set(id, point);
        if (fingers.current.size === 2) {
          touch.current = { ...touch.current, moved: true, distance: apart().distance };
        } else if (fingers.current.size === 1) {
          touch.current = { start: point.x, moved: false, distance: null };
        }
      },
      move: (id, point) => {
        const before = fingers.current.get(id);
        fingers.current.set(id, point);
        const { view } = latest.current;
        if (fingers.current.size === 2) {
          const { distance, middle } = apart();
          change(zoomView(view, now(), (touch.current.distance ?? distance) / distance, shareOf(frame.current, middle)));
          touch.current.distance = distance;
          return;
        }
        touch.current.moved ||= Math.abs(point.x - touch.current.start) > TAP_PX;
        if (touch.current.moved && before && touch.current.distance === null) {
          const { left, right } = frame.current;
          pointer.current = null;
          change(panView(view, now(), (before.x - point.x) / Math.max(1, right - left)));
        }
      },
      up: (id, cancelled) => {
        const point = fingers.current.get(id);
        fingers.current.delete(id);
        if (fingers.current.size > 0 || cancelled || touch.current.moved || !point) {
          return;
        }
        const time = Date.now();
        if (time - tapped.current < DOUBLE_TAP_MS) {
          pointer.current = null;
          change({ live: true, span: latest.current.defaultSpan });
        } else {
          // Tapped again near it, no more shown
          pointer.current = pointer.current !== null && Math.abs(pointer.current - point.x) < 14 ? null : point.x;
        }
        tapped.current = time;
        dirty.current = true;
      },
    },
    true,
    !props.disabled,
  );

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        accessible
        accessibilityRole="image"
        accessibilityLabel={props.label}
        style={styles.chart}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      >
        <SurfaceView surface={surface} style={StyleSheet.absoluteFill} />
        {props.message && (
          <View pointerEvents="none" style={styles.message}>
            <Words tone="muted">{props.message}</Words>
          </View>
        )}
        {reading && (
          <View
            pointerEvents="none"
            style={[
              styles.reading,
              { backgroundColor: theme.surface, borderColor: theme.border },
              reading.x > width / 2 ? { right: width - reading.x + 12 } : { left: reading.x + 12 },
            ]}
          >
            <Words size={11} tone="muted">
              {reading.time}
            </Words>
            {props.series.map((series, i) => (
              <View key={series.key} style={styles.readingRow}>
                <View style={[styles.key, { backgroundColor: colorAt(theme, series.color) }]} />
                <Words size={12} bold>
                  {reading.values[i]}
                </Words>
                <Words size={12} tone="muted" lines={1} style={styles.shrinks}>
                  {series.name}
                </Words>
              </View>
            ))}
          </View>
        )}
      </View>
    </GestureDetector>
  );
}

function SeriesSheet({ series, open, onChange, onClose }: {
  series: Series[];
  open: boolean;
  onChange: (series: Series[]) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const choice = useSeriesChoice(series, onChange);
  const { topicText, topics, topic, known, waiting, filter, matching, cut, plotted, full, typed } = choice;
  const words = topicText.trim().toLowerCase();
  const suggested = known ? [] : topics.filter((each) => each.name.toLowerCase().includes(words));
  return (
    <Sheet title="Plot series" open={open} onClose={onClose} tall>
      <Scroll contentContainerStyle={styles.choice}>
        {series.map((each, i) => (
          <View key={each.path} style={styles.plotted}>
            <View style={[styles.key, { backgroundColor: theme.series[i] }]} />
            <Words mono size={12} style={styles.fills}>
              {each.label ? `${each.label}  ${each.path}` : each.path}
            </Words>
            <IconButton icon={CloseIcon} label={`Remove ${each.path}`} onPress={() => choice.remove(each.path)} />
          </View>
        ))}
        <Words size={12} tone="muted">
          {full ? `${MAX_SERIES} series at most: remove one to add another.` : 'Shown here until the panel is closed: the page saves them with it.'}
        </Words>
        <SearchField value={topicText} onChange={choice.setTopicText} placeholder="Topic" />
        {suggested.slice(0, 30).map((each) => (
          <Item key={each.name} label={each.name} help={each.types.join(', ')} onPress={() => choice.setTopicText(each.name)} />
        ))}
        {waiting ? (
          (known || suggested.length === 0) && <Words tone="muted">{waiting}</Words>
        ) : (
          <>
            <SearchField value={filter} onChange={choice.setFilter} placeholder="Filter the fields…" />
            {matching.slice(0, SHOWN_FIELDS).map((field) => {
              const on = plotted.has(seriesPath(topic, field.field));
              return (
                <Item
                  key={field.field}
                  label={field.field}
                  help={[field.name, valueText(field.value)].filter(Boolean).join(' · ')}
                  chosen={on}
                  disabled={!on && full}
                  onPress={() => choice.toggle(field.field, fieldLabel(field))}
                />
              );
            })}
            {matching.length === 0 && <Words tone="muted">No field contains “{filter.trim()}”.</Words>}
            {matching.length > SHOWN_FIELDS && <Words tone="muted">And {matching.length - SHOWN_FIELDS} more: filter them.</Words>}
            {cut && <Words tone="muted">Lists are cut to their first {LIST_ITEMS} items: type further ones below.</Words>}
          </>
        )}
        {topic !== '' && (known || suggested.length === 0) && (
          <View style={styles.typed}>
            <Field mono value={typed} onChange={choice.setTyped} placeholder="Or a field: twist.twist.linear.x" onSubmit={choice.addTyped} style={styles.fills} />
            <Button label="Add" disabled={!typed.trim() || full} onPress={choice.addTyped} />
          </View>
        )}
      </Scroll>
    </Sheet>
  );
}

function PlotWidget({ config }: WidgetProps<PlotConfig>) {
  const theme = useTheme();
  // Chosen on the phone: the panel is the page's to change
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => setChosen(null), [config.series]);
  const plot = usePlot(useMemo(() => (chosen === null ? config : { ...config, series: chosen }), [config, chosen]));
  const [choosing, setChoosing] = useState(false);
  const { series, legend, notes, view } = plot;
  const problems = notes.map((note) => (
    <Words key={note} size={12} tone="warning">
      {note}
    </Words>
  ));
  return (
    <View style={styles.plot}>
      {series.length === 0 ? (
        <View style={styles.empty}>
          <Words tone="muted" style={styles.centred}>
            Numbers of any topic over time: odometry, a battery’s voltage, joints’ efforts.
          </Words>
          <Button icon={PlusIcon} label="Add series" onPress={() => setChoosing(true)} />
          {problems}
        </View>
      ) : (
        <>
          <View style={styles.head}>
            <View style={styles.legend}>
              {legend.map(({ path, name, color, on, value }) => (
                <Pressable
                  key={path}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${name}: ${value}`}
                  hitSlop={4}
                  style={[styles.legendItem, !on && styles.off]}
                  onPress={() => plot.toggle(path)}
                >
                  <View style={[styles.key, { backgroundColor: colorAt(theme, color) }]} />
                  <Words size={12} tone="muted" lines={1} style={styles.shrinks}>
                    {name}
                  </Words>
                  <Words size={12} bold style={styles.number}>
                    {value}
                  </Words>
                </Pressable>
              ))}
            </View>
            <IconButton
              icon={view.live ? PauseIcon : PlayIcon}
              label={view.live ? 'Pause' : 'Live'}
              on={!view.live}
              onPress={view.live ? plot.pause : plot.goLive}
            />
            <IconButton icon={DownloadIcon} label="Export as CSV" disabled={!plot.sampled} onPress={plot.exportCsv} />
            <IconButton icon={SlidersIcon} label="Series" onPress={() => setChoosing(true)} />
          </View>
          {problems}
          <PlotChart {...plot.chart} />
        </>
      )}
      {choosing && <SeriesSheet series={series} open onChange={(next) => setChosen(seriesText(next))} onClose={() => setChoosing(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  plot: { flex: 1, gap: 4, padding: 8 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 12 },
  centred: { textAlign: 'center' },
  head: { flexDirection: 'row', alignItems: 'flex-start' },
  legend: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4, paddingVertical: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' },
  off: { opacity: 0.4 },
  key: { width: 12, height: 3, borderRadius: 2 },
  number: { fontVariant: ['tabular-nums'] },
  shrinks: { flexShrink: 1 },
  fills: { flex: 1 },
  chart: { flex: 1, minHeight: 60 },
  message: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  reading: { position: 'absolute', top: 10, maxWidth: '60%', gap: 2, paddingHorizontal: 8, paddingVertical: 6, borderWidth: 1, borderRadius: 8 },
  readingRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  choice: { gap: 8, padding: 14 },
  plotted: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  typed: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

export const plotWidget = defineWidget<PlotConfig>({ ...base, component: PlotWidget });
