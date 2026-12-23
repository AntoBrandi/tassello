// The page's status widgets (src/client/widgets/status), drawn natively

import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';

import { ChipIcon, HardDriveIcon, NodesIcon, WifiIcon, WifiOffIcon } from '../../../src/client/icons.tsx';
import { useConnection, useConnectionStatus, useNetwork } from '../../../src/client/target.tsx';
import { useDisks } from '../../../src/client/widgets/disks.ts';
import { SignalIcon } from '../../../src/client/widgets/networking/parts.tsx';
import {
  cpuShare,
  cpuTitle,
  diskReading,
  domainReading,
  loadTone,
  sparkline,
  wifiReading,
} from '../../../src/client/widgets/status/model.ts';
import {
  CPU_CHART_MS,
  cpuStatus,
  diskStatus,
  rosDomainStatus,
  useCpu,
  wifiStatus,
  type CpuStatusConfig,
  type DiskStatusConfig,
  type RosDomainStatusConfig,
  type WifiStatusConfig,
} from '../../../src/client/widgets/status/status_widgets.ts';
import { defineStatusWidget, type StatusWidgetProps } from '../../../src/client/widgets/types.ts';
import { StatusReadout } from '../panels/StatusReadout.tsx';
import { drawn } from '../svg.tsx';
import { useTheme } from '../theme.ts';

const SIZE = { width: 16, height: 16 };

function WifiStatus({ config }: StatusWidgetProps<WifiStatusConfig>) {
  const state = useNetwork();
  const reading = useMemo(
    () => wifiReading(state, config.device, config.warnBelow, config.criticalBelow),
    [state, config.device, config.warnBelow, config.criticalBelow],
  );
  // Called, not an element: what draws it looks at what it returns
  const icon =
    reading.signal !== null ? SignalIcon({ signal: reading.signal, size: 16 }) : (reading.tone === 'ok' ? WifiIcon : WifiOffIcon)(SIZE);
  return <StatusReadout icon={icon} value={reading.value} label={reading.label} tone={reading.tone} title={reading.title} />;
}

const CHART_WIDTH = 100;
const CHART_HEIGHT = 20;

function CpuStatus({ config }: StatusWidgetProps<CpuStatusConfig>) {
  const state = useCpu();
  const { sample, error } = state;
  if (!sample) {
    return (
      <StatusReadout
        icon={ChipIcon(SIZE)}
        value={error ? '—' : '…'}
        tone="off"
        title={error ?? 'Reading the robot’s computer…'}
        narrow="value"
      />
    );
  }
  const share = cpuShare(sample, config.of);
  const points = state.points.map((point) => ({ at: point.at, value: point[config.of] }));
  return (
    <StatusReadout
      icon={ChipIcon(SIZE)}
      value={`${Math.round(share * 100)}%`}
      tone={loadTone(share, config.warnAbove, config.criticalAbove)}
      title={cpuTitle(sample, state.cpu)}
      narrow="value"
    >
      {config.chart
        ? (color) => (
            <Svg width="100%" height="100%" viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none">
              <Path
                d={sparkline(points, sample.at, CPU_CHART_MS, CHART_WIDTH, CHART_HEIGHT)}
                fill="none"
                stroke={color}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            </Svg>
          )
        : undefined}
    </StatusReadout>
  );
}

function DiskStatus({ config }: StatusWidgetProps<DiskStatusConfig>) {
  const theme = useTheme();
  const { disks, error } = useDisks();
  const reading = useMemo(
    () => diskReading(disks, error, config.mount, config.show, config.warnAbove, config.criticalAbove),
    [disks, error, config.mount, config.show, config.warnAbove, config.criticalAbove],
  );
  const { share } = reading;
  return (
    <StatusReadout
      icon={HardDriveIcon(SIZE)}
      value={reading.value}
      label={reading.label}
      tone={reading.tone}
      title={reading.title}
      narrow="value"
    >
      {config.bar && share !== null
        ? (color) => (
            <View style={[styles.meter, { backgroundColor: theme.surface3 }]}>
              <View style={[styles.meter, { width: `${Math.min(1, share) * 100}%`, backgroundColor: color }]} />
            </View>
          )
        : undefined}
    </StatusReadout>
  );
}

function RosDomainStatus({ config }: StatusWidgetProps<RosDomainStatusConfig>) {
  const connection = useConnection();
  const status = useConnectionStatus();
  const reading = domainReading(status === 'open', connection.domainId, connection.serverDomainId, config.markOther);
  return (
    <StatusReadout
      icon={NodesIcon(SIZE)}
      value={reading.value}
      label={config.label.trim() || undefined}
      tone={reading.tone}
      title={reading.title}
      narrow="value"
    />
  );
}

const styles = StyleSheet.create({
  meter: { height: 6, borderRadius: 3 },
});

export const wifiStatusWidget = defineStatusWidget<WifiStatusConfig>({ ...wifiStatus, component: WifiStatus });
export const cpuStatusWidget = defineStatusWidget<CpuStatusConfig>({ ...cpuStatus, component: CpuStatus });
export const diskStatusWidget = defineStatusWidget<DiskStatusConfig>({ ...diskStatus, component: DiskStatus });
export const rosDomainStatusWidget = defineStatusWidget<RosDomainStatusConfig>({ ...rosDomainStatus, component: RosDomainStatus });
