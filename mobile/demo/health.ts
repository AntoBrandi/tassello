// How the demo robot is: its diagnostics, its log and its computer, made up,
// but for what follows from what it does

import type { FsDisk } from '../../src/shared/file_manager.ts';
import type { DiagnosticChange, DiagnosticEntry, LogEntry } from '../../src/shared/protocol.ts';
import type { SystemInfo, SystemSample, TrendPoint } from '../../src/shared/system.ts';
import type { Robot } from './robot.ts';

const GB = 1e9;
const HISTORY_S = 300;
const OK = 0;
const WARN = 1;
const INFO_LOG = 20;
const WARN_LOG = 30;

// Goes up and down between two values, in its own time
const swing = (at: number, low: number, high: number, period: number, phase = 0) =>
  low + ((high - low) * (1 + Math.sin(((at / 1000 + phase) / period) * 2 * Math.PI) * 0.7 + Math.sin(((at / 1000 + phase) / period) * 9) * 0.3)) / 2;

export const batteryVolts = (robot: Robot): number => 22 + robot.battery * 3.2;
const motorCelsius = (robot: Robot, at: number, side: 0 | 1) => swing(at, 41, side ? 47 : 49, 95, side * 7) + Math.abs(robot.linear) * 6;

export class Diagnostics {
  readonly started = Date.now();
  readonly entries: DiagnosticEntry[] = [];
  readonly changes: DiagnosticChange[] = [];

  // Returns those that changed
  update(robot: Robot, at: number): { statuses: DiagnosticEntry[]; changes: DiagnosticChange[] } {
    const changed: DiagnosticEntry[] = [];
    const changes: DiagnosticChange[] = [];
    this.states(robot, at).forEach(([name, hardwareId, level, message, values], i) => {
      const before = this.entries[i];
      const entry: DiagnosticEntry = {
        id: i + 1,
        name,
        hardwareId,
        level,
        message,
        values: Object.entries(values).map(([key, value]) => ({ key, value })),
        stale: false,
        updated: at,
        since: before?.level === level ? before.since : at,
      };
      this.entries[i] = entry;
      changed.push(entry);
      if (before?.level !== level) {
        changes.push({ seq: this.changes.length + changes.length + 1, time: at, status: i + 1, level, message });
      }
    });
    this.changes.push(...changes);
    return { statuses: changed, changes };
  }

  private states(robot: Robot, at: number): [string, string, number, string, Record<string, string>][] {
    const percent = Math.round(robot.battery * 100);
    const motor = (side: 0 | 1): [string, string, number, string, Record<string, string>] => {
      const celsius = motorCelsius(robot, at, side);
      return [
        `base: ${side ? 'Right' : 'Left'} motor`,
        'base',
        OK,
        'OK',
        { Temperature: `${celsius.toFixed(1)} °C`, Current: `${(0.2 + Math.abs(robot.linear) * 2.4).toFixed(2)} A` },
      ];
    };
    return [
      [
        'base: Battery',
        'base',
        percent < 25 ? WARN : OK,
        robot.docked ? `Charging, ${percent}%` : `${percent}%`,
        { Voltage: `${batteryVolts(robot).toFixed(2)} V`, Charge: `${percent}%`, Charging: robot.docked ? 'yes' : 'no' },
      ],
      motor(0),
      motor(1),
      ['base: Bumper', 'base', robot.blocked ? WARN : OK, robot.blocked ? 'Against something' : 'Clear', { Pressed: robot.blocked ? 'yes' : 'no' }],
      ['camera: Images', 'camera', OK, '10 images a second', { Rate: `${swing(at, 9.8, 10.1, 11).toFixed(1)} Hz`, Dropped: '0' }],
      ['lidar: Scan rate', 'lidar', OK, '10 scans a second', { Rate: `${swing(at, 9.9, 10.1, 7).toFixed(2)} Hz`, Temperature: `${swing(at, 37, 39, 60).toFixed(1)} °C` }],
      ['navigation: Localization', 'navigation', OK, 'On the map', { 'Standard deviation': `${swing(at, 0.02, 0.05, 23).toFixed(3)} m` }],
      ['network: Wi-Fi', 'computer', WARN, 'Weak signal', { Signal: `${Math.round(swing(at, 34, 41, 31))}%`, Network: 'Demo' }],
    ];
  }
}

export class Log {
  readonly started = Date.now();
  readonly entries: LogEntry[] = [];
  static readonly NODES = ['/base_driver', '/camera', '/lidar', '/localization', '/navigator'];

  constructor() {
    this.add('base_driver', 'Motors on, brakes released');
    this.add('camera', 'Streaming 288x176 at 10 Hz');
    this.add('lidar', 'Spinning at 10 Hz, 360 points a scan');
    this.add('localization', 'Found on the map, at the dock');
    this.add('navigator', 'Ready for goals');
  }

  add(name: string, msg: string, level = INFO_LOG): void {
    this.entries.push({ seq: this.entries.length + 1, stamp: Date.now(), level, name, msg, file: '', function: '', line: 0 });
  }

  warn(name: string, msg: string): void {
    this.add(name, msg, WARN_LOG);
  }
}

export const DISKS: FsDisk[] = [
  {
    mount: '/',
    device: '/dev/nvme0n1p2',
    type: 'ext4',
    readOnly: false,
    total: 250 * GB,
    free: 161 * GB,
    used: 89 * GB,
    inodes: null,
  },
];

export const SYSTEM: SystemInfo = {
  hostname: 'demo',
  model: 'Simulated robot',
  cpu: null,
  cores: 4,
  memory: 8 * GB,
  os: null,
  kernel: 'none',
  boot: Date.now() - 5 * 3600_000,
  jetson: null,
};

export function sampleAt(at: number): SystemSample {
  const cores = [0, 1, 2, 3].map((core) => Math.min(1, swing(at, 0.12, 0.62, 17 + core * 5, core * 9)));
  const used = swing(at, 2.9, 3.4, 140) * GB;
  const network = { received: swing(at, 40e3, 160e3, 13), sent: swing(at, 0.6e6, 1.9e6, 19) };
  const seconds = (at - SYSTEM.boot) / 1000;
  return {
    at,
    cpu: cores.reduce((sum, core) => sum + core, 0) / cores.length,
    cores,
    mhz: cores.map((core) => Math.round(1200 + core * 1800)),
    load: [1.4, 1.2, 1.1],
    memory: { total: 8 * GB, used, cached: 2.1 * GB, swapTotal: 0, swapUsed: 0 },
    temperatures: [{ sensor: 'cpu', label: null, celsius: swing(at, 48, 61, 80), high: 80, critical: 95 }],
    fans: [{ sensor: 'cpu', label: null, rpm: Math.round(swing(at, 1900, 2600, 80)) }],
    throttled: null,
    gpus: [],
    power: [],
    disks: [{ name: 'nvme0n1', read: swing(at, 0, 80e3, 29), written: swing(at, 100e3, 900e3, 21), busy: 0.03 }],
    networks: [{ name: 'wlan0', ...network, totalReceived: seconds * 90e3, totalSent: seconds * 1.2e6, up: true, physical: true }],
  };
}

export function trendUntil(now: number): TrendPoint[] {
  return Array.from({ length: HISTORY_S }, (_, i) => {
    const { at, cpu, memory, temperatures, networks, disks } = sampleAt(now - (HISTORY_S - i) * 1000);
    return {
      at,
      cpu,
      memory: memory.used,
      temperature: temperatures[0].celsius,
      gpus: [],
      watts: null,
      networks: Object.fromEntries(networks.map(({ name, received, sent }) => [name, [received, sent]])),
      disks: Object.fromEntries(disks.map(({ name, read, written }) => [name, [read, written]])),
    };
  });
}
