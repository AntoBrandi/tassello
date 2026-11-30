// A disk's use, as the file manager's overview has it (see
// src/server/disks.ts): of the one mounted where chosen, else of the fullest,
// with a bar of it. The disks are read as the file manager reads them, once
// for all the page's widgets showing a server's (../disks.ts).

import { useMemo } from 'react';

import { HardDriveIcon } from '../../icons.tsx';
import { useDisks } from '../disks.ts';
import { defineStatusWidget, type StatusWidgetProps } from '../types.ts';
import { diskReading } from './model.ts';
import { StatusReadout } from './StatusReadout.tsx';

interface DiskStatusConfig {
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

function DiskStatus({ config }: StatusWidgetProps<DiskStatusConfig>) {
  const { disks, error } = useDisks();
  const reading = useMemo(
    () => diskReading(disks, error, config.mount, config.show, config.warnAbove, config.criticalAbove),
    [disks, error, config.mount, config.show, config.warnAbove, config.criticalAbove],
  );
  return (
    <StatusReadout
      icon={<HardDriveIcon width={16} height={16} />}
      value={reading.value}
      label={reading.label}
      tone={reading.tone}
      title={reading.title}
      narrow="value"
    >
      {config.bar && reading.share !== null && (
        <span className="status-meter" aria-hidden="true">
          <span style={{ width: `${Math.min(1, reading.share) * 100}%` }} />
        </span>
      )}
    </StatusReadout>
  );
}

export const diskStatusWidget = defineStatusWidget<DiskStatusConfig>({
  type: 'disk-status',
  name: 'Disk',
  description: 'How full a disk of the robot is, or the fullest of them, as the File Manager shows them.',
  icon: HardDriveIcon,
  defaultWidth: 3,
  minWidth: 1,
  component: DiskStatus,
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
});
