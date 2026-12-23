// The drawing of the plot's chart, on a page's canvas or a phone's: its
// series' lines on one value axis, over the span of time of its view

import type { Connection } from '../../connection.ts';
import type { Context2D } from '../surface.ts';
import {
  pointsIn,
  relativeTime,
  tickText,
  timeTicks,
  valueText,
  valueTicks,
  viewSpan,
  type SeriesBuffer,
  type View,
} from './model.ts';

export interface ChartSeries {
  key: string;
  name: string;
  // Its colour's custom property: --plot-1
  color: string;
  buffer: SeriesBuffer;
}

// Live, the right edge is this much before now: the latest samples, sent
// every SAMPLES_PERIOD_MS, reach it
const LAG_MS = 150;
const PAD = { top: 8, right: 10, bottom: 20 };

// Of the server the connection reaches
export function chartNow(connection: Connection): number {
  return connection.serverNow() - LAG_MS;
}

export interface PlotColors {
  series: Map<string, string>;
  text: string;
  grid: string;
  axis: string;
  crosshair: string;
  selection: string;
  surface: string;
  font: string;
}

// Where things were put: the pointer's times are read from it
export interface Frame {
  left: number;
  right: number;
  top: number;
  bottom: number;
  from: number;
  to: number;
}

// The series' values at the pointer
export interface Reading {
  x: number;
  time: string;
  values: string[];
}

export interface PlotPicture {
  series: ChartSeries[];
  view: View;
  // Of the value axis, fixed; null: fitted to what is shown
  range: { min: number; max: number } | null;
  now: number;
  // A time in ms of a view not live, written for a tick or the pointer
  timeText: (at: number, step: number) => string;
  colors: PlotColors;
  // Where it is, across
  pointer: number | null;
  // What is being dragged over
  chosen: { from: number; to: number } | null;
}

// Nothing where there is no room for it
export function paintPlot(
  context: Context2D,
  width: number,
  height: number,
  { series, view, range, now, timeText, colors, pointer, chosen }: PlotPicture,
): { frame: Frame; reading: Reading | null } | null {
  if (width < 40 || height < 40) {
    return null;
  }
  context.font = colors.font;
  const { from, to } = viewSpan(view, now);
  const [top, bottom] = [PAD.top, height - PAD.bottom];
  // The columns are about the plot's width, before the axis' labels are
  // measured
  const drawn = series.map((s) => ({ s, points: pointsIn(s.buffer, from, to, Math.max(1, Math.round(width))) }));
  let [low, high] = [Infinity, -Infinity];
  if (range) {
    [low, high] = [range.min, range.max];
  } else {
    for (const { points } of drawn) {
      for (const value of points.values) {
        if (!Number.isNaN(value)) {
          low = Math.min(low, value);
          high = Math.max(high, value);
        }
      }
    }
  }
  // Fixed, from and to its own values
  const fitted = valueTicks(low, high, Math.max(2, Math.floor((bottom - top) / 36)));
  const axis = range ? { ...fitted, min: low, max: high } : fitted;
  const ticks = axis.ticks.filter((tick) => tick >= axis.min - 1e-9 && tick <= axis.max + 1e-9);
  const left = Math.ceil(Math.max(...ticks.map((tick) => context.measureText(tickText(tick, axis.step)).width), 0)) + 12;
  const right = width - PAD.right;
  const frame = { left, right, top, bottom, from, to };
  const x = (at: number) => left + ((at - from) / (to - from)) * (right - left);
  const y = (value: number) => bottom - ((value - axis.min) / (axis.max - axis.min)) * (bottom - top);

  // The grid, hairlines; the axes' labels
  context.lineWidth = 1;
  context.fillStyle = colors.text;
  context.textBaseline = 'middle';
  context.textAlign = 'right';
  for (const tick of ticks) {
    const at = Math.round(y(tick)) + 0.5;
    context.strokeStyle = colors.grid;
    context.beginPath();
    context.moveTo(left, at);
    context.lineTo(right, at);
    context.stroke();
    context.fillText(tickText(tick, axis.step), left - 6, at);
  }
  const times = timeTicks(from, to, Math.max(2, Math.floor((right - left) / 80)), view.live);
  context.textBaseline = 'top';
  for (const tick of times.ticks) {
    const at = Math.round(x(tick)) + 0.5;
    context.strokeStyle = colors.grid;
    context.beginPath();
    context.moveTo(at, top);
    context.lineTo(at, bottom);
    context.stroke();
    const text = view.live ? relativeTime(to - tick, times.step) : timeText(tick, times.step);
    const textWidth = context.measureText(text).width;
    context.textAlign = 'left';
    context.fillText(text, Math.min(width - textWidth - 2, Math.max(left, at - textWidth / 2)), bottom + 5);
  }
  context.strokeStyle = colors.axis;
  context.beginPath();
  context.moveTo(left, bottom + 0.5);
  context.lineTo(right, bottom + 0.5);
  context.stroke();

  // The lines, broken where there is no value; a lone sample a dot
  context.save();
  context.beginPath();
  context.rect(left, top - 2, right - left, bottom - top + 4);
  context.clip();
  context.lineWidth = 2;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  for (const { s, points } of drawn) {
    const color = colors.series.get(s.color) ?? colors.text;
    context.strokeStyle = color;
    context.fillStyle = color;
    context.beginPath();
    const dots: number[] = [];
    let run = 0;
    const dot = (index: number) => {
      if (run === 1) {
        dots.push(index);
      }
    };
    for (let index = 0; index < points.times.length; index++) {
      const value = points.values[index];
      if (Number.isNaN(value)) {
        dot(index - 1);
        run = 0;
        continue;
      }
      const [px, py] = [x(points.times[index]), y(value)];
      if (run === 0) {
        context.moveTo(px, py);
      } else {
        context.lineTo(px, py);
      }
      run++;
    }
    dot(points.times.length - 1);
    context.stroke();
    context.beginPath();
    for (const index of dots) {
      context.moveTo(x(points.times[index]) + 2, y(points.values[index]));
      context.arc(x(points.times[index]), y(points.values[index]), 2, 0, 2 * Math.PI);
    }
    context.fill();
  }
  context.restore();

  // What is being dragged over
  if (chosen) {
    context.fillStyle = colors.selection;
    context.beginPath();
    context.rect(Math.min(chosen.from, chosen.to), top, Math.abs(chosen.to - chosen.from), bottom - top);
    context.fill();
  }

  // The values at the pointer: a crosshair and markers
  if (pointer === null || pointer < left || pointer > right || chosen || series.length === 0) {
    return { frame, reading: null };
  }
  const at = from + ((pointer - left) / (right - left)) * (to - from);
  context.strokeStyle = colors.crosshair;
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(Math.round(pointer) + 0.5, top);
  context.lineTo(Math.round(pointer) + 0.5, bottom);
  context.stroke();
  const values = series.map((s) => s.buffer.valueAt(at));
  values.forEach((value, index) => {
    if (value !== null && value >= axis.min && value <= axis.max) {
      context.beginPath();
      context.arc(pointer, y(value), 4, 0, 2 * Math.PI);
      context.fillStyle = colors.series.get(series[index].color) ?? colors.text;
      context.strokeStyle = colors.surface;
      context.lineWidth = 2;
      context.stroke();
      context.fill();
    }
  });
  const span = to - from;
  const step = span < 2000 ? 1 : span < 20_000 ? 10 : span < 200_000 ? 100 : 1000;
  return {
    frame,
    reading: {
      x: pointer,
      time: view.live ? relativeTime(to - at, step).replace('now', 'Now') : timeText(at, step),
      values: values.map((value) => valueText(value ?? null)),
    },
  };
}

export function shareOf({ left, right }: Frame, x: number): number {
  return Math.min(1, Math.max(0, (x - left) / (right - left)));
}
