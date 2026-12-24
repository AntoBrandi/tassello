// The status widgets but for their drawing: their properties, and the CPU's
// samples

import { useEffect, useState } from 'react';

import type { SystemUpdate } from '../../../shared/protocol.ts';
import type { SystemSample } from '../../../shared/system.ts';
import { ChipIcon, HardDriveIcon, NodesIcon, WifiIcon } from '../../icons.tsx';
import { useConnection, useNetwork } from '../../target.tsx';
import { useDisks } from '../disks.ts';
import type { StatusWidgetBase } from '../types.ts';
import { cpuShare } from './model.ts';

// ── Wi-Fi ──

export interface WifiStatusConfig {
  device: string;
  warnBelow: number;
  criticalBelow: number;
}

// The robot's Wi-Fi interfaces, for the property
function useWifiDevices(): { value: string; label: string }[] {
  const state = useNetwork();
  return (state?.devices ?? [])
    .filter((device) => device.type === 'wifi')
    .map((device) => ({ value: device.name, label: device.name }));
}

export const wifiStatus: StatusWidgetBase<WifiStatusConfig> = {
  type: 'wifi-status',
  name: 'Wi-Fi',
  description: 'The Wi-Fi network the robot is on, and its signal, as NetworkManager has them.',
  icon: WifiIcon,
  defaultWidth: 3,
  minWidth: 1,
  properties: [
    {
      key: 'device',
      label: 'Interface',
      kind: 'select',
      default: '',
      options: [{ value: '', label: 'The one connected' }],
      useOptions: useWifiDevices,
      help: 'With several Wi-Fi interfaces: the one with the default route if none is chosen',
    },
    { key: 'warnBelow', label: 'Weak below (%)', kind: 'number', default: 50, min: 0, max: 100, help: 'In yellow below this signal' },
    { key: 'criticalBelow', label: 'Too weak below (%)', kind: 'number', default: 25, min: 0, max: 100, help: 'In red below this one' },
  ],
};

// ── CPU ──

export interface CpuStatusConfig {
  of: 'all' | 'busiest';
  warnAbove: number;
  criticalAbove: number;
  chart: boolean;
}

export interface CpuState {
  sample: SystemSample | null;
  cpu: string | null;
  // Of all the cores, and of the busiest
  points: { at: number; all: number; busiest: number }[];
  error: string | null;
}

export const CPU_CHART_MS = 60_000;

function update(state: CpuState, message: SystemUpdate): CpuState {
  let { points } = state;
  if (message.history) {
    // The history has the total only
    points = message.history.map((point) => ({ at: point.at, all: point.cpu, busiest: point.cpu }));
  }
  if (message.sample) {
    const { sample } = message;
    points = [
      ...points.filter((point) => point.at >= sample.at - CPU_CHART_MS && point.at < sample.at),
      { at: sample.at, all: sample.cpu, busiest: cpuShare(sample, 'busiest') },
    ];
  }
  return {
    sample: message.sample ?? state.sample,
    cpu: message.info?.cpu ?? state.cpu,
    points,
    error: message.error ?? state.error,
  };
}

export function useCpu(): CpuState {
  const connection = useConnection();
  const [state, setState] = useState<CpuState>({ sample: null, cpu: null, points: [], error: null });
  useEffect(
    () => connection.subscribeSystem((message) => setState((current) => update(current, message))),
    [connection],
  );
  return state;
}

export const cpuStatus: StatusWidgetBase<CpuStatusConfig> = {
  type: 'cpu-status',
  name: 'CPU',
  description: 'The load of the robot’s processor, of all its cores or the busiest, with its last minute.',
  icon: ChipIcon,
  defaultWidth: 3,
  minWidth: 1,
  properties: [
    {
      key: 'of',
      label: 'Load of',
      kind: 'select',
      default: 'all',
      options: [
        { value: 'all', label: 'All the cores' },
        { value: 'busiest', label: 'The busiest core' },
      ],
      help: 'The busiest shows a node that keeps one core busy, which the total of many hides',
    },
    { key: 'warnAbove', label: 'Busy above (%)', kind: 'number', default: 75, min: 0, max: 100, help: 'In yellow above this load' },
    { key: 'criticalAbove', label: 'Too busy above (%)', kind: 'number', default: 90, min: 0, max: 100, help: 'In red above this one' },
    { key: 'chart', label: 'Chart', kind: 'boolean', default: true, help: 'The last minute, when the widget is wide enough' },
  ],
};

// ── Disk ──

export interface DiskStatusConfig {
  mount: string;
  show: 'used' | 'free';
  warnAbove: number;
  criticalAbove: number;
  bar: boolean;
}

// The robot's disks, for the property
function useMounts(): { value: string; label: string }[] {
  const { disks } = useDisks();
  return (disks ?? []).map((disk) => ({ value: disk.mount, label: disk.mount }));
}

export const diskStatus: StatusWidgetBase<DiskStatusConfig> = {
  type: 'disk-status',
  name: 'Disk',
  description: 'How full a disk of the robot is, or the fullest of them, as the File Manager shows them.',
  icon: HardDriveIcon,
  defaultWidth: 3,
  minWidth: 1,
  properties: [
    {
      key: 'mount',
      label: 'Disk',
      kind: 'select',
      default: '',
      options: [
        { value: '', label: 'The fullest' },
        { value: '/', label: '/' },
      ],
      useOptions: useMounts,
      help: 'By where it is mounted. The fullest of those written to, if none is chosen: it changes as they fill',
    },
    {
      key: 'show',
      label: 'Show',
      kind: 'select',
      default: 'used',
      options: [
        { value: 'used', label: 'The share used' },
        { value: 'free', label: 'The space free' },
      ],
    },
    { key: 'warnAbove', label: 'Filling above (%)', kind: 'number', default: 85, min: 0, max: 100, help: 'In yellow above this use, of its space or of its inodes' },
    { key: 'criticalAbove', label: 'Full above (%)', kind: 'number', default: 95, min: 0, max: 100, help: 'In red above this one' },
    { key: 'bar', label: 'Bar', kind: 'boolean', default: true, help: 'Its use, when the widget is wide enough' },
  ],
};

// ── ROS domain ──

export interface RosDomainStatusConfig {
  label: string;
  markOther: boolean;
}

export const rosDomainStatus: StatusWidgetBase<RosDomainStatusConfig> = {
  type: 'ros-domain-status',
  name: 'ROS domain',
  description: 'The ROS_DOMAIN_ID it reaches, its panel’s or its own: another than its robot’s, or its robot’s own.',
  icon: NodesIcon,
  defaultWidth: 2,
  minWidth: 1,
  properties: [
    { key: 'label', label: 'Label', kind: 'string', default: 'ROS domain', help: 'Next to the number, when the widget is wide enough' },
    {
      key: 'markOther',
      label: 'Mark another domain',
      kind: 'boolean',
      default: false,
      help: 'In yellow when the panel is not on the server’s domain',
    },
  ],
};
