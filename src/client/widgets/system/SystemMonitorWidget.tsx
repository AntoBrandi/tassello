// The robot's computer, as top, free, sensors and a Jetson's jtop show it:
// the CPU's cores and their frequencies, the memory, the temperatures by
// chip and the fans, a Raspberry Pi's throttling (under-voltage, capped
// frequency), the GPUs (a Jetson's, nvidia-smi's, amdgpu's), the power
// rails (a Jetson's INA3221), the disks' traffic and space, the networks'
// traffic; with charts of the last minutes. The server reads them every
// second while a page watches (see src/server/system.ts).

import { useState, type ReactNode } from 'react';

import type { Gpu, SystemInfo, SystemSample, TrendPoint } from '../../../shared/system.ts';
import { formatSize } from '../file_manager/model.ts';
import { UsageBar } from '../file_manager/parts.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { chipName, formatCelsius, formatRate, formatWatts, percent, temperatureLimits, temperatureTone } from './model.ts';
import { Card, Legend, Meter, TrendChart, type ChartSeries } from './parts.tsx';
import {
  aboutComputer,
  chartPoints,
  coreText,
  cpuDetail,
  gpuFacts,
  memoryDetail,
  powerHead,
  railDetail,
  rates,
  systemMonitor,
  temperatureHead,
  temperatureRows,
  throttling,
  useSystem,
  type SystemConfig,
} from './system.ts';

const ONE: ChartSeries[] = [{ name: 'Value', color: 'var(--sys-series-1)' }];
const DISK_SERIES: ChartSeries[] = [
  { name: 'Read', color: 'var(--sys-series-1)' },
  { name: 'Written', color: 'var(--sys-series-2)' },
];
const NETWORK_SERIES: ChartSeries[] = [
  { name: 'Received', color: 'var(--sys-series-1)' },
  { name: 'Sent', color: 'var(--sys-series-2)' },
];
function CpuCard({ info, sample, history }: { info: SystemInfo; sample: SystemSample; history: TrendPoint[] }) {
  const labelled = sample.cores.length <= 12;
  return (
    <Card
      title="CPU"
      figure={percent(sample.cpu)}
      detail={cpuDetail(info, sample)}
    >
      <TrendChart label="CPU" series={ONE} points={chartPoints(history, (point) => point.cpu)} end={sample.at} max={1} format={percent} />
      <ul className={`sys-cores${labelled ? ' labelled' : ''}`} aria-label="Cores">
        {sample.cores.map((share, core) => {
          const text = coreText(sample, core);
          return (
            <li key={core} className={`sys-core${share === null ? ' off' : ''}`} title={text} aria-label={text}>
              <span className="sys-core-bar">
                <span className="sys-core-fill" style={{ height: `${(share ?? 0) * 100}%` }} />
              </span>
              {labelled && <span className="sys-core-value">{share === null ? 'off' : Math.round(share * 100)}</span>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function ThrottlingCard({ bits }: { bits: number }) {
  const { tone, figure, detail, flags } = throttling(bits);
  return (
    <Card
      title="Throttling"
      className={tone}
      figure={<span className={`sys-state ${tone}`}>{figure}</span>}
      detail={detail}
    >
      <ul className="sys-rows">
        {flags.map((flag) => (
          <li key={flag.label} className="sys-row sys-flag" title={flag.help}>
            <span className="sys-row-name">{flag.label}</span>
            <span className={`sys-state ${flag.tone}`}>{flag.when}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function MemoryCard({ sample, history }: { sample: SystemSample; history: TrendPoint[] }) {
  const { total, used, cached, swapTotal, swapUsed } = sample.memory;
  return (
    <Card
      title="Memory"
      figure={percent(total > 0 ? used / total : 0)}
      detail={memoryDetail(sample)}
    >
      <Meter share={total > 0 ? used / total : 0} extra={total > 0 ? cached / total : 0} label="Memory used, then cache" />
      <TrendChart
        label="Memory used"
        series={ONE}
        points={chartPoints(history, (point) => (total > 0 ? point.memory / total : null))}
        end={sample.at}
        max={1}
        format={percent}
      />
      {swapTotal > 0 && (
        <div className="sys-line-meter">
          <span className="sys-row-name">Swap</span>
          <Meter share={swapUsed / swapTotal} label="Swap used" />
          <span className="sys-row-value">
            {formatSize(swapUsed)} of {formatSize(swapTotal)}
          </span>
        </div>
      )}
    </Card>
  );
}

function TemperaturesCard({ sample, history }: { sample: SystemSample; history: TrendPoint[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const { figure, detail, max } = temperatureHead(sample, history);
  const toggle = (sensor: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(sensor)) {
        next.add(sensor);
      }
      return next;
    });
  return (
    <Card
      title="Temperatures"
      figure={figure}
      detail={detail}
    >
      {max !== null && (
        <TrendChart
          label="Hottest temperature"
          series={ONE}
          points={chartPoints(history, (point) => point.temperature)}
          end={sample.at}
          max={max}
          format={formatCelsius}
        />
      )}
      <ul className="sys-rows">
        {temperatureRows(sample.temperatures, open).map(({ key, name, source, temperature, group, nested }) => {
          const { critical } = temperatureLimits(temperature);
          const tone = temperatureTone(temperature);
          return (
            <li key={key} className={`sys-row sys-temperature${nested ? ' nested' : ''}`}>
              {group ? (
                <button type="button" className="sys-row-name sys-disclosure" aria-expanded={open.has(group.sensor)} onClick={() => toggle(group.sensor)}>
                  {name}
                  <span className="sys-muted">{group.count} sensors</span>
                </button>
              ) : (
                <span className="sys-row-name" title={source ?? undefined}>
                  {name}
                  {source && <span className="sys-muted">{source}</span>}
                </span>
              )}
              <Meter share={temperature.celsius / critical} tone={tone} label={`${name}: ${formatCelsius(temperature.celsius)} of ${formatCelsius(critical)} critical`} />
              <span className={`sys-row-value ${tone}`}>{formatCelsius(temperature.celsius)}</span>
            </li>
          );
        })}
      </ul>
      {sample.fans.length > 0 && (
        <ul className="sys-rows sys-fans" aria-label="Fans">
          {sample.fans.map((fan, index) => (
            <li key={index} className="sys-row">
              <span className="sys-row-name">{fan.label ?? `${chipName(fan.sensor)} fan ${index + 1}`}</span>
              <span className="sys-row-value">{fan.rpm} rpm</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function GpuCard({ gpu, index, sample, history }: { gpu: Gpu; index: number; sample: SystemSample; history: TrendPoint[] }) {
  const facts = gpuFacts(gpu);
  return (
    <Card title="GPU" figure={gpu.load === null ? '–' : percent(gpu.load)} detail={gpu.name}>
      {gpu.load !== null && (
        <TrendChart label={`${gpu.name} load`} series={ONE} points={chartPoints(history, (point) => point.gpus[index] ?? null)} end={sample.at} max={1} format={percent} />
      )}
      {gpu.memoryUsed !== null && gpu.memoryTotal !== null && gpu.memoryTotal > 0 && (
        <div className="sys-line-meter">
          <span className="sys-row-name">Memory</span>
          <Meter share={gpu.memoryUsed / gpu.memoryTotal} label="GPU memory used" />
          <span className="sys-row-value">
            {formatSize(gpu.memoryUsed)} of {formatSize(gpu.memoryTotal)}
          </span>
        </div>
      )}
      {facts.length > 0 && (
        <dl className="sys-facts">
          {facts.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

function PowerCard({ sample, history }: { sample: SystemSample; history: TrendPoint[] }) {
  const { rail: main, figure, detail, max } = powerHead(sample, history);
  return (
    <Card title="Power" figure={figure} detail={detail}>
      {main && (
        <TrendChart label={`Power through ${main}`} series={ONE} points={chartPoints(history, (point) => point.watts)} end={sample.at} max={max} format={formatWatts} />
      )}
      <ul className="sys-rows">
        {sample.power.map((rail) => (
          <li key={rail.name} className="sys-row">
            <span className="sys-row-name">{rail.name}</span>
            <span className="sys-muted sys-row-extra">{railDetail(rail)}</span>
            <span className="sys-row-value">{formatWatts(rail.watts)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RatesCard({
  title,
  kind,
  series,
  names,
  history,
  sample,
  children,
}: {
  title: string;
  kind: 'disks' | 'networks';
  series: ChartSeries[];
  // Those summed in the chart
  names: string[];
  history: TrendPoint[];
  sample: SystemSample;
  children: ReactNode;
}) {
  const { points, latest, max } = rates(history, kind, names);
  return (
    <Card title={title} detail={<Legend series={series} values={latest} format={formatRate} />}>
      <TrendChart label={title} series={series} points={points} end={sample.at} max={max} format={formatRate} />
      {children}
    </Card>
  );
}

function SystemMonitorWidget({ config }: WidgetProps<SystemConfig>) {
  const { info, space, history, sample, error, networks, noNetwork } = useSystem(config);
  if (error || !info || !sample) {
    return (
      <div className="sys">
        <p className={`sys-empty${error ? ' error' : ''}`}>{error ?? 'Reading the robot’s computer…'}</p>
      </div>
    );
  }

  const cards = [
    config.cpu && <CpuCard key="cpu" info={info} sample={sample} history={history} />,
    config.power && sample.throttled !== null && <ThrottlingCard key="throttling" bits={sample.throttled} />,
    config.memory && <MemoryCard key="memory" sample={sample} history={history} />,
    config.temperatures && (sample.temperatures.length > 0 || sample.fans.length > 0) && (
      <TemperaturesCard key="temperatures" sample={sample} history={history} />
    ),
    ...(config.gpu ? sample.gpus.map((gpu, index) => <GpuCard key={`gpu-${index}`} gpu={gpu} index={index} sample={sample} history={history} />) : []),
    config.power && sample.power.length > 0 && <PowerCard key="power" sample={sample} history={history} />,
    config.disks && (
      <RatesCard key="disks" title="Disks" kind="disks" series={DISK_SERIES} names={sample.disks.map((disk) => disk.name)} history={history} sample={sample}>
        <ul className="sys-rows">
          {sample.disks.map((disk) => (
            <li key={disk.name} className="sys-row sys-io disk">
              <span className="sys-row-name">{disk.name}</span>
              <span className="sys-row-value" title="Read">
                ↓ {formatRate(disk.read)}
              </span>
              <span className="sys-row-value" title="Written">
                ↑ {formatRate(disk.written)}
              </span>
              <span className="sys-row-value sys-busy" title="Of the time busy with I/O">
                {percent(disk.busy)}
              </span>
            </li>
          ))}
        </ul>
        {space && space.length > 0 && (
          <ul className="sys-rows sys-space" aria-label="Space">
            {space.map((disk) => (
              <li key={disk.mount} className="sys-row" title={`${disk.device} (${disk.type})${disk.readOnly ? ', read only' : ''}`}>
                <span className="sys-row-name">{disk.mount}</span>
                <UsageBar used={disk.used} total={disk.total} />
                <span className="sys-row-value">
                  {formatSize(disk.free)} free of {formatSize(disk.total)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </RatesCard>
    ),
    config.network && (
      <RatesCard key="network" title="Network" kind="networks" series={NETWORK_SERIES} names={networks.map((network) => network.name)} history={history} sample={sample}>
        <ul className="sys-rows">
          {networks.map((network) => (
            <li
              key={network.name}
              className={`sys-row sys-io${network.up ? '' : ' down'}`}
              title={`${formatSize(network.totalReceived)} received, ${formatSize(network.totalSent)} sent since it came up`}
            >
              <span className="sys-row-name">
                <span className={`sys-link ${network.up ? 'up' : 'down'}`} aria-hidden="true" />
                {network.name}
                {!network.up && <span className="sys-muted">down</span>}
              </span>
              <span className="sys-row-value" title="Received">
                ↓ {formatRate(network.received)}
              </span>
              <span className="sys-row-value" title="Sent">
                ↑ {formatRate(network.sent)}
              </span>
            </li>
          ))}
          {networks.length === 0 && <li className="sys-row sys-muted">{noNetwork}</li>}
        </ul>
      </RatesCard>
    ),
  ].filter(Boolean);

  const about = [
    info.cpu,
    `Linux ${info.kernel}`,
    info.jetson && `L4T ${info.jetson.release ?? '?'}${info.jetson.powerMode ? `, power mode ${info.jetson.powerMode}` : ''}`,
  ]
    .filter(Boolean)
    .join('\n');
  const { model, parts } = aboutComputer(info, sample);
  return (
    <div className="sys">
      <p className="sys-about" title={about}>
        <strong>{model}</strong>
        {parts.map((part) => (
          <span key={part}> · {part}</span>
        ))}
      </p>
      <div className="sys-cards">{cards}</div>
    </div>
  );
}

export const systemMonitorWidget = defineWidget<SystemConfig>({ ...systemMonitor, component: SystemMonitorWidget });
