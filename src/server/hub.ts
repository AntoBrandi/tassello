// A hub (tassello --hub): a Tassello whose panels and widgets also reach other
// robots' Tassellos, listed by its administrators (robots.ts), each through
// the access token it gave the hub (tokens.ts on the robot). The hub relays to
// a robot, as they are, the WebSocket of a page's widgets reaching it
// (/robots/<id>/ws?domain=<id>) and their REST requests
// (/robots/<id>/api/...): the page stays on the hub's site, signed in once,
// and the robot does what it does for its own pages (images compressed,
// points thinned, the teleop's watchdog), for the hub's user, with their role
// but never above the token's.
//
// The hub keeps a link open to each robot (robot_link.ts): whether it is
// there, which Tassello it runs, and where the commands of the hub's buttons
// reaching it run (commands.ts).
//
//   GET    /api/robots          [RobotInfo] of the robots the user's role reaches
//   POST   /api/robots          {id, name, url, tags, minRole, token | login,
//                               fingerprint?, role?} adds one (pairing); 409
//                               {fingerprint} for a certificate to confirm
//   PUT    /api/robots/<id>     {name?, tags?, minRole?}
//   DELETE /api/robots/<id>     the robot forgets the hub's token too

import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline, type Duplex } from 'node:stream';

import { WebSocket, WebSocketServer, type RawData } from 'ws';

import { isRole, roleAtLeast, type AuthUser, type Role } from '../shared/auth.ts';
import { isDomainId, MAX_DOMAIN_ID } from '../shared/panel.ts';
import { DASHBOARD_CLIENT_HEADER, PROTOCOL_VERSION, type RunState } from '../shared/protocol.ts';
import { robotsFor, type RobotInfo, type RobotStatus } from '../shared/robots.ts';
import type { Auth, Identity } from './auth.ts';
import type { CommandRunner, RemoteRuns } from './commands.ts';
import type { HubHttp } from './http.ts';
import { readJsonObject, sendJson } from './http_json.ts';
import { forgetToken, pairRobot, UntrustedCertificate } from './pairing.ts';
import { HttpError, mayUseTarget, type PanelStore } from './panels.ts';
import type { ForwardRegistry } from './forward.ts';
import { actingHeaders, requestFor, RobotLink, wsUrl, type KeepAlive } from './robot_link.ts';
import {
  checkMinRole,
  checkRobotId,
  checkRobotName,
  checkTags,
  robotInfo,
  RobotStore,
  type StoredRobot,
} from './robots.ts';
import { errorMessage, refuseUpgrade, type Logger } from './util.ts';

// What is connected for a user, ended when they sign out
export interface Ending {
  end(code: number, reason: string): void;
}

export interface HubOptions {
  auth: Auth;
  panels: PanelStore;
  commands: CommandRunner;
  robotsFile: string;
  hostname: string;
  // This server's ROS domain
  serverDomainId: number;
  logger: Logger;
  // Keeps what a user connected, to end when they sign out; returns what
  // forgets it
  register(connection: Ending, identity: Identity): () => void;
  // Drops a WebSocket that stops answering pings
  keepAlive: KeepAlive;
  // The ports of this computer its robots reach through their links
  // (forward.ts); none if not given
  forwards?: ForwardRegistry;
}

// The close codes of a relayed WebSocket (the page tells them)
export const CLOSE_REFUSED = 4502;
export const CLOSE_UNREACHABLE = 4504;
export const CLOSE_INCOMPATIBLE = 4505;

// Over this, the robot's messages wait for the page to read those sent
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;
// Of what a page sends before the robot answers
const MAX_QUEUED = 1024 * 1024;
const CONNECT_TIMEOUT_MS = 5000;
// Of a request of /api/robots
const MAX_BODY = 64 * 1024;
// Changes of the robots, told together within this
const CHANGE_MS = 100;
// What the pages reach of a robot's REST API: what is about the robot
const RELAYED = new Set(['topics', 'files', 'packages', 'fs', 'uploads', 'info']);
const REQUEST_HEADERS = [
  'content-type',
  'content-length',
  'accept',
  'accept-encoding',
  'if-none-match',
  'if-modified-since',
  'range',
  DASHBOARD_CLIENT_HEADER.toLowerCase(),
];
const RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-encoding',
  'content-disposition',
  'content-range',
  'accept-ranges',
  'etag',
  'last-modified',
  'cache-control',
  'vary',
  'content-security-policy',
  'retry-after',
];

// A close frame's reason: at most 123 bytes
export function closeReason(text: string): string {
  let reason = text;
  while (Buffer.byteLength(reason) > 123) {
    reason = reason.slice(0, -2) + '…';
  }
  return reason;
}

// The ROS domain a page asks for: null, the robot's own
function parseDomain(value: string | null): number | null {
  if (value === null || value.trim() === '') {
    return null;
  }
  const id = Number(value);
  if (!isDomainId(id)) {
    throw new HttpError(400, `The ROS domain must be an integer between 0 and ${MAX_DOMAIN_ID}`);
  }
  return id;
}

export class Hub implements RemoteRuns, HubHttp {
  readonly store: RobotStore;
  private readonly options: HubOptions;
  private readonly links = new Map<string, RobotLink>();
  // Told when the robots or their statuses change
  private readonly listeners = new Set<() => void>();
  // What each role sees, made once per change for all the pages
  private readonly views = new Map<Role, { robots: RobotInfo[]; statuses: RobotStatus[] }>();
  // Changes told together: robots reached at once (the hub started, the
  // network back) are one update
  private changeTimer: NodeJS.Timeout | null = null;
  private stopWatching = () => {};
  private readonly onForwards = () => {
    for (const link of this.links.values()) {
      link.setForwards(this.forwardMap());
    }
  };
  private readonly relays = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  constructor(options: HubOptions) {
    this.options = options;
    this.store = new RobotStore(options.robotsFile);
  }

  async start(): Promise<void> {
    await this.store.load();
    for (const robot of this.store.list()) {
      this.sync(robot.id);
    }
    this.store.on('changed', (id) => {
      this.sync(id);
      this.changed();
    });
    // The command line's changes, while the server runs
    this.stopWatching = this.store.watch(2000, (e) => this.options.logger.warn(`Robots: ${errorMessage(e)}`));
    this.options.commands.useRobots(this, (user) => this.robotsFor(user.role));
    this.options.forwards?.on('changed', this.onForwards);
    const count = this.store.list().length;
    this.options.logger.info(`A hub: ${count} robot${count === 1 ? '' : 's'} in ${this.store.file}`);
  }

  stop(): void {
    this.stopWatching();
    this.options.forwards?.off('changed', this.onForwards);
    if (this.changeTimer) {
      clearTimeout(this.changeTimer);
    }
    for (const link of this.links.values()) {
      link.stop();
    }
    for (const ws of this.relays.clients) {
      ws.terminate();
    }
    this.relays.close();
  }

  // A link per robot, made, changed or stopped as the robot is
  private sync(id: string): void {
    const robot = this.store.get(id);
    const link = this.links.get(id);
    if (!robot) {
      link?.stop();
      this.links.delete(id);
      this.options.commands.forgetRobot(id);
      return;
    }
    if (link) {
      link.update(robot);
      return;
    }
    const made = new RobotLink(robot, this.options.logger, this.options.keepAlive);
    // Said once each time it is reached: its other changes (its forwards)
    // are not news
    let state = made.status.state;
    made.on('status', (status) => {
      const was = state;
      state = status.state;
      if (status.state === 'online') {
        if (was !== 'online') {
          this.options.logger.info(`Robot ${id}: reached, ${status.hostname} (Tassello ${status.version})`);
        }
      } else if (status.error) {
        this.options.logger.debug(`Robot ${id}: ${status.state}: ${status.error}`);
      }
      this.changed();
    });
    made.on('run', (key, state: RunState) => this.options.commands.remoteState(key, state));
    made.on('runs', (keys) => this.options.commands.remoteRuns(id, keys));
    made.setForwards(this.forwardMap());
    this.links.set(id, made);
    made.start();
  }

  private forwardMap(): ReadonlyMap<number, string> {
    return this.options.forwards?.map ?? new Map();
  }

  private changed(): void {
    this.views.clear();
    this.changeTimer ??= setTimeout(() => {
      this.changeTimer = null;
      for (const listener of this.listeners) {
        listener();
      }
    }, CHANGE_MS);
  }

  private view(role: Role): { robots: RobotInfo[]; statuses: RobotStatus[] } {
    let view = this.views.get(role);
    if (!view) {
      const robots = robotsFor(
        role,
        this.store.sorted().map((robot) => robotInfo(robot, role === 'admin')),
      );
      const statuses = robots.flatMap((robot) => {
        const status = this.links.get(robot.id)?.status;
        return status ? [status] : [];
      });
      view = { robots, statuses };
      this.views.set(role, view);
    }
    return view;
  }

  // Told when the robots or their statuses change; returns what stops it
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // The robots a role reaches; their addresses for administrators. Shared:
  // not to be changed.
  robotsFor(role: Role): RobotInfo[] {
    return this.view(role).robots;
  }

  statusesFor(role: Role): RobotStatus[] {
    return this.view(role).statuses;
  }

  // A robot the role reaches, else null
  private reachable(id: string, role: Role): StoredRobot | null {
    const robot = this.store.get(id);
    return robot && roleAtLeast(role, robot.minRole) ? robot : null;
  }

  // ── Where the commands of the hub's buttons reaching a robot run ──

  exec(robot: string, key: string, command: string, domainId: number | null, user: AuthUser, label: string): void {
    const link = this.links.get(robot);
    if (!link) {
      throw new Error(`Unknown robot “${robot}”`);
    }
    link.exec(key, command, domainId, user, label);
  }

  kill(robot: string, key: string): void {
    this.links.get(robot)?.kill(key);
  }

  // ── /api/robots ──

  async api(req: IncomingMessage, res: ServerResponse, identity: Identity, route: string[]): Promise<void> {
    const method = req.method ?? 'GET';
    const [id, ...rest] = route;
    const { user } = identity;
    if (rest.length > 0) {
      throw new HttpError(404, `No API at ${req.url}`);
    }
    if (id === undefined && method === 'GET') {
      return sendJson(res, 200, this.robotsFor(user.role));
    }
    // Changes are an administrator's: the API checked it (apiRole)
    if (id === undefined && method === 'POST') {
      return this.add(req, res, user);
    }
    if (id !== undefined && method === 'PUT') {
      const body = await readJsonObject(req, MAX_BODY);
      const robot = await this.store.update(id, { name: body.name, tags: body.tags, minRole: body.minRole });
      this.options.logger.info(`Robot ${id} changed by ${user.username}`);
      return sendJson(res, 200, robotInfo(robot, true));
    }
    if (id !== undefined && method === 'DELETE') {
      const robot = this.store.get(id);
      if (!robot) {
        throw new HttpError(404, `No robot ${id}`);
      }
      // The robot forgets the token too, if reached
      const link = this.links.get(id);
      if (link) {
        await forgetToken(link.target, robot.token).catch((e: unknown) =>
          this.options.logger.warn(`Robot ${id} not told to forget this hub’s token: ${errorMessage(e)}`),
        );
      }
      await this.store.remove(id);
      this.options.logger.info(`Robot ${id} removed by ${user.username}`);
      res.writeHead(204).end();
      return;
    }
    throw new HttpError(405, `${method} not allowed on ${req.url}`);
  }

  private async add(req: IncomingMessage, res: ServerResponse, user: AuthUser): Promise<void> {
    const body = await readJsonObject(req, MAX_BODY);
    const id = checkRobotId(body.id);
    if (this.store.get(id)) {
      throw new HttpError(409, `A robot of id ${id} exists already`);
    }
    const name = checkRobotName(body.name, id);
    const tags = checkTags(body.tags);
    const minRole = checkMinRole(body.minRole);
    const login = body.login as { username?: unknown; password?: unknown } | undefined;
    let paired;
    try {
      paired = await pairRobot({
        url: String(body.url ?? ''),
        fingerprint: typeof body.fingerprint === 'string' ? body.fingerprint : null,
        token: typeof body.token === 'string' && body.token.trim() ? body.token : undefined,
        login:
          login && typeof login.username === 'string' && typeof login.password === 'string'
            ? { username: login.username, password: login.password }
            : undefined,
        hubName: this.options.hostname,
        role: isRole(body.role) ? body.role : 'admin',
      });
    } catch (e) {
      if (e instanceof UntrustedCertificate) {
        return sendJson(res, 409, { error: e.message, fingerprint: e.fingerprint });
      }
      throw e;
    }
    const robot: StoredRobot = {
      id,
      name,
      url: paired.url,
      tags,
      minRole,
      token: paired.token,
      fingerprint: paired.fingerprint,
      added: new Date().toISOString(),
    };
    await this.store.add(robot);
    this.options.logger.info(
      `Robot ${id} added by ${user.username}: ${paired.url}, ${paired.info.hostname} (Tassello ${paired.info.version})`,
    );
    if (new URL(paired.url).protocol === 'http:') {
      this.options.logger.warn(`Robot ${id} is reached over HTTP: its token crosses the network readable, use HTTPS`);
    }
    sendJson(res, 201, { robot: robotInfo(robot, true), info: paired.info });
  }

  // ── /robots/<id>/api/...: a robot's REST API, relayed ──

  async relay(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<void> {
    const match = /^\/robots\/([^/]+)\/api(\/.*)?$/.exec(pathname);
    if (!match) {
      throw new HttpError(404, `No API at ${req.url}`);
    }
    const identity = await this.options.auth.require(req, 'viewer');
    const { user } = identity;
    const robot = this.reachable(decodeURIComponent(match[1]), user.role);
    if (!robot) {
      throw new HttpError(404, `No robot ${match[1]}`);
    }
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD' && typeof req.headers[DASHBOARD_CLIENT_HEADER.toLowerCase()] !== 'string') {
      throw new HttpError(403, 'Changes are accepted from the dashboard’s pages only');
    }
    const route = (match[2] ?? '/').split('/').slice(1).map(decodeURIComponent);
    const [resource] = route;
    const panels = resource === 'panels' && route.length <= 2 && method === 'GET' && user.role === 'admin';
    if (!RELAYED.has(resource) && !panels) {
      throw new HttpError(404, `Not relayed to robots: /api/${resource ?? ''}`);
    }
    const search = new URL(req.url ?? '/', 'http://localhost').searchParams;
    if (resource === 'topics') {
      const domainId = parseDomain(search.get('domain'));
      await this.checkTarget(user, robot.id, domainId);
    }
    const link = this.links.get(robot.id);
    if (!link) {
      throw new HttpError(404, `No robot ${robot.id}`);
    }
    if (link.status.state === 'refused' || link.status.state === 'incompatible') {
      throw new HttpError(502, link.status.error ?? `${robot.name} is not reached`);
    }
    if (identity.session) {
      this.options.auth.touch(identity.session);
    }
    const path = `/api/${route.map(encodeURIComponent).join('/')}${search.size > 0 ? `?${search}` : ''}`;
    await this.forward(req, res, link, path, user);
  }

  private forward(req: IncomingMessage, res: ServerResponse, link: RobotLink, path: string, user: AuthUser): Promise<void> {
    const url = new URL(path, link.robot.url);
    const headers: Record<string, string> = {};
    for (const name of REQUEST_HEADERS) {
      const value = req.headers[name];
      if (typeof value === 'string') {
        headers[name] = value;
      }
    }
    Object.assign(headers, actingHeaders(link.robot.token, user));
    const send = requestFor(url);
    return new Promise((resolve) => {
      let requestEnded = false;
      req.on('end', () => {
        requestEnded = true;
      });
      const upstream = send(url, { method: req.method, headers, agent: link.agent, timeout: CONNECT_TIMEOUT_MS * 6 }, (answer) => {
        // Answered before the request's body came whole (a 507, a 413): the
        // rest is not read
        if (!requestEnded) {
          req.unpipe(upstream);
          res.shouldKeepAlive = false;
          res.on('finish', () => req.destroy());
        }
        // The token refused: not the page's session
        if (answer.statusCode === 401) {
          answer.resume();
          sendJson(res, 502, { error: `${link.robot.name} refused this hub’s access token` });
          resolve();
          return;
        }
        const out: Record<string, string | string[]> = {};
        for (const name of RESPONSE_HEADERS) {
          const value = answer.headers[name];
          if (value !== undefined) {
            out[name] = value;
          }
        }
        res.writeHead(answer.statusCode ?? 502, out);
        // Either side failing or gone ends the other
        pipeline(answer, res, () => resolve());
      });
      upstream.on('timeout', () => upstream.destroy(new Error(`${link.robot.name} did not answer`)));
      upstream.on('error', (e) => {
        if (!res.headersSent) {
          sendJson(res, 502, { error: `${link.robot.name}: ${errorMessage(e)}` });
        } else {
          res.destroy();
        }
        resolve();
      });
      // The page gone: so is the request (the robot's tar of a download)
      res.on('close', () => {
        if (!res.writableFinished) {
          upstream.destroy();
        }
      });
      req.pipe(upstream);
    });
  }

  // Whether the user may reach that ROS domain of the robot. The panels are
  // read only when they decide: not for administrators, nor for the robot's
  // own domain (the robot is one the role reaches: reachable())
  private async checkTarget(user: AuthUser, robot: string, domainId: number | null): Promise<void> {
    if (user.role === 'admin' || domainId === null) {
      return;
    }
    if (
      !mayUseTarget(
        user.role,
        { robot, domainId },
        this.options.serverDomainId,
        await this.options.panels.access(),
        this.robotsFor(user.role),
      )
    ) {
      throw new HttpError(403, `None of your panels is on ROS domain ${domainId} of ${robot}`);
    }
  }

  // ── /robots/<id>/ws: a page's WebSocket, relayed ──

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
    const match = /^\/robots\/([^/]+)\/ws$/.exec(pathname);
    if (!match) {
      return refuseUpgrade(socket, 404, 'No WebSocket here');
    }
    this.options.auth.verifyUpgrade(req).then(
      async (identity) => {
        if (!('user' in identity)) {
          return refuseUpgrade(socket, identity.status, identity.reason);
        }
        const robot = this.reachable(decodeURIComponent(match[1]), identity.user.role);
        if (!robot) {
          return refuseUpgrade(socket, 404, `No robot ${match[1]}`);
        }
        let domainId: number | null;
        try {
          domainId = parseDomain(searchParams.get('domain'));
          await this.checkTarget(identity.user, robot.id, domainId);
        } catch (e) {
          return refuseUpgrade(socket, e instanceof HttpError ? e.status : 500, errorMessage(e));
        }
        // At once: a page waits for no robot before its next WebSocket opens
        this.relays.handleUpgrade(req, socket, head, (page) => this.relayPage(page, robot, domainId, identity));
      },
      () => refuseUpgrade(socket, 500, 'Internal error'),
    );
  }

  private relayPage(page: WebSocket, robot: StoredRobot, domainId: number | null, identity: Identity): void {
    const { logger, auth } = this.options;
    const forget = this.options.register({ end: (code, reason) => page.close(code, reason) }, identity);
    this.options.keepAlive(page, `Page relayed to ${robot.id}`);
    page.on('error', () => {});
    const link = this.links.get(robot.id);
    const close = (code: number, reason: string) => {
      if (page.readyState === WebSocket.OPEN || page.readyState === WebSocket.CONNECTING) {
        page.close(code, closeReason(reason));
      }
    };
    page.on('close', () => forget());
    const state = link?.status.state;
    if (!link || state === 'refused' || state === 'incompatible' || state === 'offline') {
      const reason = link?.status.error ?? `${robot.name} is not reached`;
      close(state === 'refused' ? CLOSE_REFUSED : state === 'incompatible' ? CLOSE_INCOMPATIBLE : CLOSE_UNREACHABLE, reason);
      return;
    }
    const url = wsUrl(robot.url, '/ws') + (domainId === null ? '' : `?domain=${domainId}`);
    const upstream = new WebSocket(url, {
      agent: link.agent,
      headers: actingHeaders(robot.token, identity.user),
      handshakeTimeout: CONNECT_TIMEOUT_MS,
      maxPayload: 0,
      perMessageDeflate: false,
    });
    this.options.keepAlive(upstream, `Robot ${robot.id}, relaying a page`);
    const queue: { data: RawData; binary: boolean }[] = [];
    let queued = 0;
    let checked = false;

    page.on('message', (data, binary) => {
      if (identity.session) {
        auth.touch(identity.session);
      }
      if (upstream.readyState === WebSocket.OPEN) {
        upstream.send(data, { binary }, () => {
          if (page.isPaused && upstream.bufferedAmount < LOW_WATER) {
            page.resume();
          }
        });
        if (upstream.bufferedAmount > HIGH_WATER) {
          page.pause();
        }
      } else if (upstream.readyState === WebSocket.CONNECTING) {
        queued += (data as Buffer).length ?? 0;
        if (queued > MAX_QUEUED) {
          close(1009, 'Too much sent before the robot answered');
          upstream.terminate();
          return;
        }
        queue.push({ data, binary });
      }
    });
    upstream.on('open', () => {
      for (const { data, binary } of queue.splice(0)) {
        upstream.send(data, { binary });
      }
    });
    upstream.on('message', (data, binary) => {
      if (!checked && !binary) {
        checked = true;
        try {
          const hello = JSON.parse(data.toString()) as { type?: string; protocol?: unknown };
          if (hello.type === 'hello' && hello.protocol !== PROTOCOL_VERSION) {
            close(CLOSE_INCOMPATIBLE, `${robot.name} runs another version of Tassello (protocol ${String(hello.protocol)})`);
            upstream.close();
            return;
          }
        } catch {
          // Not JSON: passed on as it is
        }
      }
      if (page.readyState !== WebSocket.OPEN) {
        return;
      }
      page.send(data, { binary }, () => {
        if (upstream.isPaused && page.bufferedAmount < LOW_WATER) {
          upstream.resume();
        }
      });
      if (page.bufferedAmount > HIGH_WATER) {
        upstream.pause();
      }
    });
    upstream.on('unexpected-response', (_request, response) => {
      const status = response.statusCode ?? 0;
      response.resume();
      close(
        status === 401 ? CLOSE_REFUSED : CLOSE_UNREACHABLE,
        status === 401 ? `${robot.name} refused this hub’s access token` : `${robot.name}: HTTP ${status}`,
      );
      upstream.terminate();
    });
    upstream.on('error', (e) => close(CLOSE_UNREACHABLE, `${robot.name}: ${errorMessage(e)}`));
    upstream.on('close', (code, reason) => {
      const text = reason.toString();
      if (code === 4401 || code === 4403) {
        close(CLOSE_REFUSED, `${robot.name}: ${text || 'the hub’s access token changed'}`);
      } else if (code >= 4000 && code < 5000) {
        close(code, text);
      } else {
        close(CLOSE_UNREACHABLE, text || `${robot.name} closed the connection`);
      }
    });
    page.on('close', () => {
      if (upstream.readyState === WebSocket.CONNECTING) {
        upstream.terminate();
      } else {
        upstream.close();
      }
    });
    logger.debug(`Page relayed to ${robot.id} (${identity.user.username}), ROS domain ${domainId ?? 'its own'}`);
  }
}
