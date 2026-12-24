// The Fleet widget but for its drawing: its properties, and what a row says of
// its robot

import { useEffect, useMemo, useState } from 'react';

import { LOCAL_ROBOT, type RobotInfo } from '../../../shared/robots.ts';
import { api } from '../../api.ts';
import { FleetIcon } from '../../icons.tsx';
import { useConnection, useConnectionStatus, useRobotStatus, useRobots } from '../../target.tsx';
import { parseSeries, type Series } from '../plot/model.ts';
import type { WidgetBase } from '../types.ts';
import { fieldValue, formatValue } from './model.ts';

export interface FleetConfig {
  robots: string[];
  columns: string;
  panel: string;
}

// Each robot is a connection of the page's: a fleet's worth, not a city's
export const MAX_ROBOTS = 50;
// Each topic's latest message, at most this often
const RATE = 2;

export function useFleet(config: FleetConfig): { robots: RobotInfo[]; series: Series[] } {
  const robots = useRobots(config.robots).slice(0, MAX_ROBOTS);
  const { series } = useMemo(() => parseSeries(config.columns), [config.columns]);
  return { robots, series };
}

export const NO_ROBOTS = 'No robots: choose them in edit mode (All robots, a #tag, some)';

// Within its RobotScope: its topics, each subscribed once for all its columns
export function useFleetRow(robot: RobotInfo, series: Series[]): {
  reached: boolean;
  dot: 'open' | 'connecting' | 'closed';
  // Its computer, or why it is not reached
  host: string;
  why: string;
  domain: string;
  values: string[];
} {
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
  return {
    reached,
    dot: reached ? 'open' : state === 'connecting' ? 'connecting' : 'closed',
    host: (reached ? (local ? connection.hostname : (status?.hostname ?? connection.hostname)) : why) ?? '',
    why: why ?? '',
    domain: String(connection.domainId ?? status?.domainId ?? '–'),
    values: series.map((s) => formatValue(fieldValue(messages[s.topic], s.field))),
  };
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

export const fleet: WidgetBase<FleetConfig> = {
  type: 'fleet',
  name: 'Fleet',
  description: 'A hub’s robots side by side: reached or not, and fields of their topics, e.g. their batteries’ charge.',
  icon: FleetIcon,
  defaultSize: { w: 10, h: 5 },
  minSize: { w: 4, h: 2 },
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
};
