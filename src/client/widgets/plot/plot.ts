// Plot: numbers of any topic over time (rqt_plot, a small PlotJuggler), e.g.
// /odom.twist.twist.linear.x, a battery's voltage, joints' efforts. The
// server reads every message of their topics (topic.monitor's samples) and
// sends their numbers ten times a second; the page keeps the latest minutes
// of each series. Paused, zoomed and scrolled through; what is shown is
// exported as CSV. The series are chosen in the widget (saved with the
// panel) or listed in its properties.

import { useEffect, useMemo, useRef, useState } from 'react';

import type { StreamStatus } from '../../../shared/protocol.ts';
import { downloadText, exportFileName } from '../../download.ts';
import { PlotIcon } from '../../icons.tsx';
import { useConnection } from '../../target.tsx';
import type { WidgetBase } from '../types.ts';
import {
  addSamples,
  BUFFER_MS,
  clockTime,
  csvText,
  MAX_SERIES,
  parseSeries,
  SeriesBuffer,
  seriesName,
  seriesPath,
  topicFields,
  valueText,
  viewSpan,
  type View,
} from './model.ts';
import { chartNow, type ChartSeries } from './paint.ts';

export interface PlotConfig {
  series: string;
  window: number;
  scale: 'auto' | 'fixed';
  min: number;
  max: number;
}

const COLORS = Array.from({ length: MAX_SERIES }, (_, n) => `--plot-${n + 1}`);
// The legend's values, at most, a second
const LEGEND_RATE = 4;

function spanText(ms: number): string {
  return ms >= 120_000 ? `${Math.round(ms / 60_000)} min` : `${Number((ms / 1000).toPrecision(3))} s`;
}

export function usePlot(config: PlotConfig) {
  const connection = useConnection();
  const { series, invalid } = useMemo(() => parseSeries(config.series), [config.series]);
  const defaultSpan = Math.round(Math.min(BUFFER_MS / 1000, Math.max(1, config.window)) * 1000);
  const [view, setView] = useState<View>({ live: true, span: defaultSpan });
  useEffect(() => setView({ live: true, span: defaultSpan }), [defaultSpan]);
  const viewRef = useRef(view);
  viewRef.current = view;
  // Live before pausing: as long again when going on
  const liveSpan = useRef(defaultSpan);
  if (view.live) {
    liveSpan.current = view.span;
  }
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [statuses, setStatuses] = useState<ReadonlyMap<string, { state: StreamStatus['state']; message: string }>>(new Map());
  const [, setRevision] = useState(0);

  // The samples of each series, while it is plotted
  const buffers = useRef(new Map<string, SeriesBuffer>());
  for (const s of series) {
    if (!buffers.current.has(s.path)) {
      buffers.current.set(s.path, new SeriesBuffer());
    }
  }
  useEffect(() => {
    for (const path of buffers.current.keys()) {
      if (!series.some((s) => s.path === path)) {
        buffers.current.delete(path);
      }
    }
  }, [series]);

  // One subscription a topic, with its series' fields
  const fieldsKey = JSON.stringify([...topicFields(series)]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      timer ??= setTimeout(() => {
        timer = null;
        setRevision((revision) => revision + 1);
      }, 1000 / LEGEND_RATE);
    };
    const unsubscribes = (JSON.parse(fieldsKey) as [string, string[]][]).map(([topic, fields]) =>
      connection.subscribeTopicMonitor(
        { topic, window: 2, echo: null, samples: fields },
        {
          status: (state, message) => setStatuses((previous) => new Map(previous).set(topic, { state, message })),
          samples: (samples) => {
            const targets = fields.map((field) => buffers.current.get(seriesPath(topic, field)));
            addSamples(targets, samples);
            // Paused, those shown are kept
            const before = viewRef.current.live ? chartNow(connection) - BUFFER_MS : -Infinity;
            targets.forEach((buffer) => buffer?.trim(before));
            refresh();
          },
        },
      ),
    );
    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe());
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [connection, fieldsKey]);

  const { from, to } = viewSpan(view, chartNow(connection));
  const plotted = series.map((s, index) => ({ s, color: COLORS[index], buffer: buffers.current.get(s.path)! }));
  const shown: ChartSeries[] = plotted
    .filter(({ s }) => !hidden.has(s.path))
    .map(({ s, color, buffer }) => ({ key: s.path, name: seriesName(s), color, buffer }));
  const sampled = plotted.some(({ buffer }) => buffer.length > 0);
  const range = config.scale === 'fixed' && config.max > config.min ? { min: config.min, max: config.max } : null;

  // What keeps series from being drawn
  const notes: string[] = [];
  for (const topic of new Set(series.map((s) => s.topic))) {
    const status = statuses.get(topic);
    if (status && status.state !== 'streaming' && status.message) {
      notes.push(status.message);
    }
  }
  for (const { s, buffer } of plotted) {
    if (buffer.length > 0 && !buffer.numbers) {
      notes.push(`No number at ${s.path} in its messages`);
    }
  }
  for (const line of invalid) {
    notes.push(
      parseSeries(line).series.length > 0
        ? `${MAX_SERIES} series at most: ${line} is not plotted`
        : `Not a series: “${line}” (a topic, a dot and its field: /odom.twist.twist.linear.x)`,
    );
  }
  if (config.scale === 'fixed' && !range) {
    notes.push('Fixed scale: its maximum must be above its minimum');
  }

  const when = view.live ? `of the last ${spanText(view.span)}` : `from ${clockTime(from, 1000)} to ${clockTime(to, 1000)}`;
  const label = `Plot ${when}: ${plotted.map(({ s, buffer }) => `${seriesName(s)} ${valueText(buffer.valueAt(to))}`).join('; ')}`;

  const exportCsv = () => {
    const span = viewSpan(viewRef.current, chartNow(connection));
    const columns = plotted.map(({ s, buffer }) => ({ name: seriesName(s), topic: s.topic, buffer }));
    downloadText(exportFileName('plot', connection.hostname, 'csv'), csvText(columns, span.from, span.to), 'text/csv');
  };

  return {
    series,
    // With their colours, those hidden too; now, or where it is paused
    legend: plotted.map(({ s, color, buffer }) => ({
      path: s.path,
      name: seriesName(s),
      color,
      on: !hidden.has(s.path),
      value: valueText(buffer.valueAt(to)),
    })),
    toggle: (path: string) =>
      setHidden((previous) => {
        const next = new Set(previous);
        if (!next.delete(path)) {
          next.add(path);
        }
        return next;
      }),
    notes,
    sampled,
    pause: () => setView({ live: false, ...viewSpan(viewRef.current, chartNow(connection)) }),
    goLive: () => setView({ live: true, span: liveSpan.current }),
    exportCsv,
    view,
    // The chart's
    chart: { series: shown, view, onView: setView, defaultSpan, range, label, message: sampled ? null : 'Waiting for messages…' },
  };
}

export const plot: WidgetBase<PlotConfig> = {
  type: 'plot',
  name: 'Plot',
  description: 'Numbers of any topic over time: odometry, a battery’s voltage, joints’ efforts. Paused, zoomed, exported as CSV.',
  icon: PlotIcon,
  defaultSize: { w: 6, h: 4 },
  minSize: { w: 3, h: 3 },
  roomy: true,
  properties: [
    {
      key: 'series',
      label: 'Series',
      kind: 'text',
      default: '',
      placeholder: '/odom.twist.twist.linear.x\n/battery_state.voltage Battery\n/joint_states.effort[2] elbow',
      help: `One a line, ${MAX_SERIES} at most: the topic, a dot and its field (list items by their index), then a label if you like. Also chosen in the widget`,
    },
    {
      key: 'window',
      label: 'Time shown (s)',
      kind: 'number',
      default: 30,
      min: 1,
      max: BUFFER_MS / 1000,
      step: 1,
      help: 'Live. Drag across the plot to zoom in, the wheel zooms, Shift+wheel scrolls, a double click goes back live',
    },
    {
      key: 'scale',
      label: 'Scale',
      kind: 'select',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Fitted to what is shown' },
        { value: 'fixed', label: 'Fixed' },
      ],
    },
    { key: 'min', label: 'Minimum', kind: 'number', default: 0, visible: (config) => config.scale === 'fixed' },
    { key: 'max', label: 'Maximum', kind: 'number', default: 1, visible: (config) => config.scale === 'fixed' },
  ],
};
