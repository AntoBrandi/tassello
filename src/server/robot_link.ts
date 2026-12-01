// How a hub reaches one of its robots (robots.ts): its connections, with the
// robot's token, its certificate pinned if it has one no authority vouches
// for, and the link the hub keeps open to it (/hub-link, hub_link.ts on the
// robot): whether it is there, what it runs, the commands of the hub's
// buttons run there, and the hub's ports it reaches through the link
// (forward.ts).

import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import net, { isIP } from 'node:net';
import type { Duplex } from 'node:stream';
import tls from 'node:tls';

import { WebSocket } from 'ws';

import type { AuthUser } from '../shared/auth.ts';
import {
  DASHBOARD_CLIENT_HEADER,
  PROTOCOL_VERSION,
  type LinkMessage,
  type LinkRequest,
  type RunState,
} from '../shared/protocol.ts';
import type { RobotStatus } from '../shared/robots.ts';
import { ACTING_NAME_HEADER, ACTING_ROLE_HEADER, ACTING_USER_HEADER } from './auth.ts';
import { StreamMux } from './forward.ts';
import type { StoredRobot } from './robots.ts';
import { errorMessage, keepAlive, type Logger } from './util.ts';

// Drops a WebSocket that stops answering pings (util.ts keepAlive)
export type KeepAlive = (ws: WebSocket, what: string) => void;

// http.request or https.request, as the URL is
export function requestFor(url: URL): typeof http.request {
  return url.protocol === 'https:' ? https.request : http.request;
}

const CONNECT_TIMEOUT_MS = 5000;
const MIN_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;
// Refused or of another protocol: not better a second later
const SLOW_RETRY_MS = 60_000;

// ── Certificates ──

export function fingerprintOf(socket: tls.TLSSocket): string | null {
  return socket.getPeerX509Certificate()?.fingerprint256 ?? null;
}

// The robot's certificate: its fingerprint, and whether an authority vouches
// for it, for that host (else the hub pins it)
export function probeCertificate(origin: string): Promise<{ fingerprint: string; trusted: boolean }> {
  const url = new URL(origin);
  // [::1] in a URL
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host,
      port: Number(url.port || 443),
      servername: isIP(host) ? undefined : host,
      rejectUnauthorized: false,
      timeout: CONNECT_TIMEOUT_MS,
    });
    socket.once('secureConnect', () => {
      const certificate = socket.getPeerCertificate();
      const fingerprint = fingerprintOf(socket);
      const trusted = socket.authorized && tls.checkServerIdentity(host, certificate) === undefined;
      socket.end();
      if (!fingerprint) {
        reject(new Error('The robot sent no certificate'));
      } else {
        resolve({ fingerprint, trusted });
      }
    });
    socket.once('timeout', () => socket.destroy(new Error(`${url.host} did not answer`)));
    socket.once('error', (e) => reject(new Error(`${url.host}: ${errorMessage(e)}`)));
  });
}

// HTTPS whose peer must have that certificate (pinned): the TLS handshake is
// checked before a byte of the request, its token among them, is sent
class PinnedAgent extends https.Agent {
  private readonly fingerprint: string;

  constructor(fingerprint: string) {
    super({ keepAlive: true, rejectUnauthorized: false });
    this.fingerprint = fingerprint;
  }

  override createConnection(
    options: https.RequestOptions,
    callback?: (error: Error | null, socket: Duplex) => void,
  ): Duplex | null | undefined {
    const socket = tls.connect({ ...(options as tls.ConnectionOptions), rejectUnauthorized: false });
    let told = false;
    const tell = (error: Error | null) => {
      if (!told) {
        told = true;
        callback?.(error, socket);
      }
    };
    socket.once('secureConnect', () => {
      const fingerprint = fingerprintOf(socket);
      if (fingerprint === this.fingerprint) {
        tell(null);
      } else {
        socket.destroy();
        tell(new Error(`The robot’s certificate changed (${fingerprint ?? 'none'}): remove and add the robot again if it is right`));
      }
    });
    socket.once('error', (e) => tell(e));
    return undefined;
  }
}

// The agent of a robot's connections
export function agentFor(origin: string, fingerprint: string | null): http.Agent {
  if (new URL(origin).protocol === 'http:') {
    return new http.Agent({ keepAlive: true });
  }
  return fingerprint ? new PinnedAgent(fingerprint) : new https.Agent({ keepAlive: true });
}

// ── Requests ──

export interface RobotTarget {
  url: string;
  agent: http.Agent;
}

export interface RobotResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: unknown;
}

// A request of the robot's API, its answer read whole (JSON): the pairing's,
// /api/info, forgetting a token
export function robotRequest(
  robot: RobotTarget,
  method: string,
  path: string,
  options: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<RobotResponse> {
  const text = options.body === undefined ? undefined : JSON.stringify(options.body);
  const url = new URL(path, robot.url);
  const send = requestFor(url);
  return new Promise((resolve, reject) => {
    const req = send(
      url,
      {
        method,
        agent: robot.agent,
        timeout: CONNECT_TIMEOUT_MS * 2,
        headers: {
          Accept: 'application/json',
          ...(method !== 'GET' && { [DASHBOARD_CLIENT_HEADER]: 'hub' }),
          ...(text !== undefined && { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(text)) }),
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let body: unknown = raw;
          try {
            body = raw ? JSON.parse(raw) : null;
          } catch {
            // Not JSON: as it is
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
        });
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error(`${url.host} did not answer`)));
    req.on('error', (e) => reject(new Error(`${url.host}: ${errorMessage(e)}`)));
    req.end(text);
  });
}

// What the robot answers went wrong
export function responseError(response: RobotResponse): string {
  const body = response.body as { error?: unknown } | null;
  return typeof body?.error === 'string' ? body.error : `HTTP ${response.status}`;
}

// The headers of a request for a user of the hub: the token, and who it acts
// for. Made here, never copied from the page's.
export function actingHeaders(token: string, user: AuthUser | null): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...(user && {
      [ACTING_USER_HEADER]: user.username,
      [ACTING_NAME_HEADER]: encodeURIComponent(user.displayName),
      [ACTING_ROLE_HEADER]: user.role,
    }),
  };
}

export function wsUrl(origin: string, path: string): string {
  const url = new URL(path, origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

// ── The link ──

interface LinkEvents {
  status: [RobotStatus];
  // A run of the hub's commands there: its times in the hub's clock
  run: [key: string, state: RunState];
  // The runs the robot knows, on connection
  runs: [keys: Set<string>];
}

export class RobotLink extends EventEmitter<LinkEvents> {
  robot: StoredRobot;
  agent: http.Agent;
  status: RobotStatus;
  // The robot's clock minus the hub's
  private offsetMs = 0;
  private ws: WebSocket | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private retryMs = MIN_RETRY_MS;
  private stopped = false;
  private readonly logger: Logger;
  private readonly keepAlive: KeepAlive;
  // The hub's ports the robot reaches (port: the host they go to), and the
  // link's connections to them
  private forwards: ReadonlyMap<number, string> = new Map();
  private mux: StreamMux | null = null;

  constructor(robot: StoredRobot, logger: Logger, keepAliveWs: KeepAlive = (ws, what) => keepAlive(ws, what, logger)) {
    super();
    this.robot = robot;
    this.logger = logger;
    this.keepAlive = keepAliveWs;
    this.agent = agentFor(robot.url, robot.fingerprint);
    this.status = {
      id: robot.id,
      state: 'connecting',
      hostname: '',
      version: '',
      protocol: null,
      domainId: null,
      commands: false,
      plugins: {},
      forwards: [],
      error: null,
      since: Date.now(),
    };
  }

  get target(): RobotTarget {
    return { url: this.robot.url, agent: this.agent };
  }

  // The robot's record changed: its address, token or certificate reconnect
  update(robot: StoredRobot): void {
    const reconnect =
      robot.url !== this.robot.url || robot.token !== this.robot.token || robot.fingerprint !== this.robot.fingerprint;
    this.robot = robot;
    if (reconnect) {
      this.agent.destroy();
      this.agent = agentFor(robot.url, robot.fingerprint);
      this.ws?.terminate();
    }
  }

  start(): void {
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
    }
    this.ws?.terminate();
    this.agent.destroy();
  }

  // A robot's time in the hub's clock
  hubTime(time: number): number {
    return time - this.offsetMs;
  }

  exec(key: string, command: string, domainId: number | null, user: AuthUser, label: string): void {
    if (this.status.state !== 'online' || !this.ws) {
      throw new Error(`${this.robot.name} is not reached: ${this.status.error ?? this.status.state}`);
    }
    if (!this.status.commands) {
      throw new Error(`This hub’s access token on ${this.robot.name} is not an administrator’s: it runs no commands there`);
    }
    this.send({ type: 'link.exec', key, command, domainId, user: user.username, label });
  }

  kill(key: string): void {
    this.send({ type: 'link.kill', key });
  }

  // The hub's ports the robot reaches: told now if it is reached, else once it is
  setForwards(forwards: ReadonlyMap<number, string>): void {
    const same =
      forwards.size === this.forwards.size && [...forwards].every(([port, host]) => this.forwards.get(port) === host);
    this.forwards = new Map(forwards);
    if (!same && this.status.state === 'online') {
      this.sendForwards();
    }
  }

  private sendForwards(): void {
    if (this.forwards.size > 0 || this.status.forwards.length > 0) {
      this.send({ type: 'link.forward', ports: [...this.forwards.keys()] });
    }
  }

  // A connection the robot made to a forwarded port: to the hub's
  private open(stream: number, port: number): void {
    const host = this.forwards.get(port);
    if (!this.mux || !Number.isInteger(stream)) {
      return;
    }
    if (!host) {
      this.send({ type: 'link.end', stream, error: `Port ${port} is not forwarded` });
      return;
    }
    const socket = net.connect(port, host);
    socket.on('error', (e) => this.logger.debug(`Robot ${this.robot.id}: forwarded ${host}:${port}: ${errorMessage(e)}`));
    this.mux.add(stream, socket);
  }

  private send(request: LinkRequest): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(request));
    }
  }

  // Told only when it changed: an offline robot retried says so once
  private setStatus(changes: Partial<RobotStatus>): void {
    const next = { ...this.status, ...changes };
    if (next.state !== this.status.state) {
      next.since = Date.now();
    } else if (JSON.stringify(next) === JSON.stringify(this.status)) {
      return;
    }
    this.status = next;
    this.emit('status', { ...next });
  }

  private connect(): void {
    this.retryTimer = null;
    if (this.stopped) {
      return;
    }
    const ws = new WebSocket(wsUrl(this.robot.url, '/hub-link'), {
      agent: this.agent,
      headers: actingHeaders(this.robot.token, null),
      handshakeTimeout: CONNECT_TIMEOUT_MS,
      perMessageDeflate: false,
    });
    this.ws = ws;
    const mux = new StreamMux(ws, (stream, error) => {
      if (this.ws === ws) {
        this.send({ type: 'link.end', stream, error });
      }
    });
    this.mux = mux;
    let retryMs: number | null = null;
    this.keepAlive(ws, `Robot ${this.robot.id}'s link`);
    ws.on('unexpected-response', (_req, res) => {
      const refused = res.statusCode === 401 || res.statusCode === 403;
      this.setStatus({
        state: refused ? 'refused' : 'offline',
        error: refused
          ? `${this.robot.name} refused this hub’s access token: add the robot again`
          : res.statusCode === 404
            ? `${this.robot.url} is not a Tassello that hubs reach (an older version?)`
            : `HTTP ${res.statusCode}`,
      });
      retryMs = refused || res.statusCode === 404 ? SLOW_RETRY_MS : null;
      res.resume();
      ws.terminate();
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        mux.onFrame(data as Buffer);
      } else {
        try {
          this.onMessage(JSON.parse(data.toString()) as LinkMessage);
        } catch (e) {
          this.logger.warn(`Robot ${this.robot.id}: ${errorMessage(e)}`);
        }
      }
      if (this.status.state === 'incompatible') {
        retryMs = SLOW_RETRY_MS;
        ws.close();
      }
    });
    ws.on('error', (e) => {
      if (this.status.state !== 'refused') {
        this.setStatus({ state: 'offline', error: errorMessage(e) });
      }
    });
    ws.on('close', () => {
      mux.closeAll();
      if (this.ws === ws) {
        this.ws = null;
        this.mux = null;
      }
      if (this.status.state === 'online' || this.status.state === 'connecting') {
        this.setStatus({ state: 'offline', error: 'Disconnected', forwards: [] });
      } else if (this.status.forwards.length > 0) {
        this.setStatus({ forwards: [] });
      }
      if (this.stopped) {
        return;
      }
      const wait = retryMs ?? this.retryMs;
      this.retryMs = Math.min(MAX_RETRY_MS, this.retryMs * 2);
      this.retryTimer = setTimeout(() => this.connect(), wait);
    });
  }

  private onMessage(message: LinkMessage): void {
    switch (message.type) {
      case 'link.hello': {
        this.offsetMs = message.time - Date.now();
        const base = {
          hostname: message.hostname,
          version: message.version,
          protocol: message.protocol,
          domainId: message.domainId,
          plugins: message.plugins ?? {},
        };
        if (message.protocol !== PROTOCOL_VERSION) {
          this.setStatus({
            ...base,
            state: 'incompatible',
            commands: false,
            error: `${this.robot.name} runs Tassello ${message.version} (protocol ${message.protocol}), this hub protocol ${PROTOCOL_VERSION}: upgrade them to the same`,
          });
          return;
        }
        this.retryMs = MIN_RETRY_MS;
        this.setStatus({ ...base, state: 'online', commands: message.role === 'admin', forwards: [], error: null });
        if (this.forwards.size > 0) {
          this.send({ type: 'link.forward', ports: [...this.forwards.keys()] });
        }
        return;
      }
      case 'link.forwarding':
        this.setStatus({
          forwards: (Array.isArray(message.forwards) ? message.forwards : [])
            .filter((f) => Number.isInteger(f?.port))
            .map((f) => ({ port: f.port, error: typeof f.error === 'string' ? f.error : null })),
        });
        return;
      case 'link.open':
        this.open(message.stream, message.port);
        return;
      case 'link.end':
        if (Number.isInteger(message.stream)) {
          this.mux?.end(message.stream, typeof message.error === 'string' ? message.error : null);
        }
        return;
      case 'link.runs':
        for (const { key, state } of message.runs) {
          this.emit('run', key, this.rebased(state));
        }
        this.emit('runs', new Set(message.runs.map((run) => run.key)));
        return;
      case 'link.run':
        this.emit('run', message.key, this.rebased(message.state));
        return;
      case 'link.error':
        this.emit('run', message.key, {
          running: false,
          startedAt: Date.now(),
          finishedAt: Date.now(),
          exitCode: null,
          signal: null,
          error: message.error,
          output: '',
        });
        return;
    }
  }

  private rebased(state: RunState): RunState {
    return {
      ...state,
      startedAt: this.hubTime(state.startedAt),
      finishedAt: state.finishedAt === null ? null : this.hubTime(state.finishedAt),
    };
  }
}
