// tassello/native: what the widgets for phones are made with, Tassello's own
// and the plugins'. The page's are made with tassello/sdk
// (src/client/sdk/index.ts): what has the same name here does the same.

export {
  defineWidget,
  defineStatusWidget,
  definePlugin,
  type WidgetBase,
  type WidgetDefinition,
  type WidgetProps,
  type StatusWidgetBase,
  type StatusWidgetDefinition,
  type StatusWidgetProps,
  type TasselloClientPlugin,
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
export { notify } from '../../src/client/notifications.tsx';
export * from '../../src/client/icons.tsx';

export { Icon, drawn } from './svg.tsx';
export { useSurface, SurfaceView, type PhoneSurface } from './surface.tsx';
export { usePointers, type PointerHandlers } from './pointers.ts';
export { Joystick, type JoystickProps } from './widgets/Joystick.tsx';
export { OverlayButton, type OverlayButtonProps } from './widgets/OverlayButton.tsx';
export { MONO, RADIUS, useTheme, type Theme } from './theme.ts';
export { useDialogs, type ConfirmOptions, type Dialogs } from './panels/dialogs.tsx';
export { RobotScope } from './panels/Reached.tsx';
export { StatusReadout, type StatusReadoutProps } from './panels/StatusReadout.tsx';
