// The robot's side of a hub's link (/hub-link, see LinkRequest in
// src/shared/protocol.ts): a hub (tassello --hub) with an access token of this
// server's keeps it open, to know the robot is there and what it runs, and to
// run the commands of its own panels' buttons here.
//
// Those commands come from the hub's panels, which its administrators make:
// this server runs them only for a hub whose token is an administrator's
// (who could open a terminal here anyway), and never for a page, which a
// page's own connection (/ws) refuses. They run with the hub's runs' keys,
// apart from this server's buttons', whose states its pages never see.

import { WebSocket } from 'ws';

import type { LinkMessage, LinkRequest, RunState } from '../shared/protocol.ts';
import { isDomainId } from '../shared/panel.ts';
import { PROTOCOL_VERSION } from '../shared/protocol.ts';
import type { Identity } from './auth.ts';
import type { ProcessRunner } from './processes.ts';
import { errorMessage, type Logger } from './util.ts';

export interface HubLinkServices {
  processes: ProcessRunner;
  hostname: string;
  version: string;
  serverDomainId: number;
  plugins: Record<string, string>;
  logger: Logger;
}

const MAX_COMMAND = 64 * 1024;
const KEY_PATTERN = /^[^\s]{1,300}$/;

export class HubLinkSession {
  private readonly ws: WebSocket;
  readonly identity: Identity;
  private readonly services: HubLinkServices;
  // The ProcessRunner's keys of this hub's runs
  private readonly prefix: string;
  private readonly onState: (key: string, state: RunState) => void;

  constructor(ws: WebSocket, identity: Identity, services: HubLinkServices) {
    this.ws = ws;
    this.identity = identity;
    this.services = services;
    this.prefix = `hub:${identity.token}:`;
    this.onState = (key, state) => {
      if (key.startsWith(this.prefix)) {
        this.send({ type: 'link.run', key: key.slice(this.prefix.length), state });
      }
    };
    services.processes.on('state', this.onState);
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        this.onMessage(data.toString());
      }
    });
    this.send({
      type: 'link.hello',
      hostname: services.hostname,
      version: services.version,
      protocol: PROTOCOL_VERSION,
      time: Date.now(),
      domainId: services.serverDomainId,
      role: identity.user.role,
      plugins: services.plugins,
    });
    this.send({
      type: 'link.runs',
      runs: services.processes
        .snapshot((key) => key.startsWith(this.prefix))
        .map(({ key, state }) => ({ key: key.slice(this.prefix.length), state })),
    });
  }

  private send(message: LinkMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private onMessage(text: string): void {
    let request: LinkRequest;
    try {
      request = JSON.parse(text) as LinkRequest;
    } catch {
      return;
    }
    const key = typeof request.key === 'string' && KEY_PATTERN.test(request.key) ? request.key : null;
    if (!key) {
      return;
    }
    try {
      if (request.type === 'link.exec') {
        this.exec(key, request);
      } else if (request.type === 'link.kill') {
        this.services.processes.stop(this.prefix + key);
      }
    } catch (e) {
      this.send({ type: 'link.error', key, error: errorMessage(e) });
    }
  }

  private exec(key: string, request: Extract<LinkRequest, { type: 'link.exec' }>): void {
    if (this.identity.user.role !== 'admin') {
      throw new Error(`The hub’s access token (${this.identity.user.username}) is not an administrator’s: it runs no commands here`);
    }
    const command = typeof request.command === 'string' ? request.command.trim() : '';
    if (!command || command.length > MAX_COMMAND) {
      throw new Error('No command to run');
    }
    const domainId = request.domainId;
    if (domainId !== null && !isDomainId(domainId)) {
      throw new Error('Invalid ROS domain');
    }
    const user = String(request.user ?? '').slice(0, 100);
    const label = String(request.label ?? key).slice(0, 200);
    this.services.processes.start(
      this.prefix + key,
      command,
      domainId === null ? {} : { ROS_DOMAIN_ID: String(domainId) },
      `${label}, for ${user || 'a user'} of the hub (${this.identity.user.username})`,
    );
  }

  end(code: number, reason: string): void {
    this.ws.close(code, reason);
  }

  close(): void {
    this.services.processes.off('state', this.onState);
  }
}
