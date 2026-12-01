// tassello/viewer: what the plugins' displays of the Robot Viewer are made
// with, the page's own, with three.js. Import it, and three, only in a
// display's module, which its definition loads (defineDisplay of tassello/sdk):
// the page fetches three.js when a viewer first shows a display, not before.
//
//   import { ArrowHelper, Vector3 } from 'three';
//   import { Display, type DisplayContext } from 'tassello/viewer';
//
// three is the page's own too (its import map): the plugins' objects are drawn
// by its renderer. Build them as external modules (the tassello/vite plugin
// does), with three as a development dependency of the version Tassello has.

import type { Material, Object3D } from 'three';

import { shownApi, type TargetApi } from '../api.ts';
import {
  loadMeshResource as loadMeshResourceOf,
  loadRobot as loadRobotOf,
  resourceUrl as resourceUrlOf,
  type LoadedRobot,
} from '../widgets/robot_viewer/displays/urdf.ts';

export {
  Display,
  normalizeFrame,
  type DisplayClass,
  type DisplayContext,
  type DisplayNote,
  type DisplayStatusLevel,
  type FrameState,
  type MenuItem,
  type PickEvent,
  type PickHandlers,
  type Pose,
  type ViewCamera,
  type ViewMode,
} from '../widgets/robot_viewer/display.ts';
export { ViewerView, type ViewerViewProps } from '../widgets/robot_viewer/ViewerView.tsx';
export type { ViewPan } from '../widgets/robot_viewer/model.ts';
export { PointsLayer, toLinear, type PointsColoring, type PointsStyle } from '../widgets/robot_viewer/displays/points.ts';
export { LinesLayer, type LinesStyle } from '../widgets/robot_viewer/displays/lines.ts';
export { arrowObject, axesObject, setOpacity, type ArrowSize } from '../widgets/robot_viewer/displays/shapes.ts';
export { markerObject, type MarkerObject, type MarkerResources } from '../widgets/robot_viewer/displays/markers.ts';
export { MarkerDrag, controlFrame, controlAxis, type DragStart, type MarkerPose } from '../widgets/robot_viewer/displays/interaction.ts';
export {
  autoComplete,
  makeTitle,
  menuTree,
  serverTopics,
  UpdateSequence,
  MarkerType,
  InteractionMode,
  OrientationMode,
  FeedbackEvent,
  type MarkerMsg,
  type InteractiveMarkerMsg,
  type ControlMsg,
  type MenuNode,
} from '../widgets/robot_viewer/interactive_markers.ts';
export {
  rainbow,
  parseColor,
  frameFilter,
  cameraInfoTopic,
  intrinsicsOf,
  intrinsicsFromFov,
  imageCorners,
  type Intrinsics,
} from '../widgets/robot_viewer/model.ts';

// Tassello's displays, to extend
export { RobotModelDisplay, type JointMotion } from '../widgets/robot_viewer/displays/RobotModelDisplay.ts';
export { TfDisplay } from '../widgets/robot_viewer/displays/TfDisplay.ts';
export { OccupancyGridDisplay } from '../widgets/robot_viewer/displays/OccupancyGridDisplay.ts';
export { PointsDisplay, LaserScanDisplay, PointCloudDisplay } from '../widgets/robot_viewer/displays/PointsDisplays.ts';
export { CameraDisplay } from '../widgets/robot_viewer/displays/CameraDisplay.ts';
export { PolygonDisplay } from '../widgets/robot_viewer/displays/PolygonDisplay.ts';
export { PathDisplay } from '../widgets/robot_viewer/displays/PathDisplay.ts';
export { OctomapDisplay } from '../widgets/robot_viewer/displays/OctomapDisplay.ts';
export { PoseDisplay } from '../widgets/robot_viewer/displays/PoseDisplay.ts';
export { PoseArrayDisplay } from '../widgets/robot_viewer/displays/PoseArrayDisplay.ts';
export { InteractiveMarkersDisplay } from '../widgets/robot_viewer/displays/InteractiveMarkersDisplay.ts';
export type {
  CameraDisplayConfig,
  GridDisplayConfig,
  InteractiveMarkersDisplayConfig,
  LaserScanDisplayConfig,
  OctomapDisplayConfig,
  PathDisplayConfig,
  PointCloudDisplayConfig,
  PolygonDisplayConfig,
  PoseDisplayConfig,
  RobotModelDisplayConfig,
  TfDisplayConfig,
} from '../widgets/robot_viewer/displays/index.ts';
export type { LoadedRobot } from '../widgets/robot_viewer/displays/urdf.ts';

// api: of the robot's server, a display's this.api; the shown panel's if not
// given, as the plugins of before call them
export function loadRobot(
  urdf: string,
  onProgress: (loaded: number, total: number) => void,
  onMesh: () => void,
  api: TargetApi = shownApi(),
): LoadedRobot {
  return loadRobotOf(urdf, onProgress, onMesh, api);
}

export function loadMeshResource(url: string, material: Material, api: TargetApi = shownApi()): Promise<Object3D> {
  return loadMeshResourceOf(url, material, api);
}

export function resourceUrl(url: string, api: TargetApi = shownApi()): string {
  return resourceUrlOf(url, api);
}

// What this Tassello's viewer has, for a plugin built for several: tools,
// its toolbar's slots (ViewerView's tools and viewTools); follow, a display's
// context.follow
export const viewerFeatures = { tools: true, follow: true } as const;
