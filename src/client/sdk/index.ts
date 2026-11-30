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
  type WidgetProps,
  type StatusWidgetDefinition,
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
export {
  type BehaviorTreeFileHandlers,
  type BehaviorTreeFileOptions,
  type BehaviorTreeHandlers,
  type BehaviorTreeOptions,
  type BehaviorTreePlaybackOptions,
  type BehaviorTreePlaybackRequest,
  type Connection,
  type ConnectionStatus,
  type TopicHandlers,
  type TopicOptions,
  type PluginStreamHandlers,
  type RosoutHandlers,
  type RosoutOptions,
  type DiagnosticsHandlers,
  type DiagnosticsOptions,
  type TerminalHandlers,
  type TerminalOptions,
  type StreamHandlers,
  type FrameInfo,
  type ImageOptions,
  type OctomapFrame,
  type OctomapHandlers,
  type OctomapOptions,
  type OverlayHandlers,
  type OverlayOptions,
  type ParamsHandlers,
  type PathOptions,
  type PointsFrame,
  type PointsHandlers,
  type PointsOptions,
  type TfOptions,
  type TfFramesOptions,
  type TopicMonitorHandlers,
  type TopicMonitorOptions,
  type TopicPublishOptions,
  type ActionHandlers,
  type ActionOptions,
} from '../connection.ts';
// Of before: the shown panel's (useApi() has the widget's)
export { imageUrl, fsApi, ApiError, type Upload, type TargetApi, type FsApi } from '../api.ts';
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

export type {
  BehaviorTreeFile,
  BehaviorTreeInfo,
  BehaviorTreeModels,
  BehaviorTreePlaybackState,
  BehaviorTreeRecording,
  BehaviorTreeSaved,
  BehaviorTreeUpdate,
  BtNode,
  BtNodeLibrary,
  BtNodeState,
  BtTransition,
  CommandState,
  ClientMessage,
  DiagnosticChange,
  DiagnosticEntry,
  DiagnosticsUpdate,
  ImageInfo,
  LogEntry,
  NetworkUpdate,
  OctomapInfo,
  OverlayKind,
  OverlayUpdate,
  PointsChannel,
  PointsInfo,
  PointsKind,
  Pose3D,
  ParamsUpdate,
  PathUpdate,
  BagsUpdate,
  RosoutUpdate,
  ServerMessage,
  StreamStatus,
  SystemUpdate,
  TerminalExit,
  TerminalOutput,
  TfFrame,
  TfFramesUpdate,
  TfUpdate,
  Transform2D,
} from '../../shared/protocol.ts';
export type { Points, PointsLayout } from '../../shared/points.ts';
export type { BtNodeModel, BtPortModel } from '../../shared/bt_nodes.ts';
export type { ParamDescriptor, ParamInfo, ParamResult, ParamScalar, ParamType, ParamValue } from '../../shared/parameters.ts';
export type {
  BagCapabilities,
  BagFile,
  BagInfo,
  BagsRequest,
  BagTopic,
  CompressionMode,
  Playback,
  PlayRequest,
  Recording,
  RecordOptions,
  RecordRequest,
} from '../../shared/rosbag.ts';
export type {
  DiskIo,
  Fan,
  Gpu,
  NetworkIo,
  PowerRail,
  SystemInfo,
  SystemSample,
  Temperature,
  TrendPoint,
} from '../../shared/system.ts';
export type {
  ActionGoal,
  BigIntValue,
  CancelResult,
  GoalStatus,
  GraphEndpoints,
  GraphSnapshot,
  GraphTopic,
  InterfaceInfo,
  InterfaceKind,
  MessageConstant,
  MessageField,
  MessageSchema,
  PublishQos,
  PublishState,
  QosProblem,
  QosProfile,
  SpecialNumber,
  Spread,
  TopicDetails,
  TopicEcho,
  TopicEndpoint,
  TopicSamples,
  TopicStats,
  TruncatedValue,
} from '../../shared/monitor.ts';
export type {
  ConnectionKind,
  NetworkActivity,
  NetworkConnection,
  NetworkDevice,
  NetworkPermissions,
  NetworkRequest,
  NetworkResult,
  NetworkSecrets,
  NetworkSettings,
  NetworkState,
  WifiNetwork,
  WifiSecurity,
} from '../../shared/networking.ts';
export type {
  FsAnalysis,
  FsConflict,
  FsDetails,
  FsDisk,
  FsEntry,
  FsListing,
  FsOperation,
  FsPlaces,
  FsResult,
  FsSaved,
  FsSpace,
  FsText,
} from '../../shared/file_manager.ts';
export type { DisplayInstance, Panel, StatusWidgetInstance, WidgetInstance } from '../../shared/panel.ts';
