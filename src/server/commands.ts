// Runs the bash commands of the button widgets, and of the plugins' widgets
// that run one (PluginContext.commandWidget). A command is looked up in the
// saved panel, never taken from the client, and runs at most once at a time
// per widget and robot. Its state (running, exit status, output) is broadcast
// to every client, so that all of them show the same buttons running.
//
// A widget reaching a robot (on a hub, tassello --hub: src/shared/robots.ts)
// runs its command there: the hub asks the robot over its link (RemoteRuns,
// robot_link.ts), and tells the pages its state as of a command of its own.

import { EventEmitter } from 'node:events';

import type { AuthUser } from '../shared/auth.ts';
import type { CommandState, RunState } from '../shared/protocol.ts';
import { LOCAL_ROBOT, resolveTarget, type RobotInfo } from '../shared/robots.ts';
import type { CommandWidget } from './api.ts';
import type { PanelStore } from './panels.ts';
import { setLatest, type ProcessRunner } from './processes.ts';
import type { Logger } from './util.ts';

// Where the commands of the widgets reaching a robot run: its link
export interface RemoteRuns {
  // Throws if the robot cannot run it (not reached, a token that is not an
  // administrator's)
  exec(robot: string, key: string, command: string, domainId: number | null, user: AuthUser, label: string): void;
  kill(robot: string, key: string): void;
}

interface CommandEvents {
  state: [CommandState];
}

// "<panel id>/<widget id>@<robot>": no id has / or @
export function commandKey(panelId: string, widgetId: string, robot: string): string {
  return `${panelId}/${widgetId}@${robot}`;
}

function parseKey(key: string): { panelId: string; widgetId: string; robot: string } | null {
  const match = /^([^/@]+)\/([^/@]+)@([^/@]+)$/.exec(key);
  return match ? { panelId: match[1], widgetId: match[2], robot: match[3] } : null;
}

// The ProcessRunner's keys of this server's runs
const LOCAL_PREFIX = 'panel:';

export class CommandRunner extends EventEmitter<CommandEvents> {
  private readonly store: PanelStore;
  private readonly logger: Logger;
  private readonly processes: ProcessRunner;
  // The last state of the commands run on robots, by key: the latest
  // MAX_STATES (processes.ts), and those running
  private readonly remoteStates = new Map<string, CommandState>();
  private remote: RemoteRuns | null = null;
  // The robots of the hub that a user's role reaches; none if not a hub
  private robots: (user: AuthUser) => RobotInfo[] = () => [];
  // The widget types that run a command, by type
  private readonly widgets = new Map<string, CommandWidget>([['button', { property: 'command' }]]);

  constructor(store: PanelStore, logger: Logger, processes: ProcessRunner) {
    super();
    this.store = store;
    this.logger = logger;
    this.processes = processes;
    processes.on('state', (key, state) => {
      const command = key.startsWith(LOCAL_PREFIX) ? parseKey(key.slice(LOCAL_PREFIX.length)) : null;
      if (command) {
        this.emit('state', toCommandState(command, state));
      }
    });
  }

  // A hub: where the commands of its robots' widgets run
  useRobots(remote: RemoteRuns, robots: (user: AuthUser) => RobotInfo[]): void {
    this.remote = remote;
    this.robots = robots;
  }

  registerWidget(type: string, command: CommandWidget): void {
    if (this.widgets.has(type)) {
      throw new Error(`Widgets of type "${type}" already run a command`);
    }
    this.widgets.set(type, command);
  }

  snapshot(): CommandState[] {
    const local = this.processes
      .snapshot((key) => key.startsWith(LOCAL_PREFIX))
      .flatMap(({ key, state }) => {
        const command = parseKey(key.slice(LOCAL_PREFIX.length));
        return command ? [toCommandState(command, state)] : [];
      });
    return [...local, ...[...this.remoteStates.values()].map((state) => ({ ...state }))];
  }

  // Runs the widget's command on its robot: picked is the robot the page
  // shows the panel for, when chosen when viewing. Throws if the button or its
  // command cannot be found, or its robot reached.
  async run(panelId: string, widgetId: string, picked: string | null, user: AuthUser): Promise<void> {
    const panel = await this.store.get(panelId);
    const widget = panel?.widgets.find((w) => w.id === widgetId);
    const spec = widget && this.widgets.get(widget.type);
    if (!panel || !widget || !spec) {
      throw new Error(`Panel "${panelId}" has no widget "${widgetId}" running a command: is it saved?`);
    }
    const value = widget.config[spec.property];
    const command = (typeof value === 'string' ? value : (spec.fallback ?? '')).trim();
    if (!command) {
      throw new Error('This widget has no command to run');
    }
    const resolution = resolveTarget(panel, picked, widget, this.robots(user));
    if (resolution.kind === 'unpicked') {
      throw new Error('Choose the robot of this panel first');
    }
    if (resolution.kind === 'unknown') {
      throw new Error(resolution.reason);
    }
    const { robot, domainId } = resolution.target;
    const key = commandKey(panelId, widgetId, robot);
    const name = typeof widget.config.label === 'string' && widget.config.label ? widget.config.label : widgetId;
    const label = `${panel.name} / ${name}${robot === LOCAL_ROBOT ? '' : ` on ${robot}`} (${user.username})`;
    if (robot === LOCAL_ROBOT) {
      this.processes.start(
        LOCAL_PREFIX + key,
        command,
        // On the widget's ROS domain, as the widget
        domainId === null ? {} : { ROS_DOMAIN_ID: String(domainId) },
        label,
      );
      return;
    }
    if (!this.remote) {
      throw new Error('This server reaches no robots');
    }
    if (this.remoteStates.get(key)?.running) {
      return;
    }
    this.remote.exec(robot, key, command, domainId, user, label);
  }

  // robot: of the run (its CommandState's)
  stop(panelId: string, widgetId: string, robot: string = LOCAL_ROBOT): void {
    const key = commandKey(panelId, widgetId, robot);
    if (robot === LOCAL_ROBOT) {
      this.processes.stop(LOCAL_PREFIX + key);
    } else if (this.remoteStates.get(key)?.running) {
      this.remote?.kill(robot, key);
    }
  }

  // What a robot says of a command run there (its times in this server's
  // clock)
  remoteState(key: string, state: RunState): void {
    const command = parseKey(key);
    if (!command || command.robot === LOCAL_ROBOT) {
      return;
    }
    const copy = toCommandState(command, state);
    setLatest(this.remoteStates, key, copy, (_, kept) => kept.running);
    this.emit('state', { ...copy });
  }

  // The runs on a robot, as it knows them (on connection): those it does not
  // know, it forgot (restarted)
  remoteRuns(robot: string, known: Set<string>): void {
    for (const [key, state] of this.remoteStates) {
      if (state.running && parseKey(key)?.robot === robot && !known.has(key)) {
        this.remoteState(key, { ...state, running: false, finishedAt: Date.now(), error: `${robot} restarted` });
      }
    }
  }

  // A robot removed from the hub: its runs forgotten
  forgetRobot(robot: string): void {
    for (const key of this.remoteStates.keys()) {
      if (parseKey(key)?.robot === robot) {
        this.remoteStates.delete(key);
      }
    }
  }

  // The server is shutting down: the runs on robots go on there
  stopAll(): void {
    this.processes.stopAll();
  }
}

function toCommandState(command: { panelId: string; widgetId: string; robot: string }, state: RunState): CommandState {
  return {
    ...state,
    panelId: command.panelId,
    widgetId: command.widgetId,
    ...(command.robot !== LOCAL_ROBOT && { robot: command.robot }),
  };
}
