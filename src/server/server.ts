// Tassello's server: a ROS node serving the dashboard's page, the REST API
// (/api, see http.ts), the plugins' client files (/plugins/<name>/) and the
// WebSocket (/ws, see ../shared/protocol.ts) through which the widgets reach
// ROS and the shell. Started by the command line (cli.ts).
//
// The port, the panels directory and the hub are also ROS parameters, whose
// defaults are the options given: --ros-args -p port:=8000 -p panels_dir:=<dir>
// -p hub:=true
//
// Who may do what is auth.ts's: a page's WebSocket opens only for a signed-in
// user, from the dashboard's own pages, and each of its messages needs a role
// (src/shared/auth.ts).
//
// A page connects on its panel's ROS domain (/ws?domain=<id>, the server's own
// without one): its widgets reach the ROS node the server keeps on that domain
// (domains.ts), the rest (terminals, services, files) being shared.

import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import os from 'node:os';
import path from 'node:path';

import rclnodejs from 'rclnodejs';
import { WebSocketServer, type WebSocket } from 'ws';

import { roleAtLeast, type AuthUser, type Role } from '../shared/auth.ts';
import { MOBILE_CONTRACT, type RobotIdentity } from '../shared/mobile.ts';
import { isDomainId, MAX_DOMAIN_ID } from '../shared/panel.ts';
import { PROTOCOL_VERSION, type ServerInfo } from '../shared/protocol.ts';
import { LOCAL_ROBOT } from '../shared/robots.ts';
import { Announcement } from './announce.ts';
import { ACTING_USER_HEADER, Auth, type Identity } from './auth.ts';
import { BehaviorTreeFiles } from './behavior_tree_files.ts';
import { CommandRunner } from './commands.ts';
import { DeviceStore } from './devices.ts';
import { RosDomains, type RosDomain } from './domains.ts';
import { createRequestHandler } from './http.ts';
import { Hub, type Ending } from './hub.ts';
import { ForwardRegistry } from './forward.ts';
import { HubLinkSession } from './hub_link.ts';
import { robotId } from './identity.ts';
import { makeMessageCode } from './message_code.ts';
import { MobileModules } from './mobile_code.ts';
import { robotAddresses } from './network_interfaces.ts';
import { Networking } from './networking.ts';
import { HttpError, mayUseTarget, PanelRoles, PanelStore, seesPanel } from './panels.ts';
import { findPlugins, PluginHost, readPlugin, type Plugin } from './plugins.ts';
import { ProcessRunner } from './processes.ts';
import { RobotStatusMonitor } from './robot_status.ts';
import { Session } from './session.ts';
import { SystemMonitor } from './system.ts';
import { SystemdServices } from './systemd.ts';
import { Terminals } from './terminals.ts';
import { ownCertificate } from './tls_self_signed.ts';
import { TokenStore } from './tokens.ts';
import { UserStore } from './users.ts';
import {
  defaultAuthDirectory,
  defaultPanelsDirectory,
  errorMessage,
  keepAlive,
  keepSecret,
  refuseUpgrade,
  tasselloRoot,
  tasselloVersion,
} from './util.ts';

export interface ServerOptions {
  port: number;
  // Of the HTTP server, every interface if not given
  host?: string;
  // ~/.local/share/tassello/panels if not given: created on first start, with
  // the example panels of Tassello and of the plugins
  panelsDir?: string;
  // Folders or package names of plugins to load, before those found
  plugins: string[];
  // Also load the plugins found in the ament index and in node_modules
  discoverPlugins: boolean;
  nodeName: string;
  // Sign-in, on unless false
  auth: boolean;
  // The users and the sessions, ~/.local/share/tassello/auth if not given
  authDir?: string;
  // Hours without a request or a message after which a session ends
  sessionIdleHours: number;
  // HTTPS with this certificate and its key (PEM files: --tls-cert, --tls-key)
  // or with Tassello's own (--tls), else HTTP
  tls?: { cert: string; key: string } | 'self-signed';
  // Who has not signed in: a viewer, or nobody (null, the default)
  anonymousRole?: 'viewer' | null;
  // The sites that may frame the page (util.ts checkFrameAncestors)
  frameAncestors?: string;
  // A hub: its pages may also reach other robots' Tassellos (hub.ts)
  hub: boolean;
  // A hub's ports its robots reach at their own 127.0.0.1, through its links
  // (forward.ts): port, and the host of the hub's side it goes to
  forwards?: { port: number; host: string }[];
  // The robot's name for the phones, the computer's if not given
  name?: string;
  // Told the phones of the robot's networks (announce.ts)
  announce: boolean;
}

// Resolves once the server listens; the process exits when it stops
export async function startServer(options: ServerOptions): Promise<void> {
  await rclnodejs.init();
  // Shut down below instead, after closing the connections
  rclnodejs.removeSignalHandlers();
  const node = new rclnodejs.Node(options.nodeName);
  const logger = node.getLogger();
  // Before anything uses them
  await makeMessageCode(logger);

  function parameter(name: string, type: rclnodejs.ParameterType, value: unknown): unknown {
    return node.declareParameter(new rclnodejs.Parameter(name, type, value)).value;
  }
  const port = Number(parameter('port', rclnodejs.ParameterType.PARAMETER_INTEGER, BigInt(options.port)));
  const panelsDir =
    String(parameter('panels_dir', rclnodejs.ParameterType.PARAMETER_STRING, options.panelsDir ?? '')) ||
    defaultPanelsDirectory();
  const isHub = Boolean(parameter('hub', rclnodejs.ParameterType.PARAMETER_BOOL, options.hub));

  const root = tasselloRoot();
  const wwwDir = existsSync(path.join(root, 'dist', 'www', 'index.html')) ? path.join(root, 'dist', 'www') : null;
  if (!wwwDir) {
    logger.warn('The dashboard page is not built (npm run build): serving the API only');
  }

  const plugins: Plugin[] = [];
  for (const location of await findPlugins(options.plugins, options.discoverPlugins, root)) {
    try {
      const plugin = await readPlugin(location);
      if (plugins.some((p) => p.name === plugin.name)) {
        logger.warn(`Plugin ${plugin.name} found twice: ignoring the one in ${plugin.dir}`);
        continue;
      }
      plugins.push(plugin);
      logger.info(`Plugin ${plugin.name} ${plugin.version} (${location.source}: ${plugin.dir})`);
    } catch (e) {
      // Named on the command line: not to be missed
      if (location.source === 'command line') {
        throw e;
      }
      logger.warn(`Skipping a plugin: ${errorMessage(e)}`);
    }
  }

  const store = new PanelStore(
    panelsDir,
    // A robot's own examples first
    [...plugins.flatMap((p) => (p.panelsDir ? [p.panelsDir] : [])), path.join(root, 'panels')],
    logger,
  );
  const examples = await store.init();
  if (examples > 0) {
    logger.info(`Created ${panelsDir} with ${examples} example panel(s)`);
  }
  logger.info(`Panels in ${panelsDir}`);

  // Next to the panels
  const uploadsDir = path.join(path.dirname(panelsDir), 'images');
  // The ROS side of the widgets, on the server's domain and on those of the
  // panels
  const domains = new RosDomains(node, logger, uploadsDir);
  logger.info(`ROS domain ${domains.serverDomainId}`);
  // The commands of the buttons, and those hubs run here
  const processes = new ProcessRunner(logger);
  const commands = new CommandRunner(store, logger, processes);
  const systemd = new SystemdServices(logger);
  const terminals = new Terminals(logger);
  const networking = new Networking(logger);
  const system = new SystemMonitor(logger);
  const behaviorTreeFiles = new BehaviorTreeFiles(uploadsDir, logger);
  const authDir = options.authDir ?? defaultAuthDirectory();
  const robot: RobotIdentity = {
    id: await robotId(authDir, logger),
    name: options.name ?? os.hostname(),
    contract: MOBILE_CONTRACT,
    auth: options.auth,
    hub: isHub,
  };
  const files = typeof options.tls === 'object' ? options.tls : undefined;
  const tlsDir = path.join(authDir, 'tls');
  const own = options.tls === 'self-signed' ? await ownCertificate(tlsDir) : undefined;
  // PEM, whichever certificate it is
  const tls = own
    ? { cert: own.cert, key: own.key }
    : files && { cert: readFileSync(files.cert), key: readFileSync(files.key) };
  if (own) {
    logger.info(`HTTPS with Tassello's own certificate, SHA-256 ${own.fingerprint} (${tlsDir})`);
    if (own.made === 'renewed' || own.made === 'new-key') {
      const reason = own.made === 'new-key' ? 'The kept key could not be used, so a new one was made. ' : '';
      logger.warn(
        `${reason}A new certificate: hubs and phones that pinned the old one must pair with this robot again (hubs: tassello robots remove <id>, then tassello robots add … --fingerprint ${own.fingerprint})`,
      );
    }
  }
  const auth = new Auth({
    enabled: options.auth,
    users: new UserStore(path.join(authDir, 'users.json')),
    dir: authDir,
    port,
    tls: options.tls !== undefined,
    idleHours: options.sessionIdleHours,
    anonymousRole: options.anonymousRole ?? null,
    hostname: os.hostname(),
    logger,
    tokens: new TokenStore(path.join(authDir, 'tokens.json')),
    devices: new DeviceStore(path.join(authDir, 'devices.json')),
    robot: {
      identity: robot,
      fingerprint: tls ? Buffer.from(new X509Certificate(tls.cert).fingerprint256.replaceAll(':', ''), 'hex').toString('base64url') : null,
      addresses: (req) => robotAddresses(req.headers, { port, tls: tls !== undefined, host: options.host }),
    },
    hub: isHub,
  });
  await auth.init();
  // The password hashes: never in a page, whatever reads files for one
  keepSecret(authDir);
  if (auth.enabled) {
    logger.info(`Users in ${authDir}`);
    if (options.anonymousRole === 'viewer') {
      logger.warn('--anonymous-role viewer: anyone who opens the page watches the robot without signing in');
    }
  } else {
    logger.warn('Sign-in is turned off (--no-auth): anyone who opens the page can do anything');
  }
  if (!options.tls && auth.enabled) {
    logger.warn('Served over HTTP: passwords and sessions cross the network readable, use HTTPS (--tls, or --tls-cert and --tls-key) or a proxy');
  }
  // The ports a hub's robots reach through its links: of its command line
  // and its plugins. Kept by a server that is not a hub, never used
  const forwards = new ForwardRegistry();
  if (options.forwards?.length && !isHub) {
    logger.warn('--forward is a hub’s (--hub): no robot reaches the ports given');
  }
  for (const { port: forwarded, host } of options.forwards ?? []) {
    forwards.add(forwarded, host);
    if (isHub) {
      logger.info(`The robots reach ${host}:${forwarded} at their own 127.0.0.1:${forwarded}`);
    }
  }
  const host = new PluginHost(plugins);
  await host.activate({
    node,
    nodeOf: (domainId) => domains.madeDomain(domainId).node,
    rclnodejs,
    logger,
    commandWidget: (type, command) => commands.registerWidget(type, command),
    hub: isHub,
    forwardToRobots: (forwarded, host) => forwards.add(forwarded, host),
  });
  const sessions = new Set<Session>();

  // Who sees each panel: a panel's changes and its commands' states reach
  // only the pages of those
  const panelRoles = new PanelRoles(store);
  await panelRoles.load();
  store.on('changed', (id, deleted, origin, { before, after }) => {
    for (const session of sessions) {
      const role = session.user.role;
      if (seesPanel(role, after)) {
        session.send({ type: 'panels.changed', id, deleted, origin });
      } else if (before !== null && seesPanel(role, before)) {
        // Hidden from them now: gone, as far as they know
        session.send({ type: 'panels.changed', id, deleted: true, origin });
      }
    }
  });
  commands.on('state', (state) => {
    const send = (minRole: Role | null) => {
      for (const session of sessions) {
        if (seesPanel(session.user.role, minRole)) {
          session.send({ type: 'command', state });
        }
      }
    };
    const known = panelRoles.known(state.panelId);
    if (known === undefined) {
      void panelRoles.of(state.panelId).then(send);
    } else {
      send(known);
    }
  });

  // The domain a page asks for (/ws?domain=<id>, /api/topics?domain=<id>),
  // made the first time: the server's own if none
  async function domainFor(user: AuthUser, value: string | null): Promise<RosDomain> {
    if (value === null || value.trim() === '') {
      return domains.serverDomain;
    }
    const id = Number(value);
    if (!isDomainId(id)) {
      throw new HttpError(400, `The ROS domain must be an integer between 0 and ${MAX_DOMAIN_ID}`);
    }
    const reachable =
      id === domains.serverDomainId ||
      user.role === 'admin' ||
      mayUseTarget(
        user.role,
        { robot: LOCAL_ROBOT, domainId: id },
        domains.serverDomainId,
        await store.access(),
        hub?.robotsFor(user.role) ?? [],
      );
    if (!reachable) {
      throw new HttpError(403, `None of your panels is on ROS domain ${id}`);
    }
    try {
      return await domains.get(id);
    } catch (e) {
      logger.error(`ROS domain ${id}: ${errorMessage(e)}`);
      throw new HttpError(500, `Could not reach ROS domain ${id}: ${errorMessage(e)}`);
    }
  }

  // What is connected, with who it is: ended when they sign out, or may no
  // longer do what they did
  const signedIn = new Map<Ending, Identity>();

  // A hub: its robots, and what it relays to them
  const hub = isHub
    ? new Hub({
        auth,
        panels: store,
        commands,
        robotsFile: path.join(authDir, 'robots.json'),
        hostname: os.hostname(),
        serverDomainId: domains.serverDomainId,
        logger,
        register: (connection, identity) => {
          signedIn.set(connection, identity);
          return () => signedIn.delete(connection);
        },
        keepAlive: (ws, what) => keepAlive(ws, what, logger),
        forwards,
      })
    : null;
  await hub?.start();

  // For the phones' lists of robots
  const robotStatus = new RobotStatusMonitor({
    topics: domains.serverDomain.services.topics,
    diagnostics: domains.serverDomain.services.diagnostics,
    listTopics: () => node.getTopicNamesAndTypes() as { name: string; types: string[] }[],
    providers: () => host.statusProviders,
    logger,
  });

  const pluginVersions = Object.fromEntries(plugins.map((plugin) => [plugin.name, plugin.version]));
  const info = (): ServerInfo => ({
    hostname: os.hostname(),
    version: tasselloVersion(),
    protocol: PROTOCOL_VERSION,
    hub: isHub,
    auth: auth.enabled,
    domainId: domains.serverDomainId,
    plugins: pluginVersions,
  });
  const handler = createRequestHandler({
    store,
    wwwDir,
    logger,
    plugins: host,
    auth,
    // Browsers would refuse Tassello's own certificate outright once told HSTS
    hsts: files !== undefined,
    frameAncestors: options.frameAncestors,
    uploadsDir,
    info,
    robot,
    status: () => robotStatus.read(),
    mobile: new MobileModules(root, tasselloVersion(), plugins, logger),
    hub: hub ?? undefined,
    topics: async (user, domain) =>
      (await domainFor(user, domain)).node
        .getTopicNamesAndTypes()
        .map(({ name, types }) => ({ name, types }))
        .sort((a, b) => a.name.localeCompare(b.name)),
  });
  const server = tls
    ? createTlsServer(tls, handler)
    : createServer(handler);
  // Uploads and downloads of the File Manager take as long as they take
  server.requestTimeout = 0;

  // The WebSockets: the pages' (/ws), the hubs' links (/hub-link), and a
  // hub's pages' to its robots (/robots/<id>/ws). The pages' messages are
  // small: velocities, subscriptions.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  const linkServer = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost');
    const refuse = (status: number, reason: string) => refuseUpgrade(socket, status, reason);
    if (pathname === '/ws') {
      auth.verifyUpgrade(req).then(
        async (identity) => {
          if (!('user' in identity)) {
            return refuse(identity.status, identity.reason);
          }
          // Before the connection opens: its first messages need the domain
          let domain: RosDomain;
          try {
            domain = await domainFor(identity.user, searchParams.get('domain'));
          } catch (e) {
            return refuse(e instanceof HttpError ? e.status : 500, errorMessage(e));
          }
          wss.handleUpgrade(req, socket, head, (ws) => onPage(ws, req, identity, domain));
        },
        () => refuse(500, 'Internal error'),
      );
    } else if (pathname === '/hub-link') {
      auth.identify(req).then(
        (identity) => {
          // A hub, with its token, for itself: no page, no user of its own
          if (!identity?.token || req.headers.origin !== undefined || req.headers[ACTING_USER_HEADER] !== undefined) {
            return refuse(401, 'Only for a hub, with an access token of this server');
          }
          linkServer.handleUpgrade(req, socket, head, (ws) => onLink(ws, req, identity));
        },
        () => refuse(500, 'Internal error'),
      );
    } else if (pathname.startsWith('/robots/') && hub) {
      hub.upgrade(req, socket, head);
    } else {
      refuse(404, 'No WebSocket here');
    }
  });

  function onPage(ws: WebSocket, req: IncomingMessage, identity: Identity, domain: RosDomain): void {
    const session = new Session(
      ws,
      {
        ...domain.services,
        domainId: domain.id,
        domainEnv: domain.env,
        serverDomainId: domains.serverDomainId,
        commands,
        systemd,
        terminals,
        networking,
        behaviorTreeFiles,
        system,
        plugins: host,
        panelRoles,
        hostname: os.hostname(),
        robots: hub,
      },
      identity.user,
      () => identity.session && auth.touch(identity.session),
      req.socket.localAddress ?? null,
    );
    sessions.add(session);
    signedIn.set(session, identity);
    logger.debug(`Page connected from ${req.socket.remoteAddress} (${identity.user.username}), on ROS domain ${domain.id}`);
    keepAlive(ws, `Page at ${req.socket.remoteAddress}`, logger);
    ws.on('close', () => {
      signedIn.delete(session);
      if (sessions.delete(session)) {
        session.close();
      }
    });
    ws.on('error', (e) => logger.warn(`WebSocket error: ${errorMessage(e)}`));
  }

  function onLink(ws: WebSocket, req: IncomingMessage, identity: Identity): void {
    const link = new HubLinkSession(ws, identity, {
      processes,
      hostname: os.hostname(),
      version: tasselloVersion(),
      serverDomainId: domains.serverDomainId,
      plugins: pluginVersions,
      logger,
    });
    signedIn.set(link, identity);
    logger.info(`Hub linked: ${identity.user.username} (${identity.user.role}), from ${req.socket.remoteAddress}`);
    keepAlive(ws, `Hub ${identity.user.username}`, logger);
    ws.on('close', () => {
      signedIn.delete(link);
      link.close();
      logger.info(`Hub unlinked: ${identity.user.username}`);
    });
    ws.on('error', (e) => logger.warn(`Hub link: ${errorMessage(e)}`));
  }

  // Signed out, or no longer allowed what they were: their pages connect again
  // (or go back to the sign-in), as who they are now; a hub's, as its token
  // allows now
  async function recheck(only: { username?: string; token?: string; device?: string } | null): Promise<void> {
    for (const [connection, identity] of signedIn) {
      if (identity.token) {
        if (only && only.token !== identity.token) {
          continue;
        }
        const role = auth.tokenRole(identity.token);
        if (role === null) {
          connection.end(4401, 'Access token removed');
        } else if (!roleAtLeast(role, identity.user.role)) {
          connection.end(4403, 'Role changed');
        }
        continue;
      }
      if (only && only.username !== identity.user.username && (!identity.device || only.device !== identity.device)) {
        continue;
      }
      if (!identity.session && !identity.device) {
        continue;
      }
      const user = identity.device ? await auth.deviceUser(identity.device) : await auth.lookup(identity.session ?? '');
      if (!user) {
        connection.end(4401, 'Signed out');
      } else if (user.role !== identity.user.role) {
        connection.end(4403, 'Role changed');
      }
    }
  }
  auth.on('changed', (username) => void recheck({ username }));
  auth.on('token', (token) => void recheck({ token }));
  auth.on('device', (device) => void recheck({ device }));
  // Sessions that expired meanwhile
  const sweep = setInterval(() => void recheck(null), 60_000);
  sweep.unref();
  // The tokens the command line changed (tassello tokens): told as 'token'
  const stopTokensWatch = auth.tokens.watch(2000, (e) => logger.warn(`Access tokens: ${errorMessage(e)}`));

  const announcement = options.announce
    ? new Announcement({ robot, port, host: options.host, tls: options.tls !== undefined, logger })
    : null;

  let stopping = false;
  function shutdown(code: number): void {
    if (stopping) {
      return;
    }
    stopping = true;
    hub?.stop();
    commands.stopAll();
    systemd.stopAll();
    terminals.stopAll();
    networking.stopAll();
    system.stop();
    robotStatus.stop();
    clearInterval(sweep);
    stopTokensWatch();
    // Stops the robot if a page was driving it, while the node still runs
    for (const session of sessions) {
      session.close();
    }
    sessions.clear();
    for (const ws of [...wss.clients, ...linkServer.clients]) {
      ws.terminate();
    }
    wss.close();
    linkServer.close();
    server.close();
    behaviorTreeFiles.stopAll();
    for (const domain of domains.all()) {
      domain.services.actions.stopAll();
    }
    // Time for those last zero velocities to leave, and for the bags being
    // recorded to be completed
    void Promise.all([
      host.shutdown(logger),
      ...domains.all().map((domain) => domain.services.rosbags.stopAll()),
      auth.stop(),
      announcement?.stop(),
      new Promise((resolve) => setTimeout(resolve, 200)),
    ]).finally(() => {
      domains.destroyOthers();
      node.destroy();
      rclnodejs.shutdown();
      process.exit(code);
    });
  }
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  server.on('error', (e) => {
    logger.error(`HTTP server: ${errorMessage(e)}`);
    shutdown(1);
  });
  node.spin();
  await new Promise<void>((resolve) => server.listen(port, options.host, resolve));
  logger.info(`Dashboard at ${options.tls ? 'https' : 'http'}://${os.hostname()}:${port}`);
  announcement?.start();
}
