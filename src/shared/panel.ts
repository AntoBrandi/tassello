// A panel is a named board of widgets, with a status bar above it, stored by
// the server as one JSON file per panel (<panels_dir>/<id>.json). Positions
// and sizes are in grid cells.
//
// The widgets' own x, y, w and h are their desktop layout. Tablets and phones
// lay them out on a fixed number of columns (see src/client/board/layouts.ts):
// automatically from the desktop layout, unless the panel has a layout of its
// own for the device.
//
// minRole: who sees the panel (src/shared/auth.ts), the server enforcing it;
// administrators see them all.
//
// domainId: the ROS domain (ROS_DOMAIN_ID) its widgets reach, the server's own
// if missing. The page connects to the server on the panel's domain, and the
// server keeps a ROS node on each domain a panel asks for (see
// src/server/domains.ts).
//
// robot, robotPicker: on a hub (tassello --hub), the robot its widgets reach,
// or the robots among which it is chosen when viewing; its domainId is then a
// domain of that robot. A widget or a status widget may name a robot and a
// domain of its own (see src/shared/robots.ts).

import { isRole, roleAtLeast, type Role } from './auth.ts';

export interface WidgetInstance {
  id: string;
  // Key of the widget in the client's registry (src/client/widgets/registry.ts)
  type: string;
  // Shown above the widget, if not empty
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  // The widget's own properties, as its definition declares them
  config: Record<string, unknown>;
  // What it reaches, if not the panel's (src/shared/robots.ts)
  robot?: string;
  domainId?: number;
}

// A display of a Robot Viewer widget (its `displays` property), as RViz's: a
// kind of thing drawn in its 3D view, e.g. the robot model, a laser scan
export interface DisplayInstance {
  // Unique within the widget
  id: string;
  // Key of the display in the client's registry (src/client/widgets/registry.ts)
  type: string;
  // Shown in the list instead of the display's name, if not empty
  name: string;
  enabled: boolean;
  // The display's own properties, as its definition declares them
  config: Record<string, unknown>;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Device = 'desktop' | 'tablet' | 'phone';
export const SMALL_DEVICES = ['tablet', 'phone'] as const;
export type SmallDevice = (typeof SMALL_DEVICES)[number];

// A device's own layout: the widgets' places (by widget id; those missing are
// placed automatically after them), and those not shown on the device
export interface DeviceLayout {
  rects: Record<string, Rect>;
  hidden: string[];
}

// A panel's status bar, above its board: one row of STATUS_COLUMNS columns,
// which stretch to the width of the window, the same on every device. Its
// widgets' places and widths are in columns, so that what is at the right end
// stays there on any screen.
export const STATUS_COLUMNS = 24;

export interface StatusWidgetInstance {
  id: string;
  // Key of the status widget in the client's registry
  // (src/client/widgets/registry.ts)
  type: string;
  x: number;
  w: number;
  // The status widget's own properties, as its definition declares them
  config: Record<string, unknown>;
  // What it reaches, if not the panel's (src/shared/robots.ts)
  robot?: string;
  domainId?: number;
}

export interface Panel {
  id: string;
  name: string;
  widgets: WidgetInstance[];
  layouts?: Partial<Record<SmallDevice, DeviceLayout>>;
  // Its status widgets; none if missing
  statusBar?: StatusWidgetInstance[];
  // The lowest role that sees it; 'viewer' if missing (panels saved before)
  minRole: Role;
  // The ROS domain of its widgets, on its robot; the robot's own if missing
  domainId?: number;
  // Its robot, this server's if missing; with a picker, the one shown until
  // another is chosen
  robot?: string;
  // The robots among which its robot is chosen when viewing
  robotPicker?: string[];
}

export interface PanelSummary {
  id: string;
  name: string;
  minRole: Role;
  domainId?: number;
  robot?: string;
  robotPicker?: string[];
}

// ROS_DOMAIN_ID: 0 to 232 with DDS (higher ones have no UDP ports). On Linux,
// 0 to 101 and 215 to 232 never meet the ephemeral ports.
export const MAX_DOMAIN_ID = 232;

export function isDomainId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_DOMAIN_ID;
}

// Panels made in the page are for administrators until they say otherwise
export const NEW_PANEL_ROLE: Role = 'admin';

export function panelRole(value: unknown): Role {
  return isRole(value) ? value : 'viewer';
}

export function maySeePanel(role: Role, panel: { minRole: Role }): boolean {
  return roleAtLeast(role, panel.minRole);
}

export interface TopicInfo {
  name: string;
  types: string[];
}

// Panel ids are file names: no path separators, no hidden files
export const PANEL_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const WIDGET_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// A panel's id, made of its name: "Pick & Place #2" -> "pick-place-2";
// fallback if nothing of the name is left
export function slugify(name: string, fallback = 'panel'): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || fallback;
}
