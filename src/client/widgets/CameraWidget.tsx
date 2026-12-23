// The Camera widget (camera.ts): its images, on the page

import { useRef } from 'react';

import { CameraIcon } from '../icons.tsx';
import { camera, useCamera, type CameraConfig } from './camera.ts';
import { useCanvasSurface } from './surface.ts';
import { defineWidget, type WidgetProps } from './types.ts';

function CameraWidget({ config }: WidgetProps<CameraConfig>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { overlay, info } = useCamera(config, useCanvasSurface(canvas));
  return (
    <div className="camera">
      <canvas ref={canvas} className={overlay && info ? 'dimmed' : undefined} />
      {overlay && (
        <div className={`camera-overlay${overlay.error ? ' error' : ''}`}>
          <CameraIcon width={28} height={28} />
          <span>{overlay.text}</span>
        </div>
      )}
      {config.showInfo && info && !overlay && <div className="camera-info">{info}</div>}
    </div>
  );
}

export const cameraWidget = defineWidget<CameraConfig>({ ...camera, component: CameraWidget });
