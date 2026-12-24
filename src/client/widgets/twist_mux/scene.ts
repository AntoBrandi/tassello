// A Twist Mux's diagram as it is now, over its layout (model.ts), and the
// messages moving in it: drawn by the page (MuxDiagram.tsx) and by phones
// (mobile/src/widgets/TwistMuxWidget.tsx).

import type { MuxFate, MuxInput, TwistMuxState } from '../../../shared/twist_mux.ts';
import {
  displayOrder,
  inputStatus,
  lockLine,
  pointAt,
  polyline,
  sampleFates,
  type InputStatus,
  type MuxLayout,
  type Point,
  type Polyline,
} from './model.ts';

export interface MuxScene {
  state: TwistMuxState;
  layout: MuxLayout;
  // The inputs, the highest priority first, and what each is doing
  ordered: MuxInput[];
  statuses: InputStatus[];
  // That of the input that has the priority, -1 without one
  lane: number;
  // Its messages pass
  passing: boolean;
  // Where the mux's arm points: that input's pin, else open
  armEnd: Point;
  // The wire of the other publishers of its output, which reach the output's
  // from above it; null: there are none
  bypass: [Point, Point] | null;
  // Where the mux's name goes: over the slanted bottom of its shape
  labelY: number;
  // Where the line under the inputs that the locks leave is; null: no line
  lineY: number | null;
}

export function muxScene(state: TwistMuxState, layout: MuxLayout, now: number): MuxScene {
  const ordered = displayOrder(state.inputs).map((i) => state.inputs[i]);
  const statuses = ordered.map((input) => inputStatus(input, state, now));
  const lane = state.selected === null ? -1 : ordered.findIndex(({ name }) => name === state.selected);
  const { mux, outPin, output, inputs } = layout;
  const line = lockLine(ordered, state.lockPriority);
  return {
    state,
    layout,
    ordered,
    statuses,
    lane,
    passing: lane >= 0 && statuses[lane].kind === 'passing',
    armEnd:
      lane >= 0
        ? layout.inputWires[lane][1]
        : { x: mux.x1 - (mux.x1 - mux.x0) * 0.5, y: outPin.y - Math.min(18, (mux.bottom - mux.top) / 4) },
    labelY: mux.bottom - Math.max(8, mux.slant * 0.75 + 4),
    bypass: state.output.publishers.length > 0 ? bypassOf(layout) : null,
    lineY:
      line === null ? null : line === 0 ? inputs[0].y - 4 : (inputs[line - 1].y + inputs[line - 1].h + inputs[line].y) / 2,
  };

  function bypassOf({ narrow, outputPath }: MuxLayout): [Point, Point] {
    if (narrow) {
      const x = output.x + output.w / 2;
      return [{ x, y: output.y - 18 }, { x, y: output.y }];
    }
    const wire = polyline(outputPath);
    const to = pointAt(wire, wire.total / 2);
    return [{ x: to.x, y: to.y - 34 }, to];
  }
}

// ── The messages ─────────────────────────────────────────────────────────────

const SPEED_PX_S = 210;
const MIN_TRAVEL_MS = 380;
// Of a message stopped at the mux: it bursts; of the others, which vanish
const STOP_MS = 420;
const VANISH_MS = 160;
const APPEAR_MS = 80;
// Messages drawn a second at most, per wire, and at once: a 50 Hz topic is
// shown as a steady stream, not a line
const DOTS_PER_S = 9;
const DOTS_BURST = 3;
const MAX_DOTS = 260;
// Spread over the update's interval, as they came
const SPREAD_MS = 100;
const DOT_R = 3.6;
// A dot due longer ago than this is not drawn
const STALE_MS = 400;
// Of the arm, swinging to its input
const SWING_MS = 70;

export type DotKind = MuxFate | 'lock-on' | 'lock-off' | 'other';

interface Path {
  line: Polyline;
  // At the end of its line, at the mux
  stops: boolean;
}

// A message on its way
export interface Dot extends Path {
  kind: DotKind;
  start: number;
  travel: number;
  // Now
  x: number;
  y: number;
  r: number;
  opacity: number;
  // Stopped at the mux: a ring
  burst: boolean;
}

export class MuxFlow {
  readonly dots: Dot[] = [];
  // Where the arm's end is, null before the first step
  arm: Point | null = null;
  private due: (Path & { at: number; kind: DotKind })[] = [];
  private readonly budgets = new Map<string, { tokens: number; at: number }>();
  private last: number | null = null;

  // The messages of an update that came at that time, each to go along its wire
  // as it came: those that pass on through the arm to the output, the others up
  // to the mux
  add({ state, layout, ordered, bypass }: MuxScene, at: number): void {
    const rest = layout.outputPath.slice(1);
    const queue = (kinds: DotKind[], path: (kind: DotKind) => Path) => {
      kinds.forEach((kind, i) => this.due.push({ at: at + (i * SPREAD_MS) / kinds.length, kind, ...path(kind) }));
    };
    ordered.forEach(({ name, flow }, i) => {
      const count = flow.passed + flow.outranked + flow.locked + flow.dropped;
      if (count === 0) {
        return;
      }
      const [from, pin] = layout.inputWires[i];
      queue(sampleFates(flow, this.take(`input ${name}`, count, at)), (kind) =>
        kind === 'passed'
          ? { line: polyline([from, pin, layout.outPin, ...rest]), stops: false }
          : { line: polyline([from, pin]), stops: true },
      );
    });
    state.locks.forEach(({ name, flow }, i) => {
      const count = flow.on + flow.off;
      if (count === 0 || !layout.lockPaths[i]) {
        return;
      }
      const n = this.take(`lock ${name}`, count, at);
      const kinds = Array.from({ length: n }, (_, k): DotKind =>
        Math.floor(((k + 0.5) * count) / n) < flow.on ? 'lock-on' : 'lock-off',
      );
      queue(kinds, () => ({ line: polyline(layout.lockPaths[i]), stops: true }));
    });
    const { other } = state.output.flow;
    if (other > 0 && bypass) {
      const n = this.take('other', other, at);
      queue(Array<DotKind>(n).fill('other'), () => ({ line: polyline([...bypass, ...(layout.narrow ? [] : rest)]), stops: false }));
    }
  }

  // On to that time. false: nothing moves any more, until the next messages or
  // another scene.
  step({ armEnd }: MuxScene, t: number): boolean {
    const near = 1 - Math.exp(-Math.min(100, t - (this.last ?? t)) / SWING_MS);
    this.last = t;
    const arm = this.arm ?? armEnd;
    this.arm = { x: arm.x + (armEnd.x - arm.x) * near, y: arm.y + (armEnd.y - arm.y) * near };
    const swings = Math.hypot(armEnd.x - this.arm.x, armEnd.y - this.arm.y) > 0.2;
    if (!swings) {
      this.arm = armEnd;
    }
    for (const { at, kind, line, stops } of this.due.filter((each) => each.at <= t)) {
      // Late (the page was busy, or hidden): skipped, not bunched
      if (this.dots.length < MAX_DOTS && t - at <= STALE_MS) {
        const travel = Math.max(MIN_TRAVEL_MS, (line.total / SPEED_PX_S) * 1000);
        this.dots.push({ kind, line, stops, start: at, travel, x: 0, y: 0, r: DOT_R, opacity: 0, burst: false });
      }
    }
    this.due = this.due.filter((each) => each.at > t);
    for (let i = this.dots.length - 1; i >= 0; i--) {
      if (!move(this.dots[i], t)) {
        this.dots.splice(i, 1);
      }
    }
    return swings || this.dots.length > 0 || this.due.length > 0;
  }

  clear(): void {
    this.dots.length = 0;
    this.due = [];
    this.last = null;
  }

  // A wire's share of the dots to draw: DOTS_PER_S, in bursts of DOTS_BURST
  private take(wire: string, wanted: number, at: number): number {
    const budget = this.budgets.get(wire) ?? { tokens: DOTS_BURST, at };
    budget.tokens = Math.min(DOTS_BURST, budget.tokens + ((at - budget.at) / 1000) * DOTS_PER_S);
    budget.at = at;
    const granted = Math.min(wanted, Math.floor(budget.tokens));
    budget.tokens -= granted;
    this.budgets.set(wire, budget);
    return granted;
  }
}

// Along its line, then, at its end, bursting or vanishing. false: it is gone.
function move(dot: Dot, t: number): boolean {
  const elapsed = t - dot.start;
  const { x, y } = pointAt(dot.line, (Math.min(elapsed, dot.travel) / dot.travel) * dot.line.total);
  dot.x = x;
  dot.y = y;
  dot.opacity = Math.min(1, elapsed / APPEAR_MS);
  if (elapsed > dot.travel) {
    const after = (elapsed - dot.travel) / (dot.stops ? STOP_MS : VANISH_MS);
    if (after >= 1) {
      return false;
    }
    dot.opacity = 1 - after;
    dot.r = dot.stops ? DOT_R * (1 + after * 1.6) : DOT_R * (1 - after * 0.5);
    dot.burst = dot.stops;
  }
  return true;
}
