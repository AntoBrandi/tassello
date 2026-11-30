// The options of a select of robots: each by its name, its id as the value

import type { RobotInfo } from '../shared/robots.ts';

export function RobotOptions({ robots }: { robots: readonly RobotInfo[] }) {
  return (
    <>
      {robots.map((robot) => (
        <option key={robot.id} value={robot.id}>
          {robot.name}
        </option>
      ))}
    </>
  );
}
