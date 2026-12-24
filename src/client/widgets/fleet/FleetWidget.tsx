// A hub's robots side by side (tassello --hub): each reached or not, its
// computer and ROS domain, and the fields of its topics' latest messages
// chosen as columns, e.g. its battery's charge. A row opens a panel whose
// robot is chosen when viewing, for that robot.

import type { RobotInfo } from '../../../shared/robots.ts';
import { panelHash } from '../../panel_hash.ts';
import { RobotScope } from '../../target.tsx';
import type { Series } from '../plot/model.ts';
import { defineWidget, type WidgetProps } from '../types.ts';
import { fleet, MAX_ROBOTS, NO_ROBOTS, useFleet, useFleetRow, type FleetConfig } from './fleet.ts';

function FleetWidget({ config, editing }: WidgetProps<FleetConfig>) {
  const { robots, series } = useFleet(config);
  const columns = `minmax(110px, 1.4fr) minmax(90px, 1fr) 60px${' minmax(70px, 1fr)'.repeat(series.length)}`;
  if (robots.length === 0) {
    return <div className="widget-message">{NO_ROBOTS}</div>;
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
              location.hash = panelHash(config.panel, robot.id);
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

function FleetRow({ robot, series }: { robot: RobotInfo; series: Series[] }) {
  const { reached, dot, host, why, domain, values } = useFleetRow(robot, series);
  return (
    <>
      <span role="cell" className="fleet-name" title={robot.id}>
        <span className={`connection-dot ${dot}`} />
        {robot.name}
      </span>
      <span role="cell" className={`fleet-state${reached ? '' : ' problem'}`} title={why}>
        {host}
      </span>
      <span role="cell">{domain}</span>
      {series.map((s, i) => (
        <span key={s.path} role="cell" className="fleet-value" title={s.path}>
          {values[i]}
        </span>
      ))}
    </>
  );
}

export const fleetWidget = defineWidget<FleetConfig>({ ...fleet, component: FleetWidget });
