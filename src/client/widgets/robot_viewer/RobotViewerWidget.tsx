// The robot in 3D, or from above in 2D, as RViz shows it: displays drawn in a
// fixed frame, each a kind of thing (the robot model, TF, a map, a laser scan,
// a point cloud, or a plugin's), with its own properties, in a list edited in
// the side panel. Drag to orbit (pan in 2D), right drag (two fingers) to pan,
// scroll (pinch) to zoom. It opens fitting the robot, at its zoom and pan,
// saved with the panel: chosen in edit mode by scrolling on it, and dragging
// it with the right button.
//
// It replaces the Robot Model widget, whose type it keeps: the panels' robot
// models open as viewers of the robot model, its frames as a TF display.
//
// three.js is large: its code (RobotViewerView.tsx, the displays' classes) is
// only fetched when a panel shows a viewer.

import { lazy, Suspense } from 'react';

import { defineWidget, type WidgetProps } from '../types.ts';
import { robotViewer, type RobotViewerConfig } from './robot_viewer.ts';

const RobotViewerView = lazy(() => import('./RobotViewerView.tsx'));

function RobotViewerWidget(props: WidgetProps<RobotViewerConfig>) {
  return (
    <Suspense fallback={<div className="widget-message">Loading the 3D view…</div>}>
      <RobotViewerView {...props} />
    </Suspense>
  );
}

export const robotViewerWidget = defineWidget<RobotViewerConfig>({ ...robotViewer, component: RobotViewerWidget });
