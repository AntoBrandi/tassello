// The system monitor but for its drawing: its properties, what the server reads
// of the robot's computer, and how each card puts it

import { useEffect, useMemo, useState } from 'react';

import type { FsDisk } from '../../../shared/file_manager.ts';
import type { SystemUpdate } from '../../../shared/protocol.ts';
import {
  hottest,
  mainRail,
  throttlingFlags,
  trendPoint,
  type Gpu,
  type SystemInfo,
  type SystemSample,
  type TrendPoint,
} from '../../../shared/system.ts';
import { ChipIcon } from '../../icons.tsx';
import { useConnection } from '../../target.tsx';
import { formatSize } from '../file_manager/model.ts';
import { interfaceFilter } from '../networking/model.ts';
import type { WidgetBase } from '../types.ts';
import type { ChartPoint } from './chart.ts';
import {
  chipName,
  formatCelsius,
  formatMhz,
  formatUptime,
  formatWatts,
  HISTORY_MS,
  niceMax,
  percent,
  shownNetworks,
  sumSeries,
  temperatureGroups,
} from './model.ts';

type Temperature = SystemSample['temperatures'][number];
type Tone = 'ok' | 'warn' | 'hot';

export interface SystemConfig {
  cpu: boolean;
  memory: boolean;
  temperatures: boolean;
  gpu: boolean;
  power: boolean;
  disks: boolean;
  network: boolean;
  interfaces: string;
}

interface State {
  info: SystemInfo | null;
  space: FsDisk[] | null;
  history: TrendPoint[];
  sample: SystemSample | null;
  error: string | null;
}

const EMPTY: State = { info: null, space: null, history: [], sample: null, error: null };

// The rate charts' least top: idle traffic stays at the bottom
const RATE_FLOOR = 10_000;

function update(state: State, message: SystemUpdate): State {
  let { history } = state;
  if (message.history) {
    history = message.history;
  }
  if (message.sample) {
    const since = message.sample.at - HISTORY_MS;
    history = [...history.filter((point) => point.at >= since && point.at < message.sample!.at), trendPoint(message.sample)];
  }
  return {
    info: message.info ?? state.info,
    space: message.space ?? state.space,
    history,
    sample: message.sample ?? state.sample,
    error: message.error ?? state.error,
  };
}

export function useSystem(config: SystemConfig) {
  const connection = useConnection();
  const [state, setState] = useState<State>(EMPTY);
  useEffect(() => {
    setState(EMPTY);
    return connection.subscribeSystem((message) => setState((current) => update(current, message)));
  }, [connection]);
  const filter = useMemo(() => (config.interfaces.trim() ? interfaceFilter(config.interfaces) : null), [config.interfaces]);
  return {
    ...state,
    networks: state.sample ? shownNetworks(state.sample.networks, filter) : [],
    noNetwork: `No interface${filter ? ' matches' : ''}`,
  };
}

export function chartPoints(history: TrendPoint[], value: (point: TrendPoint) => number | null): ChartPoint[] {
  return history.map((point) => ({ at: point.at, values: [value(point)] }));
}

// Its model, then what is worth a word
export function aboutComputer(info: SystemInfo, sample: SystemSample): { model: string; parts: string[] } {
  return {
    model: info.model ?? info.hostname,
    parts: [info.jetson?.powerMode && `${info.jetson.powerMode} mode`, info.os, `up ${formatUptime(sample.at - info.boot)}`].filter(
      (part): part is string => !!part,
    ),
  };
}

export function cpuDetail(info: SystemInfo, sample: SystemSample): string {
  const online = sample.cores.filter((share) => share !== null).length;
  const known = sample.mhz.filter((mhz): mhz is number => mhz !== null);
  return [
    online < info.cores ? `${online} of ${info.cores} cores online` : `${info.cores} ${info.cores === 1 ? 'core' : 'cores'}`,
    known.length > 0 ? `${formatMhz(known.reduce((sum, mhz) => sum + mhz, 0) / known.length)} on average` : null,
    `load ${sample.load.map((load) => load.toFixed(2)).join(' ')}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export function coreText({ cores, mhz }: SystemSample, core: number): string {
  const share = cores[core];
  return share === null ? `Core ${core}: offline` : `Core ${core}: ${percent(share)}${mhz[core] ? ` at ${formatMhz(mhz[core])}` : ''}`;
}

// A Raspberry Pi's
export function throttling(bits: number): {
  tone: Tone;
  figure: string;
  detail: string;
  flags: { label: string; help: string; tone: Tone; when: string }[];
} {
  const flags = throttlingFlags(bits);
  const now = flags.filter((flag) => flag.now);
  const occurred = flags.some((flag) => flag.occurred);
  return {
    tone: now.length > 0 ? 'hot' : occurred ? 'warn' : 'ok',
    figure: now.length > 0 ? now[0].label : occurred ? 'Since boot' : 'None',
    detail: `The Raspberry Pi’s firmware: 0x${bits.toString(16)}`,
    flags: flags.map((flag) => ({
      label: flag.label,
      help: flag.help,
      tone: flag.now ? 'hot' : flag.occurred ? 'warn' : 'ok',
      when: flag.now ? 'Now' : flag.occurred ? 'Since boot' : 'Never',
    })),
  };
}

export function memoryDetail({ memory: { total, used, cached } }: SystemSample): string {
  return `${formatSize(used)} used of ${formatSize(total)} · ${formatSize(cached)} of cache`;
}

export function temperatureHead(sample: SystemSample, history: TrendPoint[]): { figure: string; detail: string; max: number | null } {
  const top = hottest(sample.temperatures);
  const highest = Math.max(0, ...history.map((point) => point.temperature ?? 0));
  return {
    figure: top ? formatCelsius(top.celsius) : '–',
    detail: top ? `Hottest: ${top.label ?? chipName(top.sensor)}${top.label ? ` (${chipName(top.sensor)})` : ''}` : 'No sensor',
    max: top ? Math.max(100, Math.ceil(highest / 20) * 20) : null,
  };
}

// A sensor, or a chip's hottest with its others to unfold
export interface TemperatureRow {
  key: string;
  name: string;
  source: string | null;
  temperature: Temperature;
  group: { sensor: string; count: number } | null;
  nested: boolean;
}

// open: the chips unfolded
export function temperatureRows(temperatures: Temperature[], open: ReadonlySet<string>): TemperatureRow[] {
  return temperatureGroups(temperatures).flatMap((group): TemperatureRow[] => {
    if (group.temperatures.length === 1) {
      const [temperature] = group.temperatures;
      // Its label first (edge, Composite), else the chip's name, then the
      // chip's own if it says more
      const labelled = temperature.label !== null && group.sensor !== 'GPU';
      const name = labelled ? temperature.label! : group.name;
      const source = labelled ? group.name : group.name !== group.sensor && group.sensor !== 'GPU' ? group.sensor : null;
      return [{ key: group.sensor, name, source, temperature, group: null, nested: false }];
    }
    return [
      {
        key: group.sensor,
        name: group.name,
        source: null,
        temperature: group.hottest,
        group: { sensor: group.sensor, count: group.temperatures.length },
        nested: false,
      },
      ...(open.has(group.sensor)
        ? group.temperatures.map((temperature, index) => ({
            key: `${group.sensor}-${index}`,
            name: temperature.label ?? `${group.name} ${index + 1}`,
            source: null,
            temperature,
            group: null,
            nested: true,
          }))
        : []),
    ];
  });
}

export function gpuFacts(gpu: Gpu): [name: string, value: string][] {
  return [
    gpu.mhz !== null && ['Clock', formatMhz(gpu.mhz)],
    gpu.celsius !== null && ['Temperature', formatCelsius(gpu.celsius)],
    gpu.watts !== null && ['Power', formatWatts(gpu.watts)],
  ].filter((fact): fact is [string, string] => !!fact);
}

export function powerHead(sample: SystemSample, history: TrendPoint[]): { rail: string | null; figure?: string; detail: string; max: number } {
  const main = mainRail(sample.power);
  return {
    rail: main?.name ?? null,
    figure: main ? formatWatts(main.watts) : undefined,
    detail: main ? `Through ${main.name}` : 'By rail',
    max: niceMax(Math.max(0, ...history.map((point) => point.watts ?? 0)), 1),
  };
}

export function railDetail(rail: SystemSample['power'][number]): string {
  return [rail.volts !== null && `${rail.volts.toFixed(2)} V`, rail.amps !== null && `${rail.amps.toFixed(2)} A`].filter(Boolean).join(' · ');
}

// Of the disks, read and written, or the networks, received and sent: summed
export function rates(history: TrendPoint[], kind: 'disks' | 'networks', names: string[]): { points: ChartPoint[]; latest: number[]; max: number } {
  const points = sumSeries(history, kind, names);
  return {
    points,
    latest: points[points.length - 1]?.values ?? [0, 0],
    max: niceMax(Math.max(0, ...points.flatMap((point) => point.values)), RATE_FLOOR),
  };
}

export const systemMonitor: WidgetBase<SystemConfig> = {
  type: 'system-monitor',
  name: 'System Monitor',
  description: 'The robot’s computer: CPU per core, memory, temperatures, a Raspberry Pi’s throttling, GPUs, power, disks and networks.',
  icon: ChipIcon,
  defaultSize: { w: 8, h: 8 },
  minSize: { w: 3, h: 3 },
  roomy: true,
  properties: [
    { key: 'cpu', label: 'CPU', kind: 'boolean', default: true, help: 'Its load, of each core, and their frequencies' },
    { key: 'memory', label: 'Memory', kind: 'boolean', default: true },
    { key: 'temperatures', label: 'Temperatures and fans', kind: 'boolean', default: true },
    { key: 'gpu', label: 'GPUs', kind: 'boolean', default: true, help: 'A Jetson’s, NVIDIA’s (nvidia-smi), AMD’s' },
    {
      key: 'power',
      label: 'Power and throttling',
      kind: 'boolean',
      default: true,
      help: 'Power rails (a Jetson’s), a CPU package’s when readable, a Raspberry Pi’s throttling',
    },
    { key: 'disks', label: 'Disks', kind: 'boolean', default: true, help: 'Their traffic and the file systems’ space' },
    { key: 'network', label: 'Networks', kind: 'boolean', default: true },
    {
      key: 'interfaces',
      label: 'Interfaces',
      kind: 'string',
      default: '',
      placeholder: 'wlan0, eth*',
      help: 'Names or globs, separated by commas or spaces: the device’s own (not docker’s, VPNs’) if none',
    },
  ],
};
