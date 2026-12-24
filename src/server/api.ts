// The server side of a Tassello plugin, published as `tassello/server`: what a
// plugin's server module exports, and what it is given. A plugin extends the
// server with requests and streams its widgets reach through the page's
// connection (connection.request and connection.subscribePlugin of
// `tassello/sdk`), and with widgets that run commands.
//
//   import type { TasselloPlugin } from 'tassello/server';
//
//   export default {
//     activate(ctx) {
//       ctx.handle('greet', (params) => `Hello ${String(params)} from ${ctx.node.name()}`, { role: 'viewer' });
//     },
//   } satisfies TasselloPlugin;
//
// Importing only types keeps the module free of `tassello` at run time: the
// server gives the plugin everything it needs, the ROS node included.

import type rclnodejs from 'rclnodejs';

import type { AuthUser, Role } from '../shared/auth.ts';
import type { Logger } from './util.ts';

export type { Logger };

// The page a request or stream comes from: one per open page, until it closes
export interface PluginSession {
  readonly id: string;
  // Who signed in on the page (see src/shared/auth.ts): a plugin may refuse
  // more than its handlers' roles do, e.g. by its params
  readonly user: AuthUser;
  // The ROS domain (ROS_DOMAIN_ID) of the page's panel: ctx.nodeOf(session)
  // is the server's node on it
  readonly domainId: number;
}

// Who may call a request or open a stream: the server refuses the others
// before the handler runs, with "Not allowed for your role". Requests are an
// operator's unless said, streams a viewer's.
export interface HandlerOptions {
  role?: Role;
}

// Answers a request: its result (or a promise of it), sent to the page as
// JSON. What it throws is the page's error.
export type RequestHandler = (params: unknown, session: PluginSession) => unknown;

// Opens a stream for a page: emit sends it data, as often as needed. Returns
// what closes it, called when the page unsubscribes or goes away.
export type StreamHandler = (
  params: unknown,
  emit: (data: unknown) => void,
  session: PluginSession,
) => (() => void) | void;

// A widget type that runs a bash command of its config on the robot, like the
// button: the page asks to run it by panel and widget, the server reads the
// command from the saved panel (never from the page) and broadcasts its state
// and output (useCommandState of `tassello/sdk`).
export interface CommandWidget {
  // The config property holding the command
  property: string;
  // The command when the property is not set, as the widget's default
  fallback?: string;
}

// How the robot is, for the phones' lists of robots. null: the robot does not
// know. What is left out is as the server finds it (docs/mobile.md).
export interface RobotStatusFields {
  // 0 to 100
  battery?: number | null;
  charging?: boolean | null;
  emergencyStop?: boolean | null;
}

export interface PluginContext {
  // The plugin's package name: what its widgets address it by
  readonly name: string;
  // The plugin's directory, where its package.json is
  readonly dir: string;
  // The server's ROS node, shared by every plugin: create publishers,
  // subscriptions and clients on it. On the server's own ROS domain: a panel
  // may be on another (see nodeOf)
  readonly node: rclnodejs.Node;
  // The server's node on the ROS domain of a page's panel, for a request or
  // a stream to reach what that page's widgets do: `node` for a panel on the
  // server's own domain
  nodeOf(session: PluginSession): rclnodejs.Node;
  readonly rclnodejs: typeof rclnodejs;
  readonly logger: Logger;
  handle(method: string, handler: RequestHandler, options?: HandlerOptions): void;
  stream(name: string, handler: StreamHandler, options?: HandlerOptions): void;
  commandWidget(type: string, command: CommandWidget): void;
  // Whether this server is a hub (tassello --hub): it reaches other robots'
  // Tassellos
  readonly hub: boolean;
  // A hub's: its robots reach this port of the hub's computer at their own
  // 127.0.0.1:<port>, through the link the hub keeps to each (for robots the
  // network does not let reach the hub, a VPN or a NAT between). The bytes go
  // as they are, to host (127.0.0.1 if not given), a host of the hub's side.
  // Returns what stops it. A robot listens only for a hub whose token is an
  // administrator's; its status says whether it does (RobotStatus.forwards).
  // A server that is not a hub keeps it, and forwards nothing.
  forwardToRobots(port: number, options?: { host?: string }): () => void;
  // Says how the robot is where the server does not find it by itself, or
  // finds it wrong (it reads the battery of a sensor_msgs/msg/BatteryState
  // topic): read is called at most once a second while a phone lists the
  // robot, and has a second to answer. Of several plugins, the first loaded to
  // say something is believed.
  provideStatus(read: () => RobotStatusFields | Promise<RobotStatusFields>): void;
  // Called when the server stops, before the node is destroyed
  onShutdown(callback: () => void | Promise<void>): void;
}

export interface TasselloPlugin {
  activate(context: PluginContext): void | Promise<void>;
}

// For plugins that prefer a function to `satisfies TasselloPlugin`
export function definePlugin(plugin: TasselloPlugin): TasselloPlugin {
  return plugin;
}
