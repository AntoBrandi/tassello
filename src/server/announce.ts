// The robot's announcement on its networks, for the phones to find it: the
// mDNS (Bonjour, zeroconf) service _tassello._tcp, of the robot's name, its TXT
// record in src/shared/mobile.ts. It says what anyone on the network could ask
// the server (GET /api/identity). Avahi may run besides: both hear port 5353.
//
// A robot's networks come and go (the Wi-Fi after the boot, another one, a
// hotspot): they are looked at every CHECK_MS, and the announcement made again
// on those there are.

import type { CiaoService, Responder } from '@homebridge/ciao';

import { ANNOUNCED_KEYS, MDNS_TYPE, type RobotIdentity } from '../shared/mobile.ts';
import { hasNeighbours, outwardInterfaces } from './network_interfaces.ts';
import { errorMessage, type Logger } from './util.ts';

const CHECK_MS = 10_000;
// Of saying goodbye when the server stops: it waits no longer
const GOODBYE_MS = 500;

export interface AnnouncementOptions {
  robot: RobotIdentity;
  port: number;
  // The address the server listens on, if not all of them
  host?: string;
  tls: boolean;
  logger: Logger;
}

export class Announcement {
  private readonly options: AnnouncementOptions;
  private responder: Responder | null = null;
  private service: CiaoService | null = null;
  // The interfaces announced on, with their addresses
  private networks = '';
  private timer: NodeJS.Timeout | null = null;
  // One change at a time
  private working: Promise<void> = Promise.resolve();
  private stopped = false;

  constructor(options: AnnouncementOptions) {
    this.options = options;
  }

  start(): void {
    this.check();
    this.timer = setInterval(() => this.check(), CHECK_MS);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
    }
    await Promise.race([
      this.working.then(() => this.withdraw()),
      new Promise<void>((resolve) => setTimeout(resolve, GOODBYE_MS).unref()),
    ]);
  }

  private check(): void {
    const interfaces = outwardInterfaces(this.options.host).filter(({ name }) => hasNeighbours(name));
    const networks = JSON.stringify(interfaces);
    if (networks === this.networks || this.stopped) {
      return;
    }
    this.networks = networks;
    const names = interfaces.map(({ name }) => name);
    this.working = this.working
      .then(() => this.withdraw())
      .then(() => (names.length > 0 && !this.stopped ? this.announce(names) : undefined))
      // The dashboard works without
      .catch((e: unknown) => {
        this.options.logger.warn(`Not announced on the network: ${errorMessage(e)}`);
        // Tried again at the next check
        this.networks = '';
      });
  }

  private async announce(interfaces: string[]): Promise<void> {
    const { robot, port, tls, logger } = this.options;
    // Loaded here: the dashboard starts without it too
    const { getResponder } = await import('@homebridge/ciao');
    this.responder = getResponder({ interface: interfaces });
    this.service = this.responder.createService({
      name: robot.name,
      type: MDNS_TYPE,
      port,
      // Its own: the computer's name is Avahi's to announce
      hostname: `tassello-${robot.id.slice(0, 10).toLowerCase().replace(/[^a-z0-9]/g, '0')}`,
      txt: {
        [ANNOUNCED_KEYS.id]: robot.id,
        [ANNOUNCED_KEYS.contract]: String(robot.contract),
        [ANNOUNCED_KEYS.tls]: tls ? '1' : '0',
      },
    });
    let { name } = robot;
    this.service.on('name-change', (other) => {
      logger.warn(`Another robot on the network is named ${name}: this one is announced as ${other}`);
      name = other;
    });
    await this.service.advertise();
    logger.info(`Announced to phones as ${name}, on ${interfaces.join(', ')} (--no-announce: not)`);
  }

  private async withdraw(): Promise<void> {
    const { service, responder } = this;
    this.service = null;
    this.responder = null;
    await service?.destroy();
    await responder?.shutdown();
  }
}
