// The Navigation widget (navigation.ts): the map and its tools, on the page

import { useEffect, useRef, type ComponentType, type PointerEvent, type SVGProps } from 'react';

import { FitIcon, FlagIcon, LocateIcon, MapIcon, NavigationIcon } from '../../icons.tsx';
import { useCanvasSurface } from '../surface.ts';
import { defineWidget, type WidgetProps } from '../types.ts';
import { HINTS, navigation, useNavigation, type NavigationConfig } from './navigation.ts';
import type { Tool } from './scene.ts';

function NavigationWidget({ config, editing }: WidgetProps<NavigationConfig>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const map = useNavigation(config, useCanvasSurface(canvasRef));
  const { tool, zoomAt, dropTool } = map;

  const local = (event: MouseEvent | PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  // Not React's onWheel, which is passive: the page would scroll
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(local(event), Math.exp(-event.deltaY * 0.0015));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  useEffect(() => {
    if (!tool) {
      return;
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && dropTool();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool, dropTool]);

  const toolButton = (kind: Tool, label: string, Icon: ComponentType<SVGProps<SVGSVGElement>>) => (
    <button
      type="button"
      className="overlay-button"
      aria-pressed={tool === kind}
      title={label}
      aria-label={label}
      onClick={() => map.toggleTool(kind)}
    >
      <Icon width={17} height={17} />
    </button>
  );

  return (
    <div className="navigation">
      <canvas
        ref={canvasRef}
        className={tool ? 'placing' : undefined}
        onPointerDown={(event) => {
          if ((event.pointerType !== 'mouse' || event.button === 0) && map.pointerDown(event.pointerId, local(event))) {
            event.currentTarget.setPointerCapture(event.pointerId);
          }
        }}
        onPointerMove={(event) => map.pointerMove(event.pointerId, local(event))}
        onPointerUp={(event) => map.pointerUp(event.pointerId, false)}
        onPointerCancel={(event) => map.pointerUp(event.pointerId, true)}
      />
      {map.missing && (
        <div className={`nav-overlay${map.missing.error ? ' error' : ''}`}>
          <MapIcon width={28} height={28} />
          <span>{map.missing.text}</span>
        </div>
      )}
      <div className="overlay-toolbar">
        {toolButton('pose', 'Set the pose estimate', LocateIcon)}
        {toolButton('goal', 'Send a navigation goal', FlagIcon)}
        <span className="overlay-separator" />
        <button type="button" className="overlay-button" title="Fit the map" aria-label="Fit the map" onClick={map.fit}>
          <FitIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className="overlay-button"
          aria-pressed={map.follow}
          title="Follow the robot"
          aria-label="Follow the robot"
          disabled={!map.canFollow}
          onClick={map.toggleFollow}
        >
          <NavigationIcon width={17} height={17} />
        </button>
      </div>
      {tool && !editing && <div className="nav-hint">{HINTS[tool]}</div>}
      <div className="nav-status">
        {map.problems.map((problem) => (
          <div key={problem} className="nav-readout nav-note error">
            {problem}
          </div>
        ))}
        <div className={`nav-readout ${map.readout.state}`}>{map.readout.text}</div>
      </div>
    </div>
  );
}

export const navigationWidget = defineWidget<NavigationConfig>({ ...navigation, component: NavigationWidget });
