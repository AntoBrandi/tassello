// tassello/native: what the widgets for phones are made with, Tassello's own
// and the plugins'. The page's are made with tassello/sdk
// (src/client/sdk/index.ts): what has the same name here does the same, so
// that a file both share imports it from tassello/sdk, which is this one in a
// plugin's build for phones (tasselloMobile, src/vite/index.ts).

export {
  defineWidget,
  defineStatusWidget,
  defineDisplay,
  definePlugin,
  type WidgetBase,
  type WidgetDefinition,
  type WidgetProps,
  type StatusWidgetBase,
  type StatusWidgetDefinition,
  type StatusWidgetProps,
  type DisplayDefinition,
  type TasselloClientPlugin,
  type Property,
  type PropertySchema,
  type RegisteredWidget,
  type RegisteredStatusWidget,
  type RegisteredDisplay,
} from '../../src/client/widgets/types.ts';
export {
  useConnection,
  useApi,
  useTarget,
  useMay,
  useRobot,
  useRobots,
  useRobotStatus,
  useConnectionStatus,
  useTopic,
  useTf,
  useTfFrames,
  useCommandState,
  type TopicState,
} from '../../src/client/target.tsx';
export { ApiError } from '../../src/client/api.ts';
export { currentUser, may } from '../../src/client/auth.ts';
export { ROLES, ROLE_LABELS, roleAtLeast, type AuthUser, type Role } from '../../src/shared/auth.ts';
export {
  ALL_ROBOTS,
  LOCAL_ROBOT,
  type RobotInfo,
  type RobotStatus,
  type RobotState,
  type Target,
} from '../../src/shared/robots.ts';
export { STATUS_COLUMNS } from '../../src/shared/panel.ts';
export { notify } from '../../src/client/notifications.tsx';
export * from '../../src/client/icons.tsx';
export type * from '../../src/client/sdk/types.ts';
export type { StatusTone } from '../../src/client/widgets/status/model.ts';

export {
  Button,
  Dot,
  Fact,
  IconButton,
  List,
  Output,
  Scroll,
  Tag,
  Toolbar,
  Words,
  type ButtonProps,
  type IconButtonProps,
  type Tone,
  type WordsProps,
} from './parts.tsx';
export { Field, Item, Menu, SearchField, Select, Slider, Tabs, Toggle, type FieldProps, type Option } from './fields.tsx';
export type { MenuItem } from '../../src/client/menu.ts';
export { RobotFiles, type RobotFilesProps } from './robot_files.tsx';
export { Sheet, type SheetProps } from './sheet.tsx';
export { Icon, drawn, type PageIcon } from './svg.tsx';
export { pickText, robotBytes, useRobotImage } from './files.ts';
export { download } from './transfers.ts';
export { useSurface, SurfaceView, type PhoneSurface } from './surface.tsx';
export type { Context2D, Draw, Surface } from '../../src/client/widgets/surface.ts';
export { usePointers, type PointerHandlers } from './pointers.ts';
export { PlotChart, type PlotChartProps } from './widgets/PlotWidget.tsx';
export { chartNow, type ChartSeries } from '../../src/client/widgets/plot/paint.ts';
export { SeriesBuffer, type View as PlotView } from '../../src/client/widgets/plot/model.ts';
export { PlaybackControls, type PlaybackControlsProps } from './widgets/rosbags/Playback.tsx';
export { Joystick, type JoystickProps } from './widgets/Joystick.tsx';
export { MONO, RADIUS, useTheme, type Theme } from './theme.ts';
export { useDialogs, type ConfirmOptions, type Dialogs, type PromptOptions } from './panels/dialogs.tsx';
export { Message, RobotScope } from './panels/Reached.tsx';
export { StatusReadout, type StatusReadoutProps } from './panels/StatusReadout.tsx';
