// Where an image is in its view, moved and zoomed by fingers: one drags it,
// two pinch it, and it stays in sight

import type { Point } from '../../../../src/client/widgets/affine.ts';

// Of the image's own pixels, or of the view if that is more
const MAX_ZOOM = 16;

export interface Placed {
  x: number;
  y: number;
  // Of the view, a pixel of the image
  k: number;
}

export class PictureView {
  placed: Placed = { x: 0, y: 0, k: 1 };
  private readonly image: { width: number; height: number };
  private readonly fingers = new Map<number, Point>();
  private width = 0;
  private height = 0;

  constructor(image: { width: number; height: number }) {
    this.image = image;
  }

  private get fitted(): number {
    return Math.min(this.width / this.image.width, this.height / this.image.height);
  }

  // The view's size: the image is fitted to it, unless it was zoomed
  resize(width: number, height: number): void {
    const whole = this.width === 0 || this.placed.k === this.fitted;
    this.width = width;
    this.height = height;
    this.place(whole ? { x: 0, y: 0, k: this.fitted } : this.placed);
  }

  // Fitted, or, fitted already, at its size around the point
  toggle(point: Point): void {
    const { fitted } = this;
    if (this.placed.k !== fitted) {
      this.place({ x: 0, y: 0, k: fitted });
    } else {
      this.zoom(point, point, fitted < 1 ? 1 / fitted : 3);
    }
  }

  down(id: number, point: Point): void {
    this.fingers.set(id, point);
  }

  move(id: number, point: Point): void {
    if (!this.fingers.has(id)) {
      return;
    }
    const before = this.spread();
    this.fingers.set(id, point);
    const after = this.spread();
    this.zoom(before.centre, after.centre, before.distance > 0 ? after.distance / before.distance : 1);
  }

  up(id: number): void {
    this.fingers.delete(id);
  }

  // What was at one point is at the other
  private zoom(from: Point, to: Point, factor: number): void {
    const { x, y } = this.placed;
    const k = Math.min(Math.max(MAX_ZOOM, this.fitted), Math.max(this.fitted, this.placed.k * factor));
    const scale = k / this.placed.k;
    this.place({ k, x: to.x - (from.x - x) * scale, y: to.y - (from.y - y) * scale });
  }

  // In the middle while there is room around it, else over all of the view
  private place({ x, y, k }: Placed): void {
    const along = (at: number, view: number, size: number) => (size <= view ? (view - size) / 2 : Math.min(0, Math.max(view - size, at)));
    this.placed = { k, x: along(x, this.width, this.image.width * k), y: along(y, this.height, this.image.height * k) };
  }

  private spread(): { centre: Point; distance: number } {
    const points = [...this.fingers.values()];
    const centre = {
      x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
      y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
    };
    const [a, b] = points;
    return { centre, distance: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 };
  }
}
