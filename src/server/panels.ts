// The panels, one JSON file each in the panels directory, named after the
// panel's id. The files hold the name, the widgets and the status bar's: the
// id is the file name, so a panel can be copied between machines by copying
// its file.

import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { isRole, roleAtLeast, type Role } from '../shared/auth.ts';
import {
  isDomainId,
  MAX_DOMAIN_ID,
  maySeePanel,
  PANEL_ID_PATTERN,
  panelRole,
  SMALL_DEVICES,
  slugify,
  STATUS_COLUMNS,
  WIDGET_ID_PATTERN,
  type DeviceLayout,
  type Panel,
  type PanelSummary,
  type StatusWidgetInstance,
  type WidgetInstance,
} from '../shared/panel.ts';
import {
  isRobotId,
  LOCAL_ROBOT,
  panelUses,
  robotsFor,
  sanitizeSelection,
  usesTarget,
  type PanelUse,
  type RobotInfo,
  type Target,
  type TargetFields,
} from '../shared/robots.ts';
import { fileVersion, type Logger } from './util.ts';

// An error the HTTP API reports to the client with its status
export class HttpError extends Error {
  readonly status: number;
  // Sent with the error, e.g. Retry-After
  readonly headers: Record<string, string>;

  constructor(status: number, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

const MAX_WIDGETS = 200;
// Generous bounds that keep a malformed panel from blowing up the page
const MAX_POSITION = 1000;
const MAX_SIZE = 100;
const MAX_STATUS_WIDGETS = 50;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function gridNumber(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${what} must be an integer between ${min} and ${max}`);
  }
  return value;
}

// Checks a panel received from a client (or read from disk) and returns it
// with only the fields the dashboard knows.
export function sanitizePanel(value: unknown, id: string): Panel {
  if (!isObject(value)) {
    throw new HttpError(400, 'A panel must be a JSON object');
  }
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > 100) {
    throw new HttpError(400, 'The panel name must be 1 to 100 characters long');
  }
  const widgets = value.widgets ?? [];
  if (!Array.isArray(widgets) || widgets.length > MAX_WIDGETS) {
    throw new HttpError(400, `widgets must be an array of at most ${MAX_WIDGETS} widgets`);
  }
  if (value.minRole !== undefined && !isRole(value.minRole)) {
    throw new HttpError(400, 'minRole must be viewer, operator or admin');
  }
  const ids = new Set<string>();
  const { robot, domainId } = sanitizeTarget(value, 'The panel');
  let robotPicker: string[] | undefined;
  if (value.robotPicker !== undefined && value.robotPicker !== null) {
    const selection = sanitizeSelection(value.robotPicker);
    if (!selection) {
      throw new HttpError(400, 'robotPicker must be a list of robots: "*", "#<tag>" or robots\' ids');
    }
    robotPicker = selection.length > 0 ? selection : undefined;
  }
  const sanitized: Panel = {
    id,
    name,
    minRole: panelRole(value.minRole),
    ...(domainId !== undefined && { domainId }),
    // 'local' is what no robot means, but for a picker's first choice
    ...(robot !== undefined && (robot !== LOCAL_ROBOT || robotPicker) && { robot }),
    ...(robotPicker && { robotPicker }),
    widgets: widgets.map((widget: unknown, index): WidgetInstance => {
      const where = `widgets[${index}]`;
      if (!isObject(widget)) {
        throw new HttpError(400, `${where} must be an object`);
      }
      if (typeof widget.id !== 'string' || !WIDGET_ID_PATTERN.test(widget.id)) {
        throw new HttpError(400, `${where}.id must match ${WIDGET_ID_PATTERN}`);
      }
      if (ids.has(widget.id)) {
        throw new HttpError(400, `${where}.id "${widget.id}" is not unique`);
      }
      ids.add(widget.id);
      if (typeof widget.type !== 'string' || !widget.type) {
        throw new HttpError(400, `${where}.type must be a non-empty string`);
      }
      if (widget.config !== undefined && !isObject(widget.config)) {
        throw new HttpError(400, `${where}.config must be an object`);
      }
      return {
        id: widget.id,
        type: widget.type,
        title: typeof widget.title === 'string' ? widget.title : '',
        x: gridNumber(widget.x, `${where}.x`, 0, MAX_POSITION),
        y: gridNumber(widget.y, `${where}.y`, 0, MAX_POSITION),
        w: gridNumber(widget.w, `${where}.w`, 1, MAX_SIZE),
        h: gridNumber(widget.h, `${where}.h`, 1, MAX_SIZE),
        config: (widget.config as Record<string, unknown> | undefined) ?? {},
        ...sanitizeTarget(widget, where),
      };
    }),
  };
  const layouts = sanitizeLayouts(value.layouts, ids);
  if (layouts) {
    sanitized.layouts = layouts;
  }
  const statusBar = sanitizeStatusBar(value.statusBar);
  if (statusBar.length > 0) {
    sanitized.statusBar = statusBar;
  }
  return sanitized;
}

// The devices' own layouts; what names a widget the panel does not have is
// dropped, as removing a widget leaves its places behind
function sanitizeLayouts(value: unknown, ids: Set<string>): Panel['layouts'] | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isObject(value)) {
    throw new HttpError(400, 'layouts must be an object');
  }
  const layouts: NonNullable<Panel['layouts']> = {};
  for (const device of SMALL_DEVICES) {
    const layout = value[device];
    if (layout === undefined || layout === null) {
      continue;
    }
    if (!isObject(layout) || !isObject(layout.rects ?? {}) || !Array.isArray(layout.hidden ?? [])) {
      throw new HttpError(400, `layouts.${device} must be {rects: {}, hidden: []}`);
    }
    const sanitized: DeviceLayout = { rects: {}, hidden: [] };
    for (const [id, rect] of Object.entries((layout.rects ?? {}) as Record<string, unknown>)) {
      if (!ids.has(id)) {
        continue;
      }
      const where = `layouts.${device}.rects.${id}`;
      if (!isObject(rect)) {
        throw new HttpError(400, `${where} must be an object`);
      }
      sanitized.rects[id] = {
        x: gridNumber(rect.x, `${where}.x`, 0, MAX_POSITION),
        y: gridNumber(rect.y, `${where}.y`, 0, MAX_POSITION),
        w: gridNumber(rect.w, `${where}.w`, 1, MAX_SIZE),
        h: gridNumber(rect.h, `${where}.h`, 1, MAX_SIZE),
      };
    }
    sanitized.hidden = [...new Set((layout.hidden as unknown[]).filter((id): id is string => typeof id === 'string' && ids.has(id)))];
    layouts[device] = sanitized;
  }
  return Object.keys(layouts).length > 0 ? layouts : undefined;
}

// The status bar's widgets. One without a place (x) goes after the one before
// it, e.g. in a file written by hand.
function sanitizeStatusBar(value: unknown): StatusWidgetInstance[] {
  const widgets = value ?? [];
  if (!Array.isArray(widgets) || widgets.length > MAX_STATUS_WIDGETS) {
    throw new HttpError(400, `statusBar must be an array of at most ${MAX_STATUS_WIDGETS} status widgets`);
  }
  const ids = new Set<string>();
  let next = 0;
  return widgets.map((widget: unknown, index): StatusWidgetInstance => {
    const where = `statusBar[${index}]`;
    if (!isObject(widget)) {
      throw new HttpError(400, `${where} must be an object`);
    }
    if (typeof widget.id !== 'string' || !WIDGET_ID_PATTERN.test(widget.id)) {
      throw new HttpError(400, `${where}.id must match ${WIDGET_ID_PATTERN}`);
    }
    if (ids.has(widget.id)) {
      throw new HttpError(400, `${where}.id "${widget.id}" is not unique`);
    }
    ids.add(widget.id);
    if (typeof widget.type !== 'string' || !widget.type) {
      throw new HttpError(400, `${where}.type must be a non-empty string`);
    }
    if (widget.config !== undefined && !isObject(widget.config)) {
      throw new HttpError(400, `${where}.config must be an object`);
    }
    const w = gridNumber(widget.w, `${where}.w`, 1, STATUS_COLUMNS);
    const x =
      widget.x === undefined ? Math.min(next, STATUS_COLUMNS - w) : gridNumber(widget.x, `${where}.x`, 0, STATUS_COLUMNS - 1);
    next = x + w;
    return {
      id: widget.id,
      type: widget.type,
      x,
      w,
      config: (widget.config as Record<string, unknown> | undefined) ?? {},
      ...sanitizeTarget(widget, where),
    };
  });
}

// The robot and the ROS domain a panel, a widget or a status widget names;
// null as missing. A robot the hub does not have is kept: the page says so.
function sanitizeTarget(value: Record<string, unknown>, where: string): TargetFields {
  const fields: TargetFields = {};
  if (value.domainId !== undefined && value.domainId !== null) {
    if (!isDomainId(value.domainId)) {
      throw new HttpError(400, `${where}: domainId must be an integer between 0 and ${MAX_DOMAIN_ID}`);
    }
    fields.domainId = value.domainId;
  }
  if (value.robot !== undefined && value.robot !== null) {
    if (!isRobotId(value.robot)) {
      throw new HttpError(400, `${where}: robot must be a robot's id (lowercase letters, digits, - and _)`);
    }
    fields.robot = value.robot;
  }
  return fields;
}

// Who saw the panel before the change, and who sees it after (its minRole:
// null where there was no panel, or is no longer)
export interface PanelVisibility {
  before: Role | null;
  after: Role | null;
}

interface PanelEvents {
  // origin: the clientId of the change's author, null if unknown
  changed: [id: string, deleted: boolean, origin: string | null, visibility: PanelVisibility];
}

export class PanelStore extends EventEmitter<PanelEvents> {
  readonly dir: string;
  private readonly examplesDirs: string[];
  private readonly logger: Logger;
  // access()'s, by panel id: read again when its file changed
  private readonly accessCache = new Map<string, { version: string; access: PanelAccess | null }>();
  // Numbers the temporary files, so that concurrent saves never share one
  private writes = 0;

  // examplesDirs: panels copied into dir when it is first created; a panel of
  // an id already copied is not
  constructor(dir: string, examplesDirs: string[], logger: Logger) {
    super();
    this.dir = dir;
    this.examplesDirs = examplesDirs;
    this.logger = logger;
  }

  // Returns the number of example panels installed
  async init(): Promise<number> {
    try {
      await fs.access(this.dir);
      return 0;
    } catch {
      // First start: create the directory with the examples
    }
    await fs.mkdir(this.dir, { recursive: true });
    const copied = new Set<string>();
    for (const examplesDir of this.examplesDirs) {
      const examples = await fs.readdir(examplesDir).catch(() => [] as string[]);
      for (const file of examples.filter((f) => f.endsWith('.json') && !copied.has(f))) {
        await fs.copyFile(path.join(examplesDir, file), path.join(this.dir, file));
        copied.add(file);
      }
    }
    return copied.size;
  }

  // Files that are not valid panels are left out, with a warning
  async list(): Promise<PanelSummary[]> {
    const files = (await fs.readdir(this.dir)).filter((f) => f.endsWith('.json'));
    const panels: PanelSummary[] = [];
    for (const file of files) {
      const id = file.slice(0, -'.json'.length);
      if (!PANEL_ID_PATTERN.test(id)) {
        this.logger.warn(`Ignoring ${path.join(this.dir, file)}: panel file names must match ${PANEL_ID_PATTERN}`);
        continue;
      }
      try {
        const panel = await this.get(id);
        if (panel) {
          panels.push(summaryOf(panel));
        }
      } catch (e) {
        this.logger.warn((e as Error).message);
      }
    }
    return panels.sort((a, b) => a.name.localeCompare(b.name));
  }

  // Throws if the file exists but is not a valid panel
  async get(id: string): Promise<Panel | null> {
    if (!PANEL_ID_PATTERN.test(id)) {
      return null;
    }
    let text: string;
    try {
      text = await fs.readFile(this.file(id), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw e;
    }
    try {
      return sanitizePanel(JSON.parse(text), id);
    } catch (e) {
      throw new HttpError(500, `${this.file(id)} is not a valid panel: ${(e as Error).message}`);
    }
  }

  async create(value: unknown, origin: string | null): Promise<Panel> {
    const name = isObject(value) && typeof value.name === 'string' ? value.name : '';
    const base = slugify(name);
    const existing = new Set(
      (await fs.readdir(this.dir)).map((f) => f.slice(0, -'.json'.length)),
    );
    let id = base;
    for (let n = 2; existing.has(id); n++) {
      id = `${base}-${n}`;
    }
    const panel = sanitizePanel(value, id);
    await this.write(panel, 'wx');
    this.emit('changed', id, false, origin, { before: null, after: panel.minRole });
    return panel;
  }

  async save(id: string, value: unknown, origin: string | null): Promise<Panel> {
    if (!PANEL_ID_PATTERN.test(id)) {
      throw new HttpError(400, `Invalid panel id "${id}"`);
    }
    const panel = sanitizePanel(value, id);
    const before = await this.minRole(id);
    await this.write(panel, 'w');
    this.emit('changed', id, false, origin, { before, after: panel.minRole });
    return panel;
  }

  async remove(id: string, origin: string | null): Promise<boolean> {
    if (!PANEL_ID_PATTERN.test(id)) {
      return false;
    }
    const before = await this.minRole(id);
    try {
      await fs.unlink(this.file(id));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        return false;
      }
      throw e;
    }
    this.emit('changed', id, true, origin, { before, after: null });
    return true;
  }

  // Who sees the panel; null if there is none (or it cannot be read: nobody
  // but an administrator, who sees them all)
  async minRole(id: string): Promise<Role | null> {
    try {
      return (await this.get(id))?.minRole ?? null;
    } catch {
      return 'admin';
    }
  }

  private file(id: string): string {
    return path.join(this.dir, `${id}.json`);
  }

  // Who sees each panel and what its widgets reach: who may reach which
  // robots and domains (mayUseTarget)
  // Asked for every connection to a robot or a domain: only the panels whose
  // file changed (here, or by hand) are read again
  async access(): Promise<PanelAccess[]> {
    const ids = (await fs.readdir(this.dir))
      .filter((file) => file.endsWith('.json'))
      .map((file) => file.slice(0, -'.json'.length))
      .filter((id) => PANEL_ID_PATTERN.test(id))
      .sort();
    const found = await Promise.all(
      ids.map(async (id) => {
        const stat = await fs.stat(this.file(id)).catch(() => null);
        if (!stat) {
          return null;
        }
        const version = fileVersion(stat);
        let cached = this.accessCache.get(id);
        if (cached?.version !== version) {
          const panel = await this.get(id).catch(() => null);
          cached = { version, access: panel && { minRole: panel.minRole, uses: panelUses(panel) } };
          this.accessCache.set(id, cached);
        }
        return cached.access;
      }),
    );
    const present = new Set(ids);
    for (const id of this.accessCache.keys()) {
      if (!present.has(id)) {
        this.accessCache.delete(id);
      }
    }
    return found.filter((access) => access !== null);
  }

  // Through a temporary file, so that a crash never leaves half a panel.
  // flag 'wx' fails if the panel exists.
  private async write(panel: Panel, flag: 'w' | 'wx'): Promise<void> {
    const { id, ...content } = panel;
    const text = `${JSON.stringify(content, null, 2)}\n`;
    if (flag === 'wx') {
      await fs.writeFile(this.file(id), text, { flag });
      return;
    }
    const tmp = `${this.file(id)}.${process.pid}-${++this.writes}.tmp`;
    await fs.writeFile(tmp, text);
    await fs.rename(tmp, this.file(id));
  }
}

// Who sees each panel, kept as the panels change, for what is sent to the
// pages of each role: changes of panels, the states of their commands
export class PanelRoles {
  private readonly store: PanelStore;
  // null: no such panel
  private readonly roles = new Map<string, Role | null>();

  constructor(store: PanelStore) {
    this.store = store;
    store.on('changed', (id, _deleted, _origin, { after }) => this.roles.set(id, after));
  }

  async load(): Promise<void> {
    for (const panel of await this.store.list()) {
      this.roles.set(panel.id, panel.minRole);
    }
  }

  // undefined: not known yet (a file copied into the panels' folder)
  known(id: string): Role | null | undefined {
    return this.roles.get(id);
  }

  async of(id: string): Promise<Role | null> {
    if (!this.roles.has(id)) {
      this.roles.set(id, await this.store.minRole(id));
    }
    return this.roles.get(id) ?? null;
  }
}

// Whether a role sees a panel of that minRole: no panel, administrators only
export function seesPanel(role: Role, minRole: Role | null | undefined): boolean {
  return roleAtLeast(role, minRole ?? 'admin');
}

export function summaryOf(panel: Panel): PanelSummary {
  return {
    id: panel.id,
    name: panel.name,
    minRole: panel.minRole,
    ...(panel.domainId !== undefined && { domainId: panel.domainId }),
    ...(panel.robot !== undefined && { robot: panel.robot }),
    ...(panel.robotPicker !== undefined && { robotPicker: panel.robotPicker }),
  };
}

export interface PanelAccess {
  minRole: Role;
  uses: PanelUse[];
}

// Whether a user may reach a target: a robot ('local': this server) and a ROS
// domain on it. Its own domain (null), on this server or on a robot their role
// reaches; any for administrators (who make the panels); else those the panels
// they see reach. A domain is a ROS node on it: not made for whoever asks.
// serverDomainId: this server's, the same as none.
export function mayUseTarget(
  role: Role,
  target: Target,
  serverDomainId: number,
  panels: readonly PanelAccess[],
  robots: readonly RobotInfo[],
): boolean {
  if (role === 'admin') {
    return true;
  }
  const reachable = robotsFor(role, robots);
  if (target.robot !== LOCAL_ROBOT && !reachable.some((robot) => robot.id === target.robot)) {
    return false;
  }
  const domainId = target.robot === LOCAL_ROBOT && target.domainId === serverDomainId ? null : target.domainId;
  if (domainId === null) {
    return true;
  }
  const wanted = { robot: target.robot, domainId };
  return panels.some(
    (panel) => maySeePanel(role, panel) && panel.uses.some((use) => usesTarget(use, wanted, reachable)),
  );
}
