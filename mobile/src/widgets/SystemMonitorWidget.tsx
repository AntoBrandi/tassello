// The page's System Monitor (src/client/widgets/system), drawn natively

import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Gpu, SystemInfo, SystemSample, TrendPoint } from '../../../src/shared/system.ts';
import { ChevronDownIcon, ChevronRightIcon } from '../../../src/client/icons.tsx';
import { formatSize, usageTone } from '../../../src/client/widgets/file_manager/model.ts';
import { chipName, formatCelsius, formatRate, formatWatts, percent, temperatureLimits, temperatureTone } from '../../../src/client/widgets/system/model.ts';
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
} from '../../../src/client/widgets/system/system.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Card, Legend, Meter, TrendChart } from '../charts.tsx';
import { Message } from '../panels/Reached.tsx';
import { Dot, Scroll, Words, type Tone } from '../parts.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';

const TONES = { ok: 'accent', warn: 'warning', hot: 'danger', full: 'danger' } as const;
const STATES = { ok: 'success', warn: 'warning', hot: 'danger' } as const;

interface CardProps {
  sample: SystemSample;
  history: TrendPoint[];
}

// A name, what is between, and its value
function Row({ name, note, nested, value, tone, children }: {
  name: ReactNode;
  note?: string | null;
  nested?: boolean;
  value: string;
  tone?: Tone;
  children?: ReactNode;
}) {
  return (
    <View style={[styles.row, nested && styles.nested]}>
      <View style={styles.name}>
        {typeof name === 'string' ? (
          <Words size={12.5} lines={1} style={styles.shrinks}>
            {name}
          </Words>
        ) : (
          name
        )}
        {note && (
          <Words size={11} tone="muted" lines={1} style={styles.shrinks}>
            {note}
          </Words>
        )}
      </View>
      {children}
      <Words size={12.5} tone={tone} style={styles.value}>
        {value}
      </Words>
    </View>
  );
}

function CpuCard({ info, sample, history }: CardProps & { info: SystemInfo }) {
  const theme = useTheme();
  const labelled = sample.cores.length <= 12;
  return (
    <Card title="CPU" figure={percent(sample.cpu)} detail={cpuDetail(info, sample)}>
      <TrendChart label="CPU" names={['Load']} points={chartPoints(history, (point) => point.cpu)} end={sample.at} max={1} format={percent} />
      <View style={styles.cores}>
        {sample.cores.map((share, core) => (
          <View key={core} accessible accessibilityLabel={coreText(sample, core)} style={styles.core}>
            <View style={[styles.coreBar, { backgroundColor: theme.surface3 }]}>
              <View style={{ height: `${(share ?? 0) * 100}%`, backgroundColor: theme.series[0] }} />
            </View>
            {labelled && (
              <Words size={10} tone="muted" style={styles.coreValue}>
                {share === null ? 'off' : Math.round(share * 100)}
              </Words>
            )}
          </View>
        ))}
      </View>
    </Card>
  );
}

function ThrottlingCard({ bits }: { bits: number }) {
  const { tone, figure, detail, flags } = throttling(bits);
  return (
    <Card title="Throttling" figure={figure} figureTone={STATES[tone]} detail={detail}>
      {flags.map((flag) => (
        <Row key={flag.label} name={flag.label} value={flag.when} tone={STATES[flag.tone]} />
      ))}
    </Card>
  );
}

function MemoryCard({ sample, history }: CardProps) {
  const { total, used, cached, swapTotal, swapUsed } = sample.memory;
  const share = (bytes: number) => (total > 0 ? bytes / total : 0);
  return (
    <Card title="Memory" figure={percent(share(used))} detail={memoryDetail(sample)}>
      <View style={styles.row}>
        <Meter share={share(used)} extra={share(cached)} label="Memory used, then cache" />
      </View>
      <TrendChart
        label="Memory used"
        names={['Used']}
        points={chartPoints(history, (point) => (total > 0 ? point.memory / total : null))}
        end={sample.at}
        max={1}
        format={percent}
      />
      {swapTotal > 0 && (
        <Row name="Swap" value={`${formatSize(swapUsed)} of ${formatSize(swapTotal)}`}>
          <Meter share={swapUsed / swapTotal} label="Swap used" />
        </Row>
      )}
    </Card>
  );
}

function TemperaturesCard({ sample, history }: CardProps) {
  const theme = useTheme();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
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
    <Card title="Temperatures" figure={figure} detail={detail}>
      {max !== null && (
        <TrendChart
          label="Hottest temperature"
          names={['Hottest']}
          points={chartPoints(history, (point) => point.temperature)}
          end={sample.at}
          max={max}
          format={formatCelsius}
        />
      )}
      {temperatureRows(sample.temperatures, open).map(({ key, name, source, temperature, group, nested }) => {
        const { critical } = temperatureLimits(temperature);
        const tone = temperatureTone(temperature);
        const row = (
          <Row
            key={key}
            nested={nested}
            name={name}
            note={group ? `${group.count} sensors` : source}
            value={formatCelsius(temperature.celsius)}
            tone={tone === 'ok' ? 'plain' : TONES[tone]}
          >
            {group && <Icon of={open.has(group.sensor) ? ChevronDownIcon : ChevronRightIcon} size={13} color={theme.textMuted} />}
            <Meter
              share={temperature.celsius / critical}
              tone={TONES[tone]}
              label={`${name}: ${formatCelsius(temperature.celsius)} of ${formatCelsius(critical)} critical`}
            />
          </Row>
        );
        return group ? (
          <Pressable key={key} accessibilityRole="button" accessibilityState={{ expanded: open.has(group.sensor) }} onPress={() => toggle(group.sensor)}>
            {row}
          </Pressable>
        ) : (
          row
        );
      })}
      {sample.fans.map((fan, i) => (
        <Row key={`fan ${i}`} name={fan.label ?? `${chipName(fan.sensor)} fan ${i + 1}`} value={`${fan.rpm} rpm`} />
      ))}
    </Card>
  );
}

function GpuCard({ gpu, index, sample, history }: CardProps & { gpu: Gpu; index: number }) {
  return (
    <Card title="GPU" figure={gpu.load === null ? '–' : percent(gpu.load)} detail={gpu.name}>
      {gpu.load !== null && (
        <TrendChart
          label={`${gpu.name} load`}
          names={['Load']}
          points={chartPoints(history, (point) => point.gpus[index] ?? null)}
          end={sample.at}
          max={1}
          format={percent}
        />
      )}
      {gpu.memoryUsed !== null && gpu.memoryTotal !== null && gpu.memoryTotal > 0 && (
        <Row name="Memory" value={`${formatSize(gpu.memoryUsed)} of ${formatSize(gpu.memoryTotal)}`}>
          <Meter share={gpu.memoryUsed / gpu.memoryTotal} label="GPU memory used" />
        </Row>
      )}
      {gpuFacts(gpu).map(([name, value]) => (
        <Row key={name} name={name} value={value} />
      ))}
    </Card>
  );
}

function PowerCard({ sample, history }: CardProps) {
  const { rail: main, figure, detail, max } = powerHead(sample, history);
  return (
    <Card title="Power" figure={figure} detail={detail}>
      {main !== null && (
        <TrendChart
          label={`Power through ${main}`}
          names={['Power']}
          points={chartPoints(history, (point) => point.watts)}
          end={sample.at}
          max={max}
          format={formatWatts}
        />
      )}
      {sample.power.map((rail) => (
        <Row key={rail.name} name={rail.name} note={railDetail(rail)} value={formatWatts(rail.watts)} />
      ))}
    </Card>
  );
}

function RatesCard({ title, kind, series, names, sample, history, children }: CardProps & {
  title: string;
  kind: 'disks' | 'networks';
  series: string[];
  // Those summed in the chart
  names: string[];
  children: ReactNode;
}) {
  const { points, latest, max } = rates(history, kind, names);
  return (
    <Card title={title} detail={<Legend names={series} values={latest} format={formatRate} />}>
      <TrendChart label={title} names={series} points={points} end={sample.at} max={max} format={formatRate} />
      {children}
    </Card>
  );
}

const down = (rate: number) => `↓ ${formatRate(rate)}`;
const up = (rate: number) => `↑ ${formatRate(rate)}`;

function SystemMonitorWidget({ config }: WidgetProps<SystemConfig>) {
  const { info, space, history, sample, error, networks, noNetwork } = useSystem(config);
  if (error || !info || !sample) {
    return <Message text={error ?? 'Reading the robot’s computer…'} error={!!error} />;
  }
  const { model, parts } = aboutComputer(info, sample);
  const shown = { sample, history };
  return (
    <Scroll contentContainerStyle={styles.cards}>
      <Words size={12} tone="muted">
        <Words size={12.5} bold>
          {model}
        </Words>
        {parts.map((part) => ` · ${part}`).join('')}
      </Words>
      {config.cpu && <CpuCard info={info} {...shown} />}
      {config.power && sample.throttled !== null && <ThrottlingCard bits={sample.throttled} />}
      {config.memory && <MemoryCard {...shown} />}
      {config.temperatures && (sample.temperatures.length > 0 || sample.fans.length > 0) && <TemperaturesCard {...shown} />}
      {config.gpu && sample.gpus.map((gpu, i) => <GpuCard key={i} gpu={gpu} index={i} {...shown} />)}
      {config.power && sample.power.length > 0 && <PowerCard {...shown} />}
      {config.disks && (
        <RatesCard title="Disks" kind="disks" series={['Read', 'Written']} names={sample.disks.map((disk) => disk.name)} {...shown}>
          {sample.disks.map((disk) => (
            <Row key={disk.name} name={disk.name} note={`${percent(disk.busy)} busy`} value={`${down(disk.read)}  ${up(disk.written)}`} />
          ))}
          {space?.map((disk) => (
            <Row key={disk.mount} name={disk.mount} value={`${formatSize(disk.free)} free of ${formatSize(disk.total)}`}>
              <Meter
                share={disk.total > 0 ? disk.used / disk.total : 0}
                tone={TONES[usageTone(disk.used, disk.total)]}
                label={`${disk.mount}: ${formatSize(disk.used)} used of ${formatSize(disk.total)}`}
              />
            </Row>
          ))}
        </RatesCard>
      )}
      {config.network && (
        <RatesCard title="Network" kind="networks" series={['Received', 'Sent']} names={networks.map((network) => network.name)} {...shown}>
          {networks.map((network) => (
            <Row
              key={network.name}
              name={
                <>
                  <Dot tone={network.up ? 'success' : 'muted'} size={7} />
                  <Words size={12.5} lines={1} style={styles.shrinks}>
                    {network.name}
                  </Words>
                </>
              }
              note={network.up ? null : 'down'}
              value={`${down(network.received)}  ${up(network.sent)}`}
            />
          ))}
          {networks.length === 0 && (
            <Words size={12.5} tone="muted">
              {noNetwork}
            </Words>
          )}
        </RatesCard>
      )}
    </Scroll>
  );
}

const styles = StyleSheet.create({
  cards: { gap: 10, padding: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22 },
  nested: { paddingLeft: 14 },
  name: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexShrink: 1, flexGrow: 1, flexBasis: 90 },
  shrinks: { flexShrink: 1 },
  value: { fontVariant: ['tabular-nums'] },
  cores: { flexDirection: 'row', gap: 3 },
  core: { flex: 1, maxWidth: 34, gap: 2 },
  coreBar: { height: 34, justifyContent: 'flex-end', borderRadius: 3, overflow: 'hidden' },
  coreValue: { textAlign: 'center' },
});

export const systemMonitorWidget = defineWidget<SystemConfig>({ ...systemMonitor, component: SystemMonitorWidget });
