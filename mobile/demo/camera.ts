// What the demo robot's camera sees: each column of the picture is what a ray
// crosses, the farthest first

import { png } from './png.ts';
import { BOXES, crossing, type Pose } from './world.ts';

export const PICTURE = { width: 288, height: 176 };
// On the robot
export const CAMERA = { x: 0.12, z: 0.62 };
const FIELD = (76 * Math.PI) / 180;
// Colours of the boxes (COLORS), then the floor's two and the ceiling's
const COLORS = [
  [214, 219, 226],
  [190, 202, 216],
  [176, 124, 78],
  [122, 104, 150],
  [70, 122, 168],
  [206, 158, 74],
  [54, 190, 140],
  [78, 148, 76],
  [150, 142, 132],
  [132, 124, 116],
  [232, 235, 239],
];
const FLOOR = 8;
const CEILING = 10;
// From bright to dark
const SHADES = 20;
const FAR = 15;

const PALETTE = new Uint8Array(COLORS.length * SHADES * 3);
COLORS.forEach((color, c) => {
  for (let shade = 0; shade < SHADES; shade++) {
    const light = 1 - (shade / SHADES) * 0.75;
    color.forEach((value, i) => (PALETTE[(c * SHADES + shade) * 3 + i] = Math.round(value * light)));
  }
});

const shaded = (color: number, distance: number, more = 0) =>
  color * SHADES + Math.min(SHADES - 1, Math.floor((distance / FAR) * SHADES) + more);

export function picture(pose: Pose): Uint8Array {
  const { width, height } = PICTURE;
  const pixels = new Uint8Array(width * height);
  const focal = width / 2 / Math.tan(FIELD / 2);
  const horizon = Math.round(height * 0.42);
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  const eyeX = pose.x + CAMERA.x * cos;
  const eyeY = pose.y + CAMERA.x * sin;

  for (let y = 0; y < height; y++) {
    if (y <= horizon) {
      pixels.fill(CEILING * SHADES + Math.min(SHADES - 1, 2 + Math.floor((y / horizon) * 5)), y * width, (y + 1) * width);
      continue;
    }
    // The floor's tiles, half a metre wide: along the row, a straight line
    const ahead = (CAMERA.z * focal) / (y - horizon);
    const light = Math.min(SHADES - 1, Math.floor((ahead / FAR) * SHADES));
    const step = ahead / focal;
    // From the left, which is along the robot's y
    // In tiles, and far from 0, where | 0 rounds down as Math.floor does: called
    // for each pixel, that is slow on a phone
    let tx = (eyeX + ahead * cos - (width / 2) * step * sin) * 2 + 4096;
    let ty = (eyeY + ahead * sin + (width / 2) * step * cos) * 2 + 4096;
    const across = step * sin * 2;
    const along = step * cos * 2;
    const even = FLOOR * SHADES + light;
    const odd = even + SHADES;
    for (let to = y * width, end = to + width; to < end; to++) {
      pixels[to] = ((tx | 0) + (ty | 0)) & 1 ? odd : even;
      tx += across;
      ty -= along;
    }
  }

  const hits: { near: number; far: number; side: boolean; height: number; color: number }[] = [];
  for (let x = 0; x < width; x++) {
    // Along the camera's axis a ray goes 1, whatever its angle: no fisheye
    const across = (width / 2 - x) / focal;
    const dx = cos - across * sin;
    const dy = sin + across * cos;
    hits.length = 0;
    let walled = Infinity;
    for (const box of BOXES) {
      const hit = crossing(box, eyeX, eyeY, dx, dy);
      if (hit) {
        hits.push({ ...hit, height: box.height, color: box.color });
        // Nothing is seen over a wall
        if (box.height > 2 && hit.near < walled) {
          walled = hit.near;
        }
      }
    }
    hits.sort((a, b) => b.near - a.near);
    for (const { near, far, side, height: tall, color } of hits) {
      if (near > walled) {
        continue;
      }
      const span = (from: number, to: number, value: number) => {
        for (let y = Math.max(0, from), end = Math.min(height, to); y < end; y++) {
          pixels[y * width + x] = value;
        }
      };
      const row = (z: number, distance: number) => Math.round(horizon + ((CAMERA.z - z) * focal) / distance);
      // Its top, if seen from above
      if (tall < CAMERA.z) {
        span(row(tall, far), row(tall, near), shaded(color, near));
      }
      const foot = row(0, near);
      span(row(tall, near), foot, shaded(color, near, side ? 3 : 1));
      if (tall > 2) {
        span(row(0.09, near), foot, shaded(color, near, side ? 8 : 6));
      }
    }
  }
  return png(width, height, pixels, PALETTE);
}
