// The view of a behavior tree's graph, for the inspector and the editor, on
// the page (pan_zoom.ts) and on phones: drag to pan, pinch to zoom, fit,
// bring nodes into view. It says where the layer of nodes goes as a whole. A
// press that does not move is a tap; one that moves pans, or drags what the
// graph says it drags (the editor's nodes). Points are in the view's own
// pixels, unless said otherwise.

import { useEffect, useLayoutEffect } from 'react';

import type { Point } from '../affine.ts';
import type { Box } from './layout.ts';

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2.5;
// Kept clear around the tree
const MARGIN = 16;
// A press moved less than this is a tap
const DRAG_PX = 5;
const MOVE_MS = 280;
// Dragged this close to an edge, the view follows, this fast at most (px a frame)
const EDGE_PX = 36;
const EDGE_SPEED = 14;

// Of the layer: its corner, and its scale
export interface View {
  x: number;
  y: number;
  k: number;
}

export interface GraphViewOptions<Target> {
  layout: { boxes: Map<number, Box>; width: number; height: number };
  // The node the first view starts from, if the tree is too large to fit
  root: number | undefined;
  vertical: boolean;
  // Another tree: a first view again
  version: unknown;
  // Of the right side, what a panel covers: nodes are brought beside it
  covered: number;
  // Kept clear at the top, e.g. for a toolbar over the graph
  top: number;
  // The first view zooms out no further, to stay readable: large trees show
  // their top, and the running node when followed
  minFirstZoom: number;
  reducedMotion: () => boolean;
  // Where it was pressed, in the view
  onTap: (target: Target, at: Point) => void;
  // The user moved the view
  onPan: () => void;
  // A press on target moved, or was held if so asked: whether it drags it
  // (then followed, at points of the layout), else it pans
  onDragStart?: (target: Target) => boolean;
  holdToDrag?: boolean;
  onDragMove?: (point: Point) => void;
  // Where it was dropped; null: cancelled
  onDragEnd?: (point: Point | null) => void;
}

type Gesture<Target> =
  | { kind: 'press'; start: Point; target: Target }
  | { kind: 'pan' }
  | { kind: 'drag'; at: Point }
  | { kind: 'pinch'; distance: number; centre: Point };

export class GraphView<Target> {
  // The latest, for the gestures and the frames under way
  options!: GraphViewOptions<Target>;
  view: View | null = null;
  width = 0;
  height = 0;
  // Moved by the user since the last fit: a resize keeps the view then
  private moved = false;
  private animation = 0;
  private edgeFrame = 0;
  private readonly pointers = new Map<number, Point>();
  private gesture: Gesture<Target> | null = null;
  // A node kept where it was on the screen when the layout changes (folded)
  private anchor: { node: number; x: number; y: number } | null = null;
  private readonly apply: (view: View) => void;

  // apply: moves the layer there
  constructor(apply: (view: View) => void) {
    this.apply = apply;
  }

  private set(view: View): void {
    this.view = view;
    this.apply(view);
  }

  private stop(): void {
    cancelAnimationFrame(this.animation);
    this.animation = 0;
  }

  private moveTo(target: View): void {
    this.stop();
    const from = this.view;
    if (!from || this.options.reducedMotion()) {
      this.set(target);
      return;
    }
    const started = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - started) / MOVE_MS);
      const eased = 1 - (1 - t) ** 3;
      this.set({
        x: from.x + (target.x - from.x) * eased,
        y: from.y + (target.y - from.y) * eased,
        k: from.k + (target.k - from.k) * eased,
      });
      this.animation = t < 1 ? requestAnimationFrame(step) : 0;
    };
    this.animation = requestAnimationFrame(step);
  }

  // The whole tree, or (first) as much of it as stays readable, from the root
  fit(whole: boolean): void {
    const { layout, root, vertical, top, minFirstZoom } = this.options;
    const { width, height } = this;
    if (layout.width === 0 || width === 0) {
      return;
    }
    const room = height - top - MARGIN;
    const k = Math.min(1, Math.max(MIN_ZOOM, Math.min((width - 2 * MARGIN) / layout.width, room / layout.height)));
    this.moved = false;
    this.stop();
    const first = root === undefined ? undefined : layout.boxes.get(root);
    if (whole || k >= minFirstZoom || !first) {
      this.set({ k, x: (width - layout.width * k) / 2, y: top + Math.max(0, (room - layout.height * k) / 2) });
    } else if (vertical) {
      this.set({ k: minFirstZoom, x: width / 2 - (first.x + first.width / 2) * minFirstZoom, y: top });
    } else {
      this.set({ k: minFirstZoom, x: MARGIN, y: (top + height) / 2 - (first.y + first.height / 2) * minFirstZoom });
    }
  }

  // Brings the nodes into view, unless they are (always: centres them). The
  // view is the user's then: a new layout keeps it.
  reveal(targets: number[], always: boolean): void {
    const { layout, covered, top: clear } = this.options;
    const boxes = targets.flatMap((node) => layout.boxes.get(node) ?? []);
    if (!this.view || boxes.length === 0) {
      return;
    }
    this.moved = true;
    const left = Math.min(...boxes.map((b) => b.x));
    const top = Math.min(...boxes.map((b) => b.y));
    const right = Math.max(...boxes.map((b) => b.x + b.width));
    const bottom = Math.max(...boxes.map((b) => b.y + b.height));
    // What the panel leaves
    const width = this.width - covered;
    const { height } = this;
    const { x, y, k } = this.view;
    const inside =
      left * k + x >= MARGIN && right * k + x <= width - MARGIN && top * k + y >= clear && bottom * k + y <= height - MARGIN;
    if (inside && !always) {
      return;
    }
    this.moveTo({
      k,
      x: width / 2 - ((left + right) / 2) * k,
      y: (clear + height - MARGIN) / 2 - ((top + bottom) / 2) * k,
    });
  }

  // The node stays where it is on the screen through the next layout
  keepInPlace(node: number): void {
    const box = this.options.layout.boxes.get(node);
    if (box && this.view) {
      const { x, y, k } = this.view;
      this.anchor = { node, x: box.x * k + x, y: box.y * k + y };
    }
  }

  // Of the layout, under the point; null if outside the view
  toLayout({ x, y }: Point): Point | null {
    if (!this.view || x < 0 || x > this.width || y < 0 || y > this.height) {
      return null;
    }
    return { x: (x - this.view.x) / this.view.k, y: (y - this.view.y) / this.view.k };
  }

  // Of another tree: a first view again
  newTree(): void {
    this.moved = false;
  }

  // The first view, or the node kept where it was
  newLayout(): void {
    const kept = this.anchor;
    this.anchor = null;
    const box = kept && this.options.layout.boxes.get(kept.node);
    if (kept && box && this.view) {
      const { k } = this.view;
      this.set({ k, x: kept.x - box.x * k, y: kept.y - box.y * k });
    } else if (!this.view || !this.moved) {
      this.fit(false);
    }
  }

  // Keeps the view the user chose; else fits again
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    if (this.moved && this.view) {
      this.apply(this.view);
    } else {
      this.fit(false);
    }
  }

  zoomAt(point: Point, factor: number): void {
    if (!this.view) {
      return;
    }
    this.stop();
    const { x, y } = this.view;
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.view.k * factor));
    const scale = k / this.view.k;
    this.moved = true;
    // The point of the tree under the pointer stays under it
    this.set({ k, x: point.x - (point.x - x) * scale, y: point.y - (point.y - y) * scale });
  }

  private panBy(dx: number, dy: number): void {
    if (this.view) {
      this.moved = true;
      this.set({ ...this.view, x: this.view.x + dx, y: this.view.y + dy });
    }
  }

  // ── The gestures, by pointer ──

  // target: what is under it
  press(id: number, point: Point, target: Target): void {
    this.stop();
    this.pointers.set(id, point);
    if (this.pointers.size === 2) {
      if (this.gesture?.kind === 'drag') {
        this.endDrag(null);
      }
      this.gesture = { kind: 'pinch', ...this.pinch() };
    } else if (this.pointers.size === 1) {
      this.gesture = { kind: 'press', start: point, target };
    }
  }

  move(id: number, point: Point): void {
    const previous = this.pointers.get(id);
    if (!previous || !this.view) {
      return;
    }
    this.pointers.set(id, point);
    const pressed = this.gesture;
    if (pressed?.kind === 'press' && Math.hypot(point.x - pressed.start.x, point.y - pressed.start.y) > DRAG_PX) {
      if (!this.options.holdToDrag && this.options.onDragStart?.(pressed.target)) {
        this.gesture = { kind: 'drag', at: point };
      } else {
        this.gesture = { kind: 'pan' };
        this.options.onPan();
      }
    }
    const { gesture } = this;
    if (gesture?.kind === 'drag') {
      gesture.at = point;
      this.dragged(point);
      this.followEdges();
    } else if (gesture?.kind === 'pan') {
      this.panBy(point.x - previous.x, point.y - previous.y);
    } else if (gesture?.kind === 'pinch' && this.pointers.size === 2) {
      const pinched = this.pinch();
      this.panBy(pinched.centre.x - gesture.centre.x, pinched.centre.y - gesture.centre.y);
      this.zoomAt(pinched.centre, pinched.distance / (gesture.distance || 1));
      this.gesture = { kind: 'pinch', ...pinched };
      this.options.onPan();
    }
  }

  // Pressed for a while without moving
  hold(): void {
    const { gesture } = this;
    if (gesture?.kind === 'press' && this.options.holdToDrag && this.options.onDragStart?.(gesture.target)) {
      this.gesture = { kind: 'drag', at: gesture.start };
      this.dragged(gesture.start);
    }
  }

  // cancelled: taken by the system, not lifted
  lift(id: number, cancelled: boolean): void {
    const point = this.pointers.get(id);
    if (!point) {
      return;
    }
    this.pointers.delete(id);
    const { gesture } = this;
    if (gesture?.kind === 'press' && !cancelled) {
      this.options.onTap(gesture.target, gesture.start);
    } else if (gesture?.kind === 'drag') {
      this.endDrag(cancelled ? null : this.toLayout(point));
    }
    if (this.pointers.size === 1) {
      // From a pinch back to a pan with the finger left
      this.gesture = { kind: 'pan' };
    } else if (this.pointers.size === 0) {
      this.gesture = null;
    }
  }

  // The drag ends where it started
  cancelDrag(): void {
    if (this.gesture?.kind === 'drag') {
      this.gesture = null;
      this.endDrag(null);
    }
  }

  dispose(): void {
    this.stop();
    cancelAnimationFrame(this.edgeFrame);
  }

  private pinch(): { distance: number; centre: Point } {
    const [a, b] = [...this.pointers.values()];
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), centre: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }

  private dragged(point: Point): void {
    const at = this.toLayout(point);
    if (at) {
      this.options.onDragMove?.(at);
    }
  }

  private endDrag(dropped: Point | null): void {
    cancelAnimationFrame(this.edgeFrame);
    this.options.onDragEnd?.(dropped);
  }

  // Dragged near an edge, the view follows while it stays there
  private readonly followEdges = (): void => {
    cancelAnimationFrame(this.edgeFrame);
    const { gesture, width, height } = this;
    if (gesture?.kind !== 'drag') {
      return;
    }
    const speed = (extent: number, at: number) => {
      const beyond = at < EDGE_PX ? EDGE_PX - at : at > extent - EDGE_PX ? extent - EDGE_PX - at : 0;
      return Math.max(-EDGE_SPEED, Math.min(EDGE_SPEED, (EDGE_SPEED * beyond) / EDGE_PX));
    };
    const [dx, dy] = [speed(width, gesture.at.x), speed(height, gesture.at.y)];
    if (dx !== 0 || dy !== 0) {
      this.panBy(dx, dy);
      this.dragged(gesture.at);
      this.edgeFrame = requestAnimationFrame(this.followEdges);
    }
  };
}

// Kept up with what is rendered; the size is told by whom draws it (resize)
export function useGraphView<Target>(graph: GraphView<Target>, options: GraphViewOptions<Target>): void {
  graph.options = options;
  const { layout, root, vertical, version } = options;
  useLayoutEffect(() => graph.newTree(), [graph, version]);
  useLayoutEffect(() => graph.newLayout(), [graph, layout, root, vertical]);
  useEffect(() => () => graph.dispose(), [graph]);
}
