// The Twist Mux's wires, its mux and the messages moving, under its cards: what
// the page draws in SVG (src/client/widgets/twist_mux/MuxDiagram.tsx)

import { PAD, type InputKind, type Point } from '../../../../src/client/widgets/twist_mux/model.ts';
import type { DotKind, MuxFlow, MuxScene } from '../../../../src/client/widgets/twist_mux/scene.ts';
import type { Context2D } from '../../../../src/client/widgets/surface.ts';
import type { Theme } from '../../theme.ts';

interface Stroke {
  color: string;
  width?: number;
  dash?: number[];
  opacity?: number;
}

// flow: null, nothing moves
export function drawMux(context: Context2D, ratio: number, scene: MuxScene, flow: MuxFlow | null, theme: Theme): void {
  const { state, layout, ordered, statuses, lane, passing, armEnd, bypass, labelY, lineY } = scene;
  const { mux, outPin } = layout;
  const { ok: pass, error: locked, warn } = theme.levels;
  const muted = theme.textMuted;
  context.setTransform({ a: ratio, b: 0, c: 0, d: ratio, e: 0, f: 0 });
  context.lineCap = 'round';
  context.lineJoin = 'round';

  const stroke = (points: Point[], { color, width = 2, dash = [], opacity = 1 }: Stroke, closed = false) => {
    context.strokeStyle = faded(color, opacity);
    context.lineWidth = width;
    context.setLineDash(dash);
    trace(context, points, closed);
    context.stroke();
  };
  const circle = ({ x, y }: Point, r: number, fill: string, ring?: Stroke) => {
    context.beginPath();
    context.arc(x, y, r, 0, 2 * Math.PI);
    context.fillStyle = fill;
    context.fill();
    if (ring) {
      context.strokeStyle = faded(ring.color, ring.opacity ?? 1);
      context.lineWidth = ring.width ?? 1.5;
      context.setLineDash([]);
      context.stroke();
    }
  };
  const word = (text: string, y: number) => {
    context.fillStyle = muted;
    context.fillText(text, (mux.x0 + mux.x1) / 2, y);
  };

  const wires: Record<InputKind, Stroke> = {
    passing: { color: pass, width: 3 },
    holding: { color: pass, dash: [2, 5] },
    blocked: { color: muted },
    standby: { color: theme.borderStrong },
    locked: { color: locked, dash: [6, 4], opacity: 0.75 },
    idle: { color: theme.border, dash: [3, 5] },
    never: { color: theme.border, dash: [3, 5] },
  };
  state.locks.forEach((lock, i) => {
    if (layout.lockPaths[i]) {
      stroke(layout.lockPaths[i], lock.locked ? { color: locked, width: 2.5 } : { color: theme.borderStrong, dash: [4, 4] });
    }
  });
  ordered.forEach((_, i) => stroke(layout.inputWires[i], wires[statuses[i].kind]));
  if (lineY !== null) {
    stroke([{ x: PAD, y: lineY }, { x: mux.x0, y: lineY }], { color: locked, width: 1.5, dash: [6, 4] });
  }
  stroke(layout.outputPath, { color: passing ? pass : theme.borderStrong, width: 3 });
  if (bypass) {
    stroke(bypass, { color: warn, dash: [4, 3] });
  }

  const shape = [
    { x: mux.x0, y: mux.top },
    { x: mux.x1, y: mux.top + mux.slant },
    { x: mux.x1, y: mux.bottom - mux.slant },
    { x: mux.x0, y: mux.bottom },
  ];
  trace(context, shape, true);
  context.fillStyle = theme.surface2;
  context.fill();
  stroke(shape, { color: state.lockPriority > 0 ? locked : muted, ...(state.found ? {} : { dash: [5, 4], opacity: 0.6 }) }, true);
  ordered.forEach((_, i) => {
    const on = i === lane;
    circle(layout.inputWires[i][1], 3.2, on ? pass : theme.surface, { color: on ? pass : muted });
  });
  stroke([outPin, flow?.arm ?? armEnd], { color: lane >= 0 ? pass : muted, width: 3.5, opacity: passing ? 1 : 0.65 });
  circle(outPin, 4, passing ? pass : theme.surface, { color: passing ? pass : muted });
  context.font = 'bold 9px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  word('MUX', labelY);
  if (!state.found) {
    word('off', (mux.top + mux.bottom) / 2);
  }

  const kinds: Record<DotKind, string> = {
    passed: pass,
    outranked: muted,
    dropped: muted,
    'lock-off': muted,
    locked,
    'lock-on': locked,
    other: warn,
  };
  for (const { kind, x, y, r, opacity, burst } of flow?.dots ?? []) {
    const color = kinds[kind];
    circle({ x, y }, r, faded(color, burst ? 0.2 * opacity : opacity), burst ? { color, opacity } : undefined);
  }
}

function trace(context: Context2D, points: Point[], closed: boolean): void {
  context.beginPath();
  points.forEach(({ x, y }, i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
  if (closed) {
    context.closePath();
  }
}

// #rrggbb; in few steps, each colour being kept once made
export function faded(color: string, opacity: number): string {
  if (opacity >= 1) {
    return color;
  }
  const alpha = Math.round(Math.max(0, opacity) * 16) * 16;
  return `${color}${Math.min(255, alpha).toString(16).padStart(2, '0')}`;
}
