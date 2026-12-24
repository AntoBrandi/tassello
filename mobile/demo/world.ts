// The demo robot's world: a floor of rooms and furniture, all of them boxes
// along the axes, seen by a lidar and a camera

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  // Off the floor, in metres
  height: number;
  // Of PALETTE (camera.ts)
  color: number;
}

export interface Pose {
  x: number;
  y: number;
  yaw: number;
}

export const WIDTH = 14;
export const HEIGHT = 10;
const WALL = 0.15;
const WALL_HEIGHT = 2.4;

export const COLORS = { wall: 0, inner: 1, wood: 2, shelf: 3, sofa: 4, crate: 5, dock: 6, plant: 7 } as const;

const wall = (x: number, y: number, w: number, h: number, color: number = COLORS.inner): Box => ({ x, y, w, h, height: WALL_HEIGHT, color });

export const BOXES: readonly Box[] = [
  wall(0, 0, WIDTH, WALL, COLORS.wall),
  wall(0, HEIGHT - WALL, WIDTH, WALL, COLORS.wall),
  wall(0, 0, WALL, HEIGHT, COLORS.wall),
  wall(WIDTH - WALL, 0, WALL, HEIGHT, COLORS.wall),
  // Between the hall and the two rooms, with a door to each
  wall(8, 0, WALL, 2),
  wall(8, 3.3, WALL, 3.6),
  wall(8, 8.2, WALL, 1.8),
  // Between the two rooms, with a door
  wall(8, 5, 3, WALL),
  wall(12.3, 5, 1.7, WALL),
  // The kitchen's corner
  wall(0, 6.4, 2.6, WALL),
  // Furniture
  { x: 2.4, y: 2.6, w: 1.8, h: 0.9, height: 0.74, color: COLORS.wood },
  { x: 5.4, y: 4.2, w: 0.8, h: 0.8, height: 0.45, color: COLORS.wood },
  { x: 5.1, y: 5.6, w: 1.9, h: 0.8, height: 0.7, color: COLORS.sofa },
  { x: 3.6, y: 9.4, w: 2.4, h: 0.45, height: 1.8, color: COLORS.shelf },
  { x: 0.15, y: 9.2, w: 1.6, h: 0.65, height: 0.9, color: COLORS.wood },
  { x: 9.8, y: 0.15, w: 2.6, h: 0.45, height: 1.9, color: COLORS.shelf },
  { x: 12.9, y: 2, w: 0.7, h: 0.7, height: 0.7, color: COLORS.crate },
  { x: 12.9, y: 2.8, w: 0.7, h: 0.7, height: 1.2, color: COLORS.crate },
  { x: 10.2, y: 7.4, w: 1.6, h: 1, height: 0.74, color: COLORS.wood },
  { x: 13.3, y: 9.3, w: 0.45, h: 0.45, height: 1.3, color: COLORS.plant },
  { x: 7.3, y: 0.3, w: 0.45, h: 0.45, height: 1.3, color: COLORS.plant },
  // The dock, where it starts
  { x: 0.15, y: 0.9, w: 0.2, h: 0.6, height: 0.4, color: COLORS.dock },
];

export const DOCK: Pose = { x: 0.75, y: 1.2, yaw: 0 };

// Where a ray from (x, y) along (dx, dy) goes in and out of a box, as
// distances; null: it misses it, or starts in it
export function crossing(box: Box, x: number, y: number, dx: number, dy: number): { near: number; far: number; side: boolean } | null {
  const ix = 1 / (dx || 1e-9);
  const iy = 1 / (dy || 1e-9);
  const x0 = (box.x - x) * ix;
  const x1 = (box.x + box.w - x) * ix;
  const y0 = (box.y - y) * iy;
  const y1 = (box.y + box.h - y) * iy;
  const nearX = x0 < x1 ? x0 : x1;
  const nearY = y0 < y1 ? y0 : y1;
  const near = nearX > nearY ? nearX : nearY;
  const far = Math.min(x0 > x1 ? x0 : x1, y0 > y1 ? y0 : y1);
  // side: through one of its faces across x
  return near > 0 && near < far ? { near, far, side: nearX > nearY } : null;
}

// How far it is clear, for what looks from this high: lower boxes are not seen
export function clearance(x: number, y: number, angle: number, from: number, most: number): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  let nearest = most;
  for (const box of BOXES) {
    if (box.height > from) {
      const hit = crossing(box, x, y, dx, dy);
      if (hit && hit.near < nearest) {
        nearest = hit.near;
      }
    }
  }
  return nearest;
}

// Whether a disc touches something
export function touches(x: number, y: number, radius: number): boolean {
  return BOXES.some((box) => {
    const dx = x - Math.min(Math.max(x, box.x), box.x + box.w);
    const dy = y - Math.min(Math.max(y, box.y), box.y + box.h);
    return dx * dx + dy * dy < radius * radius;
  });
}
