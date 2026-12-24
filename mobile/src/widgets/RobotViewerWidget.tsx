// The page's Robot Viewer (src/client/widgets/robot_viewer), drawn natively.
// The view and the fixed frame chosen are of this phone, not the panel's.

import { lazy, Suspense, useState } from 'react';

import { robotViewer, type RobotViewerConfig } from '../../../src/client/widgets/robot_viewer/robot_viewer.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Message } from '../panels/Reached.tsx';

// With three.js, only when one is shown
const ViewerView = lazy(() => import('../viewer.ts').then(({ viewer }) => ({ default: viewer.ViewerView })));

function RobotViewerWidget({ config }: WidgetProps<RobotViewerConfig>) {
  const [view, setView] = useState(config.view);
  const [fixedFrame, setFixedFrame] = useState(config.fixedFrame);
  return (
    <Suspense fallback={<Message text="Loading the 3D view…" />}>
      <ViewerView
        fixedFrame={fixedFrame}
        view={view}
        displays={config.displays}
        onViewChange={setView}
        onFixedFrameChange={setFixedFrame}
        zoom={config.zoom}
        pan={{ x: config.panX, y: config.panY }}
        emptyMessage="No displays: add some on the robot’s page"
      />
    </Suspense>
  );
}

export const robotViewerWidget = defineWidget<RobotViewerConfig>({ ...robotViewer, component: RobotViewerWidget });
