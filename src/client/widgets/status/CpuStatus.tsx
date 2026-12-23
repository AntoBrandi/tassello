// The CPU's load, of all the cores or of the busiest, with its last minute:
// the System Monitor's samples (see src/server/system.ts), every second.

import { ChipIcon } from '../../icons.tsx';
import { defineStatusWidget, type StatusWidgetProps } from '../types.ts';
import { cpuShare, cpuTitle, loadTone, sparkline, type ChartPoint } from './model.ts';
import { CPU_CHART_MS, cpuStatus, useCpu, type CpuStatusConfig } from './status_widgets.ts';
import { StatusReadout } from './StatusReadout.tsx';

const CHART_WIDTH = 100;
const CHART_HEIGHT = 20;

function CpuStatus({ config }: StatusWidgetProps<CpuStatusConfig>) {
  const state = useCpu();
  const { sample, error } = state;
  if (!sample) {
    return (
      <StatusReadout
        icon={<ChipIcon width={16} height={16} />}
        value={error ? '—' : '…'}
        tone="off"
        title={error ?? 'Reading the robot’s computer…'}
        narrow="value"
      />
    );
  }
  const share = cpuShare(sample, config.of);
  const chart: ChartPoint[] = state.points.map((point) => ({ at: point.at, value: point[config.of] }));
  return (
    <StatusReadout
      icon={<ChipIcon width={16} height={16} />}
      value={`${Math.round(share * 100)}%`}
      tone={loadTone(share, config.warnAbove, config.criticalAbove)}
      title={cpuTitle(sample, state.cpu)}
      narrow="value"
    >
      {config.chart && (
        <svg className="status-chart" viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={sparkline(chart, sample.at, CPU_CHART_MS, CHART_WIDTH, CHART_HEIGHT)} vectorEffect="non-scaling-stroke" />
        </svg>
      )}
    </StatusReadout>
  );
}

export const cpuStatusWidget = defineStatusWidget<CpuStatusConfig>({ ...cpuStatus, component: CpuStatus });
