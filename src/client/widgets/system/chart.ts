// The lines of the system monitor's charts: the last minutes, on one scale
// from 0

import { HISTORY_MS, segments } from './model.ts';

export interface ChartPoint {
  at: number;
  values: (number | null)[];
}

export const CHART_HEIGHT = 56;

type Line = (readonly [x: number, y: number])[];

export interface Chart {
  // Those of the last minutes
  shown: ChartPoint[];
  // By series: unknown values break them
  lines: Line[][];
  x: (at: number) => number;
  y: (value: number) => number;
  // The time there
  at: (x: number) => number;
}

// end: the latest sample's time, the right edge
export function layOutChart(points: ChartPoint[], series: number, end: number, max: number, width: number): Chart {
  const start = end - HISTORY_MS;
  const shown = points.filter((point) => point.at >= start);
  const x = (at: number) => ((at - start) / HISTORY_MS) * width;
  const y = (value: number) => CHART_HEIGHT - 1 - (Math.min(max, Math.max(0, value)) / max) * (CHART_HEIGHT - 2);
  const lines = Array.from({ length: series }, (_, index) =>
    segments(shown)
      .flatMap((run) => {
        const parts: ChartPoint[][] = [[]];
        for (const point of run) {
          if (point.values[index] === null) {
            parts.push([]);
          } else {
            parts[parts.length - 1].push(point);
          }
        }
        return parts.filter((part) => part.length > 0);
      })
      .map((part) => part.map((point) => [x(point.at), y(point.values[index]!)] as const)),
  );
  return { shown, lines, x, y, at: (px) => start + (px / width) * HISTORY_MS };
}

// An SVG path's
export function linePath(line: Line): string {
  return line.length === 1 ? `M${line[0][0] - 1},${line[0][1]}h2` : `M${line.map(([px, py]) => `${px},${py}`).join('L')}`;
}

// Down to the axis
export function areaPath(line: Line): string {
  return `M${line[0][0]},${CHART_HEIGHT}${line.map(([px, py]) => `L${px},${py}`).join('')}L${line[line.length - 1][0]},${CHART_HEIGHT}Z`;
}
