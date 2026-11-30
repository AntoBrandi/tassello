// A hub's robots side by side (tassello --hub): each reached or not, its
// computer and ROS domain, and the fields of its topics' latest messages
// chosen as columns, e.g. its battery's charge. A row opens a panel whose
// robot is chosen when viewing, for that robot.

import { useEffect, useMemo, useState } from 'react';

import type { RobotInfo } from '../../../shared/robots.ts';
import { LOCAL_ROBOT } from '../../../shared/robots.ts';
import { api } from '../../api.ts';
import { FleetIcon } from '../../icons.tsx';
import { RobotScope, useConnection, useConnectionStatus, useRobotStatus, useRobots } from '../../target.tsx';
import { parseSeries, type Series } from '../plot/model.ts';
import { defineWidget, type WidgetProps } from '../types.ts';
import { fieldValue, formatValue } from './model.ts';

interface FleetConfig {
  robots: string[];
  columns: string;
  panel: string;
}

// Each robot is a connection of the page's: a fleet's worth, not a city's
const MAX_ROBOTS = 50;
// Each topic's latest message, at most this often
const RATE = 2;

function FleetWidget({ config, editing }: WidgetProps<FleetConfig>) {
  const robots = useRobots(config.robots).slice(0, MAX_ROBOTS);
  const { series } = useMemo(() => parseSeries(config.columns), [config.columns]);
  const columns = `minmax(110px, 1.4fr) minmax(90px, 1fr) 60px${' minmax(70px, 1fr)'.repeat(series.length)}`;
  if (robots.length === 0) {
    return <div className="widget-message">No robots: choose them in edit mode (All robots, a #tag, some)</div>;
  }
  return (
    <div className="fleet" role="table" aria-label="Robots">
      <div className="fleet-row fleet-head" role="row" style={{ gridTemplateColumns: columns }}>
        <span role="columnheader">Robot</span>
        <span role="columnheader">Reached</span>
        <span role="columnheader">Domain</span>
        {series.map((s) => (
          <span key={s.path} role="columnheader" title={s.path}>
            {s.label || s.path}
          </span>
        ))}
      </div>
      {robots.map((robot) => (
        <div
          key={robot.id}
          className={`fleet-row${config.panel && !editing ? ' clickable' : ''}`}
          role="row"
          style={{ gridTemplateColumns: columns }}
          onClick={() => {
            if (config.panel && !editing) {
              location.hash = `#/${encodeURIComponent(config.panel)}@${encodeURIComponent(robot.id)}`;
            }
          }}
        >
          <RobotScope robot={robot.id}>
            <FleetRow robot={robot} series={series} />
          </RobotScope>
        </div>
      ))}
      {robots.length >= MAX_ROBOTS && <div className="widget-message">The first {MAX_ROBOTS} robots</div>}
    </div>
  );
}

// One robot's cells: its topics, each subscribed once for all its columns
function FleetRow({ robot, series }: { robot: RobotInfo; series: Series[] }) {
  const connection = useConnection();
  const state = useConnectionStatus();
  const status = useRobotStatus(robot.id);
  const [messages, setMessages] = useState<Record<string, unknown>>({});
  const topics = [...new Set(series.map((s) => s.topic))];
  const topicsKey = topics.join(' ');
  useEffect(() => {
    setMessages({});
    const unsubscribes = topicsKey
      .split(' ')
      .filter(Boolean)
      .map((topic) =>
        connection.subscribeTopic(
          { topic, maxRate: RATE },
          {
            status: () => {},
            message: (_type, message) => setMessages((previous) => ({ ...previous, [topic]: message })),
          },
        ),
      );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [connection, topicsKey]);

  const local = robot.id === LOCAL_ROBOT;
  const reached = local ? state === 'open' : status?.state === 'online' && state !== 'closed';
  const why = local
    ? state === 'open'
      ? connection.hostname
      : 'Not connected'
    : status?.state === 'online'
      ? `${status.hostname} · Tassello ${status.version}`
      : (status?.error ?? connection.problem ?? 'Connecting…');
  return (
    <>
      <span role="cell" className="fleet-name" title={robot.id}>
        <span className={`connection-dot ${reached ? 'open' : state === 'connecting' ? 'connecting' : 'closed'}`} />
        {robot.name}
      </span>
      <span role="cell" className={`fleet-state${reached ? '' : ' problem'}`} title={why}>
        {reached ? (local ? connection.hostname : (status?.hostname ?? connection.hostname)) : why}
      </span>
      <span role="cell">{connection.domainId ?? status?.domainId ?? '–'}</span>
      {series.map((s) => (
        <span key={s.path} role="cell" className="fleet-value" title={s.path}>
          {formatValue(fieldValue(messages[s.topic], s.field))}
        </span>
      ))}
    </>
  );
}

// The panels whose robot is chosen when viewing: what a row opens
function usePanelOptions(): { value: string; label: string }[] {
  const [options, setOptions] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    let current = true;
    api.listPanels().then(
      (panels) =>
        current &&
        setOptions(panels.filter((panel) => panel.robotPicker).map((panel) => ({ value: panel.id, label: panel.name }))),
      () => {},
    );
    return () => {
      current = false;
    };
  }, []);
  return options;
}

export const fleetWidget = defineWidget<FleetConfig>({
  type: 'fleet',
  name: 'Fleet',
  description: 'A hub’s robots side by side: reached or not, and fields of their topics, e.g. their batteries’ charge.',
  icon: FleetIcon,
  defaultSize: { w: 10, h: 5 },
  minSize: { w: 4, h: 2 },
  component: FleetWidget,
  properties: [
    {
      key: 'robots',
      label: 'Robots',
      kind: 'robots',
      default: ['*'],
      help: 'All the hub’s robots, those of a #tag, or some: robots added later appear in All and their tags',
    },
    {
      key: 'columns',
      label: 'Columns',
      kind: 'text',
      default: '/battery_state.percentage Battery',
      placeholder: '/battery_state.percentage Battery\n/odom.twist.twist.linear.x Speed',
      help: 'One a line: a topic, a dot and a field of its messages, then a label',
    },
    {
      key: 'panel',
      label: 'A row opens',
      kind: 'select',
      default: '',
      options: [{ value: '', label: 'Nothing' }],
      useOptions: usePanelOptions,
      help: 'A panel whose robot is chosen when viewing, shown for the robot of the row',
    },
  ],
});
