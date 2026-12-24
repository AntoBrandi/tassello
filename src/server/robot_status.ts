// What a phone's list of robots shows of this one (GET /api/status,
// src/shared/mobile.ts): its battery, whether it charges, its emergency stop,
// the worst of its diagnostics. Phones ask every few seconds while they show
// the list: what it takes is followed from the first request until LINGER_MS
// after the last, on the server's own ROS domain.
//
// By default: the battery of the sensor_msgs/msg/BatteryState topic, and
// /diagnostics. What a robot publishes its own way, its plugins say
// (ctx.provideStatus, api.ts).

import type { DiagnosticEntry } from '../shared/protocol.ts';
import type { DiagnosticsSummary, RobotSummary } from '../shared/mobile.ts';
import type { RobotStatusFields } from './api.ts';
import type { Diagnostics } from './diagnostics.ts';
import { levelOf } from './diagnostics_state.ts';
import type { Topics } from './topics.ts';
import { errorMessage, type Logger } from './util.ts';

const BATTERY_TYPE = 'sensor_msgs/msg/BatteryState';
// The conventional name, before the others
const BATTERY_TOPIC = '/battery_state';
const DIAGNOSTICS_TOPIC = '/diagnostics';
const LINGER_MS = 10 * 60_000;
// The topic is looked for this often, until there is one
const LOOK_MS = 3000;
// A battery not heard of for this long is not known: some say it every minute
const BATTERY_STALE_MS = 5 * 60_000;
// An answer serves the requests of this long: several phones ask as one
const FRESH_MS = 1000;
// A plugin that takes longer is left out of the answer
const PROVIDER_MS = 1000;

// ── What is told, from what is received ──

export function chooseBatteryTopic(topics: { name: string; types: string[] }[]): string | null {
  const names = topics.filter(({ types }) => types.includes(BATTERY_TYPE)).map(({ name }) => name);
  return names.includes(BATTERY_TOPIC) ? BATTERY_TOPIC : (names.sort()[0] ?? null);
}

// <sensor_msgs/msg/BatteryState> power_supply_status
const CHARGING = 1;
const FULL = 4;
const UNKNOWN = 0;

export function batteryOf(message: unknown): { battery: number | null; charging: boolean | null } {
  const { percentage, power_supply_status: status } = (message ?? {}) as Record<string, unknown>;
  // 0 to 1, NaN when not measured; some drivers say it up to 100
  const measured = typeof percentage === 'number' && percentage >= 0 && percentage <= 100;
  return {
    battery: measured ? Math.round(percentage <= 1 ? percentage * 100 : percentage) : null,
    charging: typeof status !== 'number' || status === UNKNOWN ? null : status === CHARGING || status === FULL,
  };
}

// By level: OK 0, WARN 1, ERROR 2, STALE 3
const LEVELS = ['ok', 'warning', 'error', 'stale'] as const;
// From the least to the worst: something that stopped answering matters more
// than what warns
const SEVERITY = [0, 1, 3, 2];

export function summarizeDiagnostics(entries: Iterable<DiagnosticEntry>): DiagnosticsSummary | null {
  let worst: { entry: DiagnosticEntry; level: number } | null = null;
  const counts = [0, 0, 0, 0];
  for (const entry of entries) {
    // Of no known level: an error
    const level = LEVELS[levelOf(entry)] ? levelOf(entry) : 2;
    counts[level]++;
    if (!worst || SEVERITY.indexOf(level) > SEVERITY.indexOf(worst.level)) {
      worst = { entry, level };
    }
  }
  return (
    worst && {
      level: LEVELS[worst.level],
      errors: counts[2],
      warnings: counts[1],
      stale: counts[3],
      worst:
        worst.level === 0
          ? null
          : { name: worst.entry.name, message: worst.entry.stale ? 'No longer received' : worst.entry.message },
    }
  );
}

// What a plugin says, checked: null for what the robot does not know,
// undefined for what it leaves to the others
export function checkFields(value: unknown): RobotStatusFields {
  const { battery, charging, emergencyStop } = (value ?? {}) as Record<string, unknown>;
  const flag = (field: unknown) => (typeof field === 'boolean' || field === null ? field : undefined);
  return {
    battery:
      battery === null ? null : typeof battery === 'number' && Number.isFinite(battery) ? Math.round(Math.min(100, Math.max(0, battery))) : undefined,
    charging: flag(charging),
    emergencyStop: flag(emergencyStop),
  };
}

// ── Following it ──

export interface RobotStatusSources {
  topics: Pick<Topics, 'watch'>;
  diagnostics: Pick<Diagnostics, 'watch'>;
  // Of the ROS graph
  listTopics: () => { name: string; types: string[] }[];
  // The plugins', the first to say something having the last word
  providers: () => { name: string; read: () => unknown }[];
  logger: Logger;
}

export class RobotStatusMonitor {
  private readonly sources: RobotStatusSources;
  private battery: { battery: number | null; charging: boolean | null; at: number } | null = null;
  private readonly statuses = new Map<number, DiagnosticEntry>();
  private stopDiagnostics: (() => void) | null = null;
  private stopBattery: (() => void) | null = null;
  private lookTimer: NodeJS.Timeout | null = null;
  private lingerTimer: NodeJS.Timeout | null = null;
  private latest: { at: number; answer: Promise<RobotSummary> } | null = null;
  // By plugin: said once, until it says something else
  private readonly complaints = new Map<string, string>();

  constructor(sources: RobotStatusSources) {
    this.sources = sources;
  }

  read(): Promise<RobotSummary> {
    this.follow();
    const now = Date.now();
    if (!this.latest || now - this.latest.at >= FRESH_MS) {
      this.latest = { at: now, answer: this.summary(now) };
    }
    return this.latest.answer;
  }

  stop(): void {
    for (const timer of [this.lookTimer, this.lingerTimer]) {
      if (timer) {
        clearTimeout(timer);
      }
    }
    this.lookTimer = this.lingerTimer = null;
    this.stopBattery?.();
    this.stopDiagnostics?.();
    this.stopBattery = this.stopDiagnostics = null;
    this.battery = null;
    this.statuses.clear();
  }

  private follow(): void {
    if (this.lingerTimer) {
      clearTimeout(this.lingerTimer);
    }
    this.lingerTimer = setTimeout(() => this.stop(), LINGER_MS);
    this.lingerTimer.unref();
    this.stopDiagnostics ??= this.sources.diagnostics.watch(DIAGNOSTICS_TOPIC, {
      onStatus: () => {},
      onUpdate: ({ reset, statuses }) => {
        if (reset) {
          this.statuses.clear();
        }
        for (const status of statuses) {
          this.statuses.set(status.id, status);
        }
      },
    });
    if (!this.stopBattery && !this.lookTimer) {
      this.look();
    }
  }

  private look(): void {
    this.lookTimer = null;
    const topic = chooseBatteryTopic(this.sources.listTopics());
    if (topic === null) {
      this.lookTimer = setTimeout(() => this.look(), LOOK_MS);
      this.lookTimer.unref();
      return;
    }
    this.stopBattery = this.sources.topics.watch(topic, {
      minIntervalMs: FRESH_MS,
      onStatus: () => {},
      onMessage: (_type, message) => {
        this.battery = { ...batteryOf(message), at: Date.now() };
      },
    });
  }

  private async summary(now: number): Promise<RobotSummary> {
    const provided = await Promise.all(this.sources.providers().map((provider) => this.ask(provider)));
    const said = <K extends keyof RobotStatusFields>(field: K) => provided.find((fields) => fields[field] !== undefined)?.[field];
    const battery = this.battery && now - this.battery.at < BATTERY_STALE_MS ? this.battery : null;
    const pick = <T>(first: T | undefined, fallback: T): T => (first === undefined ? fallback : first);
    return {
      battery: pick(said('battery'), battery?.battery ?? null),
      charging: pick(said('charging'), battery?.charging ?? null),
      emergencyStop: pick(said('emergencyStop'), null),
      diagnostics: summarizeDiagnostics(this.statuses.values()),
    };
  }

  private async ask({ name, read }: { name: string; read: () => unknown }): Promise<RobotStatusFields> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer in ${PROVIDER_MS / 1000} s`)), PROVIDER_MS);
      });
      const fields = checkFields(await Promise.race([Promise.resolve().then(read), late]));
      this.complaints.delete(name);
      return fields;
    } catch (e) {
      const complaint = errorMessage(e);
      if (this.complaints.get(name) !== complaint) {
        this.complaints.set(name, complaint);
        this.sources.logger.warn(`Plugin ${name} did not say the robot's status: ${complaint}`);
      }
      return {};
    } finally {
      clearTimeout(timer);
    }
  }
}
