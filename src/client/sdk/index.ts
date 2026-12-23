// tassello/sdk: what the plugins' widgets are made with. The page provides it
// at run time, through its import map, so that the plugins share the page's
// connection, dialogs and React: plugins build it as an external module (the
// tassello/vite plugin does), and get its types from the tassello package.
//
//   import { connection, defineWidget, definePlugin, useTopic } from 'tassello/sdk';
//
// The Robot Viewer's displays are defined here (defineDisplay), and made with
// tassello/viewer (see viewer.ts), which brings three.js.

// Widgets, status widgets, displays and plugins
import type { Connection } from '../connection.ts';
import { shownConnection } from '../connections.ts';
import { chartNow as chartNowOf } from '../widgets/plot/PlotChart.tsx';

export {
  defineWidget,
  defineStatusWidget,
  defineDisplay,
  definePlugin,
  type WidgetDefinition,
  type WidgetBase,
  type WidgetProps,
  type StatusWidgetDefinition,
  type StatusWidgetBase,
  type StatusWidgetProps,
  type DisplayDefinition,
  type PropertySchema,
  type Property,
  type RegisteredWidget,
  type RegisteredStatusWidget,
  type RegisteredDisplay,
  type TasselloClientPlugin,
} from '../widgets/types.ts';
export { StatusReadout, type StatusReadoutProps, type StatusTone } from '../widgets/status/StatusReadout.tsx';
export { STATUS_COLUMNS } from '../../shared/panel.ts';

// What a widget reaches: its robot ('local': this server) and ROS domain, its
// connection (ROS topics, services and TF, the plugins' server sides) and its
// REST API (files, uploads), from the page: its panel's, or its own, or each
// robot's in a multi-robot widget (RobotScope)
export {
  useConnection,
  useApi,
  useTarget,
  useMay,
  useRobot,
  useRobots,
  useRobotStatus,
  RobotScope,
  useConnectionStatus,
  useTopic,
  useTf,
  useTfFrames,
  useCommandState,
  type TopicState,
} from '../target.tsx';
// Of before: the shown panel's connection, for widgets that do not ask for
// theirs (useConnection()), which then reach their panel's robot only
export { connection } from '../connections.ts';
// Of before: the shown panel's (useApi() has the widget's)
export { imageUrl, fsApi, ApiError } from '../api.ts';
// A hub's robots (tassello --hub)
export {
  ALL_ROBOTS,
  LOCAL_ROBOT,
  type RobotInfo,
  type RobotStatus,
  type RobotState,
  type Target,
} from '../../shared/robots.ts';

// Who signed in: currentUser() is null only while signing in; may('operator')
// tells whether their role allows what an operator does
export { currentUser, may } from '../auth.ts';
export { ROLES, ROLE_LABELS, roleAtLeast, type AuthUser, type Role } from '../../shared/auth.ts';

// The page
export { useDialogs, Modal, type Dialogs, type ConfirmOptions, type PromptOptions } from '../dialogs.tsx';
export { notify } from '../notifications.tsx';
export { Joystick, type JoystickProps } from '../widgets/Joystick.tsx';
// A bag player's controls (play/pause, a position slider, the speed), as the Rosbags widget's
export { PlaybackControls } from '../widgets/rosbags/parts.tsx';
// The robot's directories and files of a kind (bags, YAML, images, folders), to pick one
export { FileBrowser } from '../editor/FileInput.tsx';
export type { FileKind } from '../api.ts';
// The Plot widget's chart: series over time, zoomed and panned, live or not, on the server's
// clock or another (now)
export { PlotChart, type ChartSeries } from '../widgets/plot/PlotChart.tsx';
// Of the server the connection reaches; the shown panel's if not given, as
// the plugins of before call it
export function chartNow(connection: Connection = shownConnection()): number {
  return chartNowOf(connection);
}
export { SeriesBuffer, type View as PlotView } from '../widgets/plot/model.ts';
export * from '../icons.tsx';

export type * from './types.ts';
