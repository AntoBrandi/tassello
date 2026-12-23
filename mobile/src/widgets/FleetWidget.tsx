// The page's Fleet (src/client/widgets/fleet), drawn natively: a robot a row,
// its columns one after the other

import { Pressable, StyleSheet, View } from 'react-native';

import type { RobotInfo } from '../../../src/shared/robots.ts';
import { ChevronRightIcon } from '../../../src/client/icons.tsx';
import { panelHash } from '../../../src/client/panel_hash.ts';
import { fleet, MAX_ROBOTS, NO_ROBOTS, useFleet, useFleetRow, type FleetConfig } from '../../../src/client/widgets/fleet/fleet.ts';
import type { Series } from '../../../src/client/widgets/plot/model.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Message, RobotScope } from '../panels/Reached.tsx';
import { Dot, Scroll, Words, type Tone } from '../parts.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';

const DOTS: Record<'open' | 'connecting' | 'closed', Tone> = { open: 'success', connecting: 'warning', closed: 'danger' };

function FleetWidget({ config }: WidgetProps<FleetConfig>) {
  const { robots, series } = useFleet(config);
  if (robots.length === 0) {
    return <Message text={NO_ROBOTS} />;
  }
  return (
    <Scroll>
      {robots.map((robot) => (
        <RobotScope key={robot.id} robot={robot.id} quiet>
          <FleetRow robot={robot} series={series} panel={config.panel} />
        </RobotScope>
      ))}
      {robots.length >= MAX_ROBOTS && (
        <Words tone="muted" style={styles.more}>
          The first {MAX_ROBOTS} robots
        </Words>
      )}
    </Scroll>
  );
}

function FleetRow({ robot, series, panel }: { robot: RobotInfo; series: Series[]; panel: string }) {
  const theme = useTheme();
  const { reached, dot, host, domain, values } = useFleetRow(robot, series);
  const shown = series.map((s, i) => ({ name: s.label || s.path, value: values[i] }));
  return (
    <Pressable
      disabled={!panel}
      accessibilityRole={panel ? 'button' : undefined}
      accessibilityLabel={[robot.name, host, ...shown.map(({ name, value }) => `${name} ${value}`)].join(', ')}
      style={({ pressed }) => [styles.row, { borderColor: theme.border, backgroundColor: pressed ? theme.surface3 : 'transparent' }]}
      onPress={() => {
        location.hash = panelHash(panel, robot.id);
      }}
    >
      <Dot tone={DOTS[dot]} />
      <View style={styles.text}>
        <View style={styles.name}>
          <Words bold size={14} lines={1} style={styles.shrinks}>
            {robot.name}
          </Words>
          <Words size={12} lines={1} tone={reached ? 'muted' : 'danger'} style={styles.host}>
            {reached ? `${host} · domain ${domain}` : host}
          </Words>
        </View>
        {shown.length > 0 && (
          <View style={styles.values}>
            {shown.map(({ name, value }) => (
              <Words key={name} size={12} tone="muted" lines={1}>
                {name} <Words size={12.5} mono>{value}</Words>
              </Words>
            ))}
          </View>
        )}
      </View>
      {panel !== '' && <Icon of={ChevronRightIcon} size={16} color={theme.textMuted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1 },
  text: { flex: 1, gap: 2 },
  name: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  shrinks: { flexShrink: 1 },
  host: { flex: 1 },
  values: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  more: { padding: 12, textAlign: 'center' },
});

export const fleetWidget = defineWidget<FleetConfig>({ ...fleet, component: FleetWidget });
