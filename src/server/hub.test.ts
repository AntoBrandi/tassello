import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { WebSocket, WebSocketServer } from 'ws';

import { DASHBOARD_CLIENT_HEADER, PROTOCOL_VERSION, type CommandState } from '../shared/protocol.ts';
import { Auth, type Identity } from './auth.ts';
import { CommandRunner } from './commands.ts';
import { DeviceStore } from './devices.ts';
import { ForwardRegistry, frame, parseForward, unframe } from './forward.ts';
import { createRequestHandler } from './http.ts';
import { CLOSE_INCOMPATIBLE, CLOSE_REFUSED, Hub, type Ending } from './hub.ts';
import { HubLinkSession } from './hub_link.ts';
import { RobotLink } from './robot_link.ts';
import { PanelStore } from './panels.ts';
import type { PluginHost } from './plugins.ts';
import { ProcessRunner } from './processes.ts';
import { TokenStore } from './tokens.ts';
import { UserStore } from './users.ts';
import { refuseUpgrade } from './util.ts';

const PASSWORD = 'a long enough passphrase';
const ROBOT = { id: 'AAAAAAAAAAAAAAAAAAAAAA', name: 'robot', contract: 1, auth: true, hub: false };
const silent = { debug() {}, info() {}, warn() {}, error() {} };
const plugins = { info: () => [], clientDir: () => null } as unknown as PluginHost;

interface Node {
  url: string;
  auth: Auth;
  store: PanelStore;
  server: Server;
  dir: string;
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function makeAuth(dir: string, hub: boolean): Promise<{ auth: Auth; users: UserStore }> {
  const users = new UserStore(path.join(dir, 'auth', 'users.json'));
  const auth = new Auth({
    enabled: true,
    users,
    dir: path.join(dir, 'auth'),
    port: 8080,
    tls: false,
    idleHours: 12,
    hostname: hub ? 'hub' : 'robot',
    logger: silent,
    tokens: new TokenStore(path.join(dir, 'auth', 'tokens.json')),
    devices: new DeviceStore(path.join(dir, 'auth', 'devices.json')),
    robot: { identity: ROBOT, fingerprint: null, addresses: () => [] },
    hub,
  });
  await auth.init();
  for (const [username, role] of [
    ['ada', 'admin'],
    ['otto', 'operator'],
    ['vic', 'viewer'],
  ] as const) {
    await users.add({ username, role, password: PASSWORD });
  }
  return { auth, users };
}

// A robot's Tassello, without ROS: its API and sign-in, a page's WebSocket
// that says hello and echoes, and the hubs' link
async function makeRobot(
  options: { protocol?: number } = {},
): Promise<Node & { processes: ProcessRunner; pages: WebSocket[]; links: WebSocketServer }> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-robot-'));
  const { auth } = await makeAuth(dir, false);
  const store = new PanelStore(path.join(dir, 'panels'), [], silent);
  await store.init();
  const processes = new ProcessRunner(silent);
  const server = createServer(
    createRequestHandler({
      store,
      wwwDir: null,
      topics: async () => [{ name: '/chatter', types: ['std_msgs/msg/String'] }],
      uploadsDir: path.join(dir, 'images'),
      plugins,
      auth,
      hsts: false,
      logger: silent,
      info: () => ({ hostname: 'robot', version: '9.9.9', protocol: PROTOCOL_VERSION, hub: false, auth: true, domainId: 5, plugins: {} }),
    }),
  );
  const pagesServer = new WebSocketServer({ noServer: true });
  const links = new WebSocketServer({ noServer: true });
  const pages: WebSocket[] = [];
  server.on('upgrade', (req, socket, head) => {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://x');
    if (pathname === '/ws') {
      void auth.verifyUpgrade(req).then((identity) => {
        if (!('user' in identity)) {
          return refuseUpgrade(socket, identity.status, identity.reason);
        }
        pagesServer.handleUpgrade(req, socket, head, (ws) => {
          pages.push(ws);
          ws.send(
            JSON.stringify({
              type: 'hello',
              user: identity.user,
              domainId: Number(searchParams.get('domain') ?? 5),
              protocol: options.protocol ?? PROTOCOL_VERSION,
              origin: req.headers.origin ?? null,
              cookie: req.headers.cookie ?? null,
            }),
          );
          ws.on('message', (data, binary) => ws.send(data, { binary }));
        });
      });
    } else if (pathname === '/hub-link') {
      void auth.identify(req).then((identity) => {
        if (!identity?.token) {
          return refuseUpgrade(socket, 401, 'Only for a hub');
        }
        links.handleUpgrade(req, socket, head, (ws) => {
          const link = new HubLinkSession(ws, identity, {
            processes,
            hostname: 'robot',
            version: '9.9.9',
            serverDomainId: 5,
            plugins: {},
            logger: silent,
          });
          ws.on('close', () => link.close());
        });
      });
    } else {
      refuseUpgrade(socket, 404, 'No');
    }
  });
  return { url: await listen(server), auth, store, server, dir, processes, pages, links };
}

async function makeHub(): Promise<
  Node & { hub: Hub; commands: CommandRunner; signedIn: Map<Ending, Identity>; forwards: ForwardRegistry }
> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-hub-'));
  const { auth } = await makeAuth(dir, true);
  const store = new PanelStore(path.join(dir, 'panels'), [], silent);
  await store.init();
  const commands = new CommandRunner(store, silent, new ProcessRunner(silent));
  const signedIn = new Map<Ending, Identity>();
  const forwards = new ForwardRegistry();
  const hub = new Hub({
    auth,
    panels: store,
    commands,
    robotsFile: path.join(dir, 'auth', 'robots.json'),
    hostname: 'ops-pc',
    serverDomainId: 0,
    logger: silent,
    register: (connection, identity) => {
      signedIn.set(connection, identity);
      return () => signedIn.delete(connection);
    },
    keepAlive: () => {},
    forwards,
  });
  await hub.start();
  const server = createServer(
    createRequestHandler({ store, wwwDir: null, topics: async () => [], uploadsDir: path.join(dir, 'images'), plugins, auth, hsts: false, logger: silent, hub }),
  );
  server.on('upgrade', (req, socket, head) => hub.upgrade(req, socket, head));
  return { url: await listen(server), auth, store, server, dir, hub, commands, signedIn, forwards };
}

class Browser {
  cookie = '';
  readonly base: string;

  constructor(base: string) {
    this.base = base;
  }

  async call(method: string, route: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(`${this.base}${route}`, {
      method,
      headers: {
        ...(method === 'GET' ? {} : { [DASHBOARD_CLIENT_HEADER]: 'page' }),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(body === undefined || body instanceof Uint8Array ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : body instanceof Uint8Array ? new Blob([body as Uint8Array<ArrayBuffer>]) : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) {
      this.cookie = set.split(';')[0];
    }
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      // As it is
    }
    return { status: response.status, headers: response.headers, body: parsed as Record<string, any> };
  }

  async login(username: string) {
    await this.call('POST', '/api/auth/login', { username, password: PASSWORD });
    return this;
  }

  // A page's WebSocket, from the dashboard's own page
  socket(route: string): WebSocket {
    const url = new URL(route, this.base);
    url.protocol = 'ws:';
    return new WebSocket(url, { headers: { Cookie: this.cookie, Origin: this.base } });
  }
}

function next(ws: WebSocket): Promise<{ data: Buffer; binary: boolean }> {
  return new Promise((resolve, reject) => {
    ws.once('message', (data, binary) => resolve({ data: data as Buffer, binary }));
    ws.once('error', reject);
  });
}

function closed(ws: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() })));
}

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`Timed out waiting for ${what}`);
}

async function withFleet(
  run: (setup: { hub: Awaited<ReturnType<typeof makeHub>>; robot: Awaited<ReturnType<typeof makeRobot>> }) => Promise<void>,
  robotOptions: { protocol?: number } = {},
): Promise<void> {
  const robot = await makeRobot(robotOptions);
  const hub = await makeHub();
  try {
    await run({ hub, robot });
  } finally {
    hub.hub.stop();
    hub.server.closeAllConnections();
    robot.server.closeAllConnections();
    hub.server.close();
    robot.server.close();
    await hub.auth.stop();
    await robot.auth.stop();
    // Again if a last save lands meanwhile
    await rm(hub.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
    await rm(robot.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
}

// Paired by signing in as the robot's administrator
async function pair(hub: Awaited<ReturnType<typeof makeHub>>, robot: Node, extra: Record<string, unknown> = {}) {
  const admin = await new Browser(hub.url).login('ada');
  const added = await admin.call('POST', '/api/robots', {
    id: 'tb1',
    name: 'TurtleBot 1',
    url: robot.url,
    tags: ['amr'],
    login: { username: 'ada', password: PASSWORD },
    ...extra,
  });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  await until(() => hub.hub.statusesFor('admin')[0]?.state === 'online', 'the link');
  return admin;
}

test('a hub adds a robot by signing in on it once, and keeps only a token', async () => {
  await withFleet(async ({ hub, robot }) => {
    const admin = await pair(hub, robot);
    // The robot made a token for the hub, an administrator's
    const tokens = robot.auth.tokens.list();
    assert.deepEqual(tokens.map((t) => [t.name, t.role]), [['hub-ops-pc', 'admin']]);
    // The hub keeps it, readable by the server's user only, and no password
    const file = path.join(hub.dir, 'auth', 'robots.json');
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    const text = await readFile(file, 'utf8');
    assert.ok(text.includes('tsl_') && !text.includes(PASSWORD));
    const status = hub.hub.statusesFor('admin')[0];
    assert.deepEqual([status.hostname, status.version, status.domainId, status.commands], ['robot', '9.9.9', 5, true]);
    // Viewers see the robot, not its address
    const viewer = await new Browser(hub.url).login('vic');
    assert.deepEqual((await viewer.call('GET', '/api/robots')).body, [
      { id: 'tb1', name: 'TurtleBot 1', tags: ['amr'], minRole: 'viewer' },
    ]);
    assert.equal((await admin.call('GET', '/api/robots')).body[0].url, robot.url);
    // Not an operator's to add
    const operator = await new Browser(hub.url).login('otto');
    assert.equal((await operator.call('POST', '/api/robots', { id: 'x', url: robot.url })).status, 403);
    // Wrong password, an id taken
    assert.equal(
      (await admin.call('POST', '/api/robots', { id: 'tb2', url: robot.url, login: { username: 'ada', password: 'wrong one, long' } })).status,
      400,
    );
    assert.equal((await admin.call('POST', '/api/robots', { id: 'tb1', url: robot.url, token: 'x' })).status, 409);
    // Removed: the robot forgets the token
    assert.equal((await admin.call('DELETE', '/api/robots/tb1')).status, 204);
    assert.deepEqual(robot.auth.tokens.list(), []);
    assert.deepEqual(hub.hub.robotsFor('admin'), []);
  });
});

test('a robot is added with a token it gave, which must be right', async () => {
  await withFleet(async ({ hub, robot }) => {
    const made = await robot.auth.tokens.add('fleet', 'operator');
    const admin = await new Browser(hub.url).login('ada');
    assert.equal((await admin.call('POST', '/api/robots', { id: 'tb1', url: robot.url, token: 'tsl_not-the-token' })).status, 400);
    assert.equal((await admin.call('POST', '/api/robots', { id: 'tb1', url: robot.url, token: made.token, minRole: 'operator' })).status, 201);
    await until(() => hub.hub.statusesFor('admin')[0]?.state === 'online', 'the link');
    // An operator's token: no commands there
    assert.equal(hub.hub.statusesFor('admin')[0].commands, false);
    // Operators and up only
    const viewer = await new Browser(hub.url).login('vic');
    assert.deepEqual((await viewer.call('GET', '/api/robots')).body, []);
    assert.equal((await viewer.call('GET', '/robots/tb1/api/info')).status, 404);
  });
});

test('the hub relays a robot’s REST API, for its user, never above the token', async () => {
  await withFleet(async ({ hub, robot }) => {
    await pair(hub, robot);
    const viewer = await new Browser(hub.url).login('vic');
    const info = await viewer.call('GET', '/robots/tb1/api/info');
    assert.equal(info.status, 200);
    assert.equal(info.body.hostname, 'robot');
    assert.deepEqual((await viewer.call('GET', '/robots/tb1/api/topics')).body, [{ name: '/chatter', types: ['std_msgs/msg/String'] }]);
    // Not signed in on the hub
    assert.equal((await new Browser(hub.url).call('GET', '/robots/tb1/api/info')).status, 401);
    // What is the hub's own, or the robot's sign-in: never relayed
    assert.equal((await viewer.call('GET', '/robots/tb1/api/auth/session')).status, 404);
    assert.equal((await viewer.call('GET', '/robots/tb1/api/panels')).status, 404);
    const admin = await new Browser(hub.url).login('ada');
    assert.equal((await admin.call('GET', '/robots/tb1/api/panels')).status, 200);
    assert.equal((await admin.call('GET', '/robots/tb9/api/info')).status, 404);
    // A viewer's role on the robot too: no uploads
    const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const imageBody = new Blob([image]);
    assert.equal((await viewer.call('POST', '/robots/tb1/api/uploads', image, { 'Content-Type': 'image/png' })).status, 403);
    // Without the dashboard's header (another site's page): refused by the hub
    const operator = await new Browser(hub.url).login('otto');
    const forged = await fetch(`${hub.url}/robots/tb1/api/uploads`, {
      method: 'POST',
      headers: { Cookie: operator.cookie, 'Content-Type': 'image/png' },
      body: imageBody,
    });
    assert.equal(forged.status, 403);
    // An operator uploads, to the robot
    const uploaded = await operator.call('POST', '/robots/tb1/api/uploads', image, { 'Content-Type': 'image/png' });
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    const back = await operator.call('GET', `/robots/tb1/api/uploads/${uploaded.body.name}`);
    assert.equal(back.status, 200);
    // The robot's cookies never reach the page
    const robotInfo = await viewer.call('GET', '/robots/tb1/api/info');
    assert.equal(robotInfo.headers.get('set-cookie'), null);
    // The token removed on the robot: refused, not signed out of the hub
    robot.auth.tokens.list().forEach((token) => void robot.auth.tokens.remove(token.id));
    await until(() => robot.auth.tokens.isEmpty(), 'the removal');
    const refused = await viewer.call('GET', '/robots/tb1/api/info');
    assert.equal(refused.status, 502);
    assert.match(refused.body.error, /refused this hub’s access token/);
  });
});

test('the hub relays a page’s WebSocket to the robot, as it is, for its user', async () => {
  await withFleet(async ({ hub, robot }) => {
    await pair(hub, robot);
    const viewer = await new Browser(hub.url).login('vic');
    const ws = viewer.socket('/robots/tb1/ws');
    const hello = JSON.parse((await next(ws)).data.toString());
    assert.equal(hello.type, 'hello');
    assert.deepEqual(hello.user, { username: 'vic@hub-ops-pc', displayName: 'vic', role: 'viewer', provider: 'hub' });
    // Neither the page's site nor its cookie reach the robot
    assert.equal(hello.origin, null);
    assert.equal(hello.cookie, null);
    ws.send(JSON.stringify({ type: 'unsubscribe', id: 1 }));
    assert.deepEqual(JSON.parse((await next(ws)).data.toString()), { type: 'unsubscribe', id: 1 });
    ws.send(Buffer.from([1, 2, 3]));
    const frame = await next(ws);
    assert.equal(frame.binary, true);
    assert.deepEqual([...frame.data], [1, 2, 3]);
    // Ended when they sign out of the hub
    assert.equal(hub.signedIn.size, 1);
    const ending = closed(ws);
    [...hub.signedIn.keys()][0].end(4401, 'Signed out');
    assert.equal((await ending).code, 4401);
    await until(() => hub.signedIn.size === 0, 'the relay forgotten');
  });
});

test('a relayed WebSocket asks for a ROS domain of the robot its panels reach', async () => {
  await withFleet(async ({ hub, robot }) => {
    const admin = await pair(hub, robot);
    const viewer = await new Browser(hub.url).login('vic');
    const refusal = await new Promise<number>((resolve) => {
      viewer.socket('/robots/tb1/ws?domain=42').on('unexpected-response', (_req: unknown, res: IncomingMessage) => resolve(res.statusCode ?? 0));
    });
    assert.equal(refusal, 403);
    // A panel replaying a bag on domain 42 of tb1, which viewers see
    await admin.call('POST', '/api/panels', { name: 'Replay', robot: 'tb1', domainId: 42, minRole: 'viewer', widgets: [] });
    const ws = viewer.socket('/robots/tb1/ws?domain=42');
    assert.equal(JSON.parse((await next(ws)).data.toString()).domainId, 42);
    ws.close();
    // Unknown robots: none
    const missing = await new Promise<number>((resolve) => {
      viewer.socket('/robots/tb9/ws').on('unexpected-response', (_req: unknown, res: IncomingMessage) => resolve(res.statusCode ?? 0));
    });
    assert.equal(missing, 404);
  });
});

test('a robot closing for the token or of another protocol: the page is told why', async () => {
  await withFleet(async ({ hub, robot }) => {
    await pair(hub, robot);
    const viewer = await new Browser(hub.url).login('vic');
    const ws = viewer.socket('/robots/tb1/ws');
    await next(ws);
    const ending = closed(ws);
    robot.pages[0].close(4401, 'Access token removed');
    assert.equal((await ending).code, CLOSE_REFUSED);
  });
  await withFleet(
    async ({ hub, robot }) => {
      const admin = await new Browser(hub.url).login('ada');
      // Its link says which protocol: incompatible, and so is its page's
      await admin.call('POST', '/api/robots', { id: 'tb1', url: robot.url, login: { username: 'ada', password: PASSWORD } });
      const viewer = await new Browser(hub.url).login('vic');
      const ws = viewer.socket('/robots/tb1/ws');
      const ending = await closed(ws);
      assert.equal(ending.code, CLOSE_INCOMPATIBLE);
    },
    { protocol: PROTOCOL_VERSION + 1 },
  );
});

test('a hub’s button reaching a robot runs its command there, on its ROS domain', async () => {
  await withFleet(async ({ hub, robot }) => {
    await pair(hub, robot);
    const panel = await hub.store.create(
      {
        name: 'Fleet',
        robotPicker: ['#amr'],
        domainId: 7,
        widgets: [{ id: 'b1', type: 'button', x: 0, y: 0, w: 2, h: 1, config: { command: 'echo "domain $ROS_DOMAIN_ID"' } }],
      },
      null,
    );
    const states: CommandState[] = [];
    hub.commands.on('state', (state) => states.push(state));
    const operator = { username: 'otto', displayName: 'Otto', role: 'operator' as const, provider: 'local' };
    // Chosen when viewing: which robot, then
    await assert.rejects(hub.commands.run(panel.id, 'b1', null, operator), /Choose the robot/);
    await assert.rejects(hub.commands.run(panel.id, 'b1', 'tb9', operator), /Unknown robot/);
    await hub.commands.run(panel.id, 'b1', 'tb1', operator);
    await until(() => states.some((state) => !state.running && state.output.includes('domain 7')), 'the command');
    const last = states.at(-1)!;
    assert.deepEqual([last.panelId, last.widgetId, last.robot, last.exitCode], [panel.id, 'b1', 'tb1', 0]);
    // In the hub's clock
    assert.ok(Math.abs(last.startedAt - Date.now()) < 5000);
    // Run by the robot under the hub's keys, never shown to its own pages
    assert.equal(robot.processes.snapshot().length, 1);
    assert.match(robot.processes.snapshot()[0].key, /^hub:[0-9a-f]+:fleet\/b1@tb1$/);
    // Known to every page of the hub
    assert.equal(hub.commands.snapshot().find((state) => state.robot === 'tb1')?.exitCode, 0);
  });
});

test('a hub’s page never sends a command to run, even relayed to the robot', async () => {
  await withFleet(async ({ hub, robot }) => {
    await pair(hub, robot);
    const admin = await new Browser(hub.url).login('ada');
    const ws = admin.socket('/robots/tb1/ws');
    await next(ws);
    // The robot's /hub-link only takes the hub's token, without a user
    const link = await new Promise<number>((resolve) => {
      const url = new URL('/hub-link', robot.url);
      url.protocol = 'ws:';
      new WebSocket(url, { headers: { Cookie: admin.cookie } }).on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
    });
    assert.equal(link, 401);
  });
});

test('a robot’s certificate no authority vouches for is pinned once confirmed', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const { createServer: createTlsServer } = await import('node:https');
  const { agentFor, robotRequest } = await import('./robot_link.ts');
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-tls-'));
  const key = path.join(dir, 'key.pem');
  const cert = path.join(dir, 'cert.pem');
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=robot', '-days', '1', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  } catch {
    t.skip('no openssl');
    return;
  }
  const robot = await makeRobot();
  // The same robot, over HTTPS
  const secure = createTlsServer({ key: await readFile(key), cert: await readFile(cert) }, (req, res) => robot.server.emit('request', req, res));
  secure.on('upgrade', (req, socket, head) => robot.server.emit('upgrade', req, socket, head));
  await new Promise<void>((resolve) => secure.listen(0, '127.0.0.1', resolve));
  const url = `https://127.0.0.1:${(secure.address() as AddressInfo).port}`;
  const hub = await makeHub();
  try {
    const admin = await new Browser(hub.url).login('ada');
    const body = { id: 'tb1', url, login: { username: 'ada', password: PASSWORD } };
    const first = await admin.call('POST', '/api/robots', body);
    assert.equal(first.status, 409);
    assert.match(first.body.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    // Confirmed: pinned, and reached
    assert.equal((await admin.call('POST', '/api/robots', { ...body, fingerprint: first.body.fingerprint })).status, 201);
    await until(() => hub.hub.statusesFor('admin')[0]?.state === 'online', 'the link over HTTPS');
    const viewer = await new Browser(hub.url).login('vic');
    assert.equal((await viewer.call('GET', '/robots/tb1/api/info')).status, 200);
    // Another certificate: nothing sent to it
    const wrong = agentFor(url, first.body.fingerprint.replace(/^../, first.body.fingerprint.startsWith('00') ? '11' : '00'));
    await assert.rejects(robotRequest({ url, agent: wrong }, 'GET', '/api/info'), /certificate changed/);
    wrong.destroy();
  } finally {
    hub.hub.stop();
    hub.server.closeAllConnections();
    secure.closeAllConnections();
    hub.server.close();
    secure.close();
    robot.server.close();
    await hub.auth.stop();
    await robot.auth.stop();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
    await rm(hub.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
    await rm(robot.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('the robot’s files are streamed through the hub', async () => {
  await withFleet(async ({ hub, robot }) => {
    await pair(hub, robot);
    const { writeFile } = await import('node:fs/promises');
    const file = path.join(robot.dir, 'bag.db3');
    const content = Buffer.alloc(3 * 1024 * 1024, 7);
    await writeFile(file, content);
    const operator = await new Browser(hub.url).login('otto');
    const response = await fetch(`${hub.url}/robots/tb1/api/fs/download?path=${encodeURIComponent(file)}`, {
      headers: { Cookie: operator.cookie },
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition') ?? '', /bag\.db3/);
    assert.equal(Buffer.from(await response.arrayBuffer()).equals(content), true);
    // A viewer's role on the robot: not its files
    const viewer = await new Browser(hub.url).login('vic');
    const refused = await fetch(`${hub.url}/robots/tb1/api/fs/download?path=${encodeURIComponent(file)}`, {
      headers: { Cookie: viewer.cookie },
    });
    assert.equal(refused.status, 403);
  });
});

test('a robot not reached is told once, however often the hub tries again', async () => {
  // A port nobody listens on
  const server = createServer();
  const url = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  const link = new RobotLink(
    { id: 'tb9', name: 'Gone', url, tags: [], minRole: 'viewer', token: 'tsl_x', fingerprint: null, added: '' },
    silent,
  );
  const told: string[] = [];
  link.on('status', (status) => told.push(status.state));
  link.start();
  try {
    // Tries at once, after 1 s and after 3 s
    await new Promise((resolve) => setTimeout(resolve, 3500));
    assert.deepEqual(told, ['offline']);
  } finally {
    link.stop();
  }
});

test('the robots are made once per role and change, the pages told once for changes together', async () => {
  await withFleet(async ({ hub, robot }) => {
    let told = 0;
    hub.hub.onChange(() => told++);
    await pair(hub, robot);
    await until(() => told > 0, 'the pages told');
    assert.equal(hub.hub.robotsFor('viewer'), hub.hub.robotsFor('viewer'));
    assert.equal(hub.hub.statusesFor('admin'), hub.hub.statusesFor('admin'));
    // Added, then reached (connecting, online): told together
    assert.ok(told <= 2, `told ${told} times`);
  });
});

// A server of the hub's side, on 127.0.0.2: the robot, on this same computer,
// listens on 127.0.0.1 for the same port
async function hubSideServer(): Promise<{ server: Server; port: number; hits: string[] }> {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (req.url === '/wait') {
        // A long wait, as eulero's
        setTimeout(() => res.end('waited'), 300);
      } else if (req.url === '/big') {
        res.end(Buffer.alloc(3 * 1024 * 1024, 7));
      } else {
        res.end(`${body.length}:${body.subarray(0, 5).toString()}`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.2', resolve));
  return { server, port: (server.address() as AddressInfo).port, hits };
}

test('frames and --forward', () => {
  assert.deepEqual(unframe(frame(70000, Buffer.from('abc'))), { stream: 70000, data: Buffer.from('abc') });
  assert.equal(unframe(Buffer.from([1, 2])), null);
  assert.deepEqual(parseForward('8471'), { port: 8471, host: '127.0.0.1' });
  assert.deepEqual(parseForward('10.0.0.2:8471'), { port: 8471, host: '10.0.0.2' });
  assert.deepEqual(parseForward('[::1]:8471'), { port: 8471, host: '::1' });
  assert.throws(() => parseForward('22'), /1024 to 65535/);
  assert.throws(() => parseForward('x:y'), /\[host:\]port/);
  const registry = new ForwardRegistry();
  let changes = 0;
  registry.on('changed', () => changes++);
  const a = registry.add(8471);
  const b = registry.add(8471);
  assert.throws(() => registry.add(8471, '10.0.0.2'), /forwarded to 127.0.0.1 already/);
  a();
  a();
  assert.deepEqual([...registry.map], [[8471, '127.0.0.1']]);
  b();
  assert.deepEqual([...registry.map], []);
  assert.equal(changes, 2);
});

test('a robot reaches a port of the hub at its own 127.0.0.1, through the hub’s link', async () => {
  const side = await hubSideServer();
  try {
    await withFleet(async ({ hub, robot }) => {
      await pair(hub, robot);
      const status = () => hub.hub.statusesFor('admin')[0];
      assert.deepEqual(status().forwards, []);
      // Asked once the robot is linked: told it now
      const stop = hub.forwards.add(side.port, '127.0.0.2');
      await until(() => status().forwards[0]?.error === null, 'the robot listening');
      assert.deepEqual(status().forwards, [{ port: side.port, error: null }]);
      const at = `http://127.0.0.1:${side.port}`;
      // Requests both ways, an upload, a long wait, a download larger than
      // the link's buffer, at once
      const upload = Buffer.alloc(2 * 1024 * 1024 + 3, 0x61);
      const [posted, waited, big] = await Promise.all([
        fetch(`${at}/echo`, { method: 'POST', body: upload }).then((r) => r.text()),
        fetch(`${at}/wait`).then((r) => r.text()),
        fetch(`${at}/big`).then((r) => r.arrayBuffer()),
      ]);
      assert.equal(posted, `${upload.length}:aaaaa`);
      assert.equal(waited, 'waited');
      assert.equal(big.byteLength, 3 * 1024 * 1024);
      assert.ok(new Uint8Array(big).every((byte) => byte === 7));
      assert.deepEqual(side.hits.sort(), ['GET /big', 'GET /wait', 'POST /echo']);
      // No longer forwarded: the robot stops listening
      stop();
      await until(() => status().forwards.length === 0, 'the robot no longer listening');
      await assert.rejects(fetch(`${at}/echo`));
      // A robot reached again listens again
      hub.forwards.add(side.port, '127.0.0.2');
      await until(() => status().forwards[0]?.error === null, 'the robot listening again');
      for (const ws of robot.links.clients) {
        ws.terminate();
      }
      await until(() => status().state !== 'online', 'the link down');
      await until(() => status().state === 'online' && status().forwards[0]?.error === null, 'the link back');
      assert.equal(await fetch(`${at}/wait`).then((r) => r.text()), 'waited');
    });
  } finally {
    side.server.close();
  }
});

test('a robot listens for no port of a hub whose token is not an administrator’s', async () => {
  const side = await hubSideServer();
  try {
    await withFleet(async ({ hub, robot }) => {
      hub.forwards.add(side.port, '127.0.0.2');
      const made = await robot.auth.tokens.add('fleet', 'operator');
      const admin = await new Browser(hub.url).login('ada');
      assert.equal((await admin.call('POST', '/api/robots', { id: 'tb1', url: robot.url, token: made.token })).status, 201);
      await until(() => hub.hub.statusesFor('admin')[0]?.forwards.length === 1, 'the robot refusing');
      assert.match(hub.hub.statusesFor('admin')[0].forwards[0].error ?? '', /not an administrator’s/);
      await assert.rejects(fetch(`http://127.0.0.1:${side.port}/echo`));
    });
  } finally {
    side.server.close();
  }
});
