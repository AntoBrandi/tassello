// What the navigation map draws, on the page and on phones: the grids, the
// scan, the plan, the goal and the robot, in the view

import type { GridInfo, Transform2D, TfUpdate } from '../../../shared/protocol.ts';
import { Affine, type Point } from '../affine.ts';
import type { Context2D } from '../surface.ts';

export type Tool = 'pose' | 'goal';
export type LayerName = 'map' | 'global' | 'local';
// Bottom to top
export const LAYERS: LayerName[] = ['map', 'global', 'local'];

export interface Layer {
  image: ImageBitmap;
  info: GridInfo;
}

// The map frame's point at the surface’s centre, and the zoom in CSS px per meter
export interface View {
  x: number;
  y: number;
  scale: number;
}

const MIN_SCALE = 2;
const MAX_SCALE = 2000;
// The robot's marker: its size, unless that is too small to see
const ROBOT_RADIUS_M = 0.25;
const MIN_ROBOT_RADIUS_PX = 8;
const ARROW_PX = 34;
// The robot's pose is shown as stale beyond this age
export const STALE_MS = 2000;
// The scan's points: their size on the map, within these on the screen
const SCAN_DOT_M = 0.05;
const SCAN_DOT_MIN_PX = 2;
const SCAN_DOT_MAX_PX = 6;
// A scan is shown as stale beyond this age
export const SCAN_STALE_MS = 1500;
// The plan leads to the goal: the same colour. The scan stands out on free,
// occupied and unknown cells, and on the costmaps' colours.
const COLORS = {
  robot: '#4f8cff',
  stale: '#8b95a7',
  goal: '#2fbf71',
  plan: '#2fbf71',
  pose: '#f0a020',
  scan: '#ff2d6f',
  scanStale: 'rgba(139, 149, 167, 0.7)',
};

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

export function describePose(pose: Transform2D): string {
  return `x ${pose.x.toFixed(2)}  y ${pose.y.toFixed(2)}  θ ${Math.round(toDegrees(pose.yaw))}°`;
}

// Map frame (meters, y up) to canvas (CSS px, y down)
export function worldToCanvas(view: View, width: number, height: number): Affine {
  return new Affine()
    .translate(width / 2, height / 2)
    .scale(view.scale, -view.scale)
    .translate(-view.x, -view.y);
}

// A frame's points to the map frame: placement is where the frame is in it
function frameToWorld(placement: Transform2D): Affine {
  return new Affine().translate(placement.x, placement.y).rotate(placement.yaw);
}

// Grid cells to the map frame: placement is where the grid's frame is in it
function gridToWorld(info: GridInfo, placement: Transform2D): Affine {
  return frameToWorld(placement)
    .translate(info.originX, info.originY)
    .rotate(info.originYaw)
    .scale(info.resolution, info.resolution);
}

function drawArrow(context: Context2D, toCanvas: Affine, pose: Transform2D, color: string): void {
  const p = toCanvas.apply({ x: pose.x, y: pose.y });
  // y flips on the canvas, so do angles
  const angle = -pose.yaw;
  context.save();
  context.translate(p.x, p.y);
  context.rotate(angle);
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = 3;
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(0, 0);
  context.lineTo(ARROW_PX - 8, 0);
  context.stroke();
  context.beginPath();
  context.moveTo(ARROW_PX, 0);
  context.lineTo(ARROW_PX - 11, -7);
  context.lineTo(ARROW_PX - 11, 7);
  context.closePath();
  context.fill();
  context.beginPath();
  context.arc(0, 0, 5, 0, 2 * Math.PI);
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = '#fff';
  context.stroke();
  context.restore();
}

// The distance from the robot's origin to the nearest edge of its footprint
// (x0, y0, x1, y1, ... in its frame), and to its farthest corner, in meters
function footprintRadii(points: number[]): { inner: number; outer: number } {
  let inner = Infinity;
  let outer = 0;
  const count = points.length / 2;
  for (let i = 0; i < count; i++) {
    const [ax, ay] = [points[2 * i], points[2 * i + 1]];
    const [bx, by] = [points[(2 * i + 2) % points.length], points[(2 * i + 3) % points.length]];
    outer = Math.max(outer, Math.hypot(ax, ay));
    // The origin's projection on the edge, within it
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    const t = length > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length)) : 0;
    inner = Math.min(inner, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return { inner: Number.isFinite(inner) ? inner : 0, outer };
}

function drawRobot(
  context: Context2D,
  toCanvas: Affine,
  pose: Transform2D,
  scale: number,
  stale: boolean,
  // Its footprint, in its frame: drawn instead of a circle unless too small
  // to see
  footprint: number[] | null,
): void {
  const p = toCanvas.apply({ x: pose.x, y: pose.y });
  const color = stale ? COLORS.stale : COLORS.robot;
  const radii = footprint && footprint.length >= 6 ? footprintRadii(footprint) : null;
  const outline = radii !== null && radii.outer * scale >= MIN_ROBOT_RADIUS_PX;
  // Of the heading: inside the footprint
  const radius = outline
    ? Math.min(18, Math.max(MIN_ROBOT_RADIUS_PX * 0.75, radii.inner * scale * 0.75))
    : Math.max(MIN_ROBOT_RADIUS_PX, ROBOT_RADIUS_M * scale);
  context.save();
  context.translate(p.x, p.y);
  context.rotate(-pose.yaw);
  context.beginPath();
  if (outline) {
    // y flips on the canvas
    for (let i = 0; i < footprint!.length; i += 2) {
      context.lineTo(footprint![i] * scale, -footprint![i + 1] * scale);
    }
    context.closePath();
  } else {
    context.arc(0, 0, radius, 0, 2 * Math.PI);
  }
  context.fillStyle = `${color}55`;
  context.fill();
  context.lineWidth = 2;
  context.lineJoin = 'round';
  context.strokeStyle = color;
  context.stroke();
  // Heading
  context.beginPath();
  context.moveTo(radius + 6, 0);
  context.lineTo(-radius * 0.35, -radius * 0.55);
  context.lineTo(-radius * 0.1, 0);
  context.lineTo(-radius * 0.35, radius * 0.55);
  context.closePath();
  context.fillStyle = color;
  context.fill();
  context.lineWidth = 1.5;
  context.strokeStyle = '#fff';
  context.stroke();
  context.restore();
}

// points: x0, y0, x1, y1, ... in the frame placed by placement
function drawPath(context: Context2D, toCanvas: Affine, points: number[]): void {
  if (points.length < 4) {
    return;
  }
  context.save();
  context.beginPath();
  for (let i = 0; i < points.length; i += 2) {
    const p = toCanvas.apply({ x: points[i], y: points[i + 1] });
    if (i === 0) {
      context.moveTo(p.x, p.y);
    } else {
      context.lineTo(p.x, p.y);
    }
  }
  context.lineCap = 'round';
  context.lineJoin = 'round';
  // A dark edge, to stand out on free (light) and unknown (gray) cells alike
  context.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  context.lineWidth = 6;
  context.stroke();
  context.strokeStyle = COLORS.plan;
  context.lineWidth = 3;
  context.stroke();
  context.restore();
}

// points: x0, y0, x1, y1, ... in the map frame
function drawScan(context: Context2D, toCanvas: Affine, points: number[], scale: number, stale: boolean): void {
  const size = Math.min(SCAN_DOT_MAX_PX, Math.max(SCAN_DOT_MIN_PX, SCAN_DOT_M * scale));
  const { a, b, c, d, e, f } = toCanvas;
  context.beginPath();
  for (let i = 0; i < points.length; i += 2) {
    const [x, y] = [points[i], points[i + 1]];
    context.rect(a * x + c * y + e - size / 2, b * x + d * y + f - size / 2, size, size);
  }
  context.fillStyle = stale ? COLORS.scanStale : COLORS.scan;
  context.fill();
}

export interface Scene {
  layers: Partial<Record<LayerName, Layer>>;
  placements: Partial<Record<LayerName, Transform2D | null>>;
  plan: { points: number[]; placement: Transform2D } | null;
  scan: { points: number[]; stale: boolean } | null;
  footprint: number[] | null;
  robot: TfUpdate | null;
  goal: Transform2D | null;
  preview: { tool: Tool; pose: Transform2D } | null;
}

// On a clear surface (surface.ts)
export function drawScene(context: Context2D, view: View, scene: Scene, width: number, height: number, ratio: number): void {
  const toCanvas = worldToCanvas(view, width / ratio, height / ratio);
  const toDevice = new Affine().scale(ratio, ratio);
  for (const name of LAYERS) {
    const layer = scene.layers[name];
    const placement = scene.placements[name];
    if (!layer || !placement) {
      continue;
    }
    // Cells larger than a pixel stay sharp; smaller ones are averaged
    context.imageSmoothingEnabled = layer.info.resolution * view.scale * ratio < 1;
    context.setTransform(toDevice.multiply(toCanvas).multiply(gridToWorld(layer.info, placement)));
    context.drawImage(layer.image, 0, 0);
  }
  context.setTransform(toDevice);
  if (scene.scan) {
    drawScan(context, toCanvas, scene.scan.points, view.scale, scene.scan.stale);
  }
  if (scene.plan) {
    drawPath(context, toCanvas.multiply(frameToWorld(scene.plan.placement)), scene.plan.points);
  }
  if (scene.goal) {
    drawArrow(context, toCanvas, scene.goal, COLORS.goal);
  }
  if (scene.robot?.transform) {
    drawRobot(context, toCanvas, scene.robot.transform, view.scale, scene.robot.ageMs > STALE_MS, scene.footprint);
  }
  if (scene.preview) {
    drawArrow(context, toCanvas, scene.preview.pose, COLORS[scene.preview.tool]);
  }
}

// The view showing what the layer knows, or all of it
export function fitLayer(layer: Pick<Layer, 'info'>, placement: Transform2D, width: number, height: number): View {
  const toWorld = gridToWorld(layer.info, placement);
  const cells = layer.info.known ?? { x: 0, y: 0, width: layer.info.width, height: layer.info.height };
  const corners = [
    [cells.x, cells.y],
    [cells.x + cells.width, cells.y],
    [cells.x, cells.y + cells.height],
    [cells.x + cells.width, cells.y + cells.height],
  ].map(([x, y]) => toWorld.apply({ x, y }));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = 0.94 * Math.min(width / (maxX - minX || 1), height / (maxY - minY || 1));
  return {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
    scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)),
  };
}

// Zoomed by a factor, what is under the point staying there
export function zoomView(view: View, point: Point, factor: number, width: number, height: number): View {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
  const world = worldToCanvas(view, width, height).inverse().apply(point);
  return { scale, x: world.x - (point.x - width / 2) / scale, y: world.y + (point.y - height / 2) / scale };
}
