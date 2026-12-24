// The demo robot's way to where it is sent: the shortest on a grid (A*), kept
// clear of what is around, then with its corners cut where nothing is there

import { HEIGHT, touches, WIDTH } from './world.ts';

const CELL = 0.1;
const COLUMNS = Math.round(WIDTH / CELL);
const ROWS = Math.round(HEIGHT / CELL);

export interface Point {
  x: number;
  y: number;
}

// Of a robot of this radius: which cells its centre may be in
function freeCells(radius: number): Uint8Array {
  const free = new Uint8Array(COLUMNS * ROWS);
  for (let i = 0; i < free.length; i++) {
    free[i] = touches(((i % COLUMNS) + 0.5) * CELL, (Math.floor(i / COLUMNS) + 0.5) * CELL, radius) ? 0 : 1;
  }
  return free;
}

const cellOf = ({ x, y }: Point) =>
  Math.min(Math.max(Math.floor(y / CELL), 0), ROWS - 1) * COLUMNS + Math.min(Math.max(Math.floor(x / CELL), 0), COLUMNS - 1);
const centreOf = (cell: number): Point => ({ x: ((cell % COLUMNS) + 0.5) * CELL, y: (Math.floor(cell / COLUMNS) + 0.5) * CELL });

export class Planner {
  private readonly radius: number;
  private readonly free: Uint8Array;

  constructor(radius: number) {
    this.radius = radius;
    this.free = freeCells(radius);
  }

  // null: there is no way, or no room there
  plan(from: Point, to: Point): Point[] | null {
    const { free } = this;
    const goal = cellOf(to);
    // Too close to something: from the nearest cell it may be in
    const start = this.nearestFree(cellOf(from));
    if (!free[goal] || start < 0) {
      return null;
    }
    const cost = new Float32Array(free.length).fill(Infinity);
    const before = new Int32Array(free.length).fill(-1);
    const closed = new Uint8Array(free.length);
    const aim = centreOf(goal);
    const left = (cell: number) => {
      const { x, y } = centreOf(cell);
      return Math.hypot(aim.x - x, aim.y - y) / CELL;
    };
    // By how long the way through each would be: few enough for buckets
    const buckets: number[][] = [];
    const add = (cell: number) => (buckets[Math.floor((cost[cell] + left(cell)) * 4)] ??= []).push(cell);
    cost[start] = 0;
    add(start);
    for (let bucket = 0; bucket < buckets.length; bucket++) {
      for (let cell = buckets[bucket]?.pop(); cell !== undefined; cell = buckets[bucket]?.pop()) {
        if (cell === goal) {
          return this.straightened(this.trace(before, goal), from, to);
        }
        if (closed[cell]) {
          continue;
        }
        closed[cell] = 1;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            // The outer walls keep it off the grid's edge
            const next = cell + dy * COLUMNS + dx;
            const longer = cost[cell] + (dx && dy ? Math.SQRT2 : 1);
            if (free[next] && !closed[next] && longer < cost[next]) {
              cost[next] = longer;
              before[next] = cell;
              add(next);
              bucket = Math.min(bucket, Math.floor((longer + left(next)) * 4));
            }
          }
        }
      }
    }
    return null;
  }

  private nearestFree(cell: number): number {
    const at = centreOf(cell);
    let nearest = -1;
    let least = Infinity;
    this.free.forEach((free, i) => {
      const { x, y } = centreOf(i);
      const away = free ? Math.hypot(x - at.x, y - at.y) : Infinity;
      if (away < least) {
        nearest = i;
        least = away;
      }
    });
    return nearest;
  }

  private trace(before: Int32Array, goal: number): Point[] {
    const way: Point[] = [];
    for (let cell = goal; cell >= 0; cell = before[cell]) {
      way.push(centreOf(cell));
    }
    return way.reverse();
  }

  private straightened(way: Point[], from: Point, to: Point): Point[] {
    const points = [...way.slice(0, -1), to];
    const kept: Point[] = [from];
    for (let i = 0; i < points.length - 1; ) {
      let next = points.length - 1;
      while (next > i + 1 && !this.clear(kept.at(-1)!, points[next])) {
        next--;
      }
      kept.push(points[next]);
      i = next;
    }
    return kept.length > 1 ? kept : [from, to];
  }

  private clear(a: Point, b: Point): boolean {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL / 2));
    for (let i = 1; i < steps; i++) {
      if (touches(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps, this.radius)) {
        return false;
      }
    }
    return true;
  }
}
