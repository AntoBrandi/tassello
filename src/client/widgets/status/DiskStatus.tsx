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
import { diskStatus, type DiskStatusConfig } from './status_widgets.ts';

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

export const diskStatusWidget = defineStatusWidget<DiskStatusConfig>({ ...diskStatus, component: DiskStatus });
