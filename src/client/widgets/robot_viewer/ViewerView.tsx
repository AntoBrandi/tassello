// A viewer of displays, as the Robot Viewer widget shows one, for any widget:
// the view, its toolbar (Reset, and if asked for 3D or 2D and the fixed
// frame), what it waits for, and its displays' notes. Its home view (where
// it opens, and Reset goes back to) fits what the displays focus on, at a
// zoom and a pan, which scrolling and right-dragging on it choose if asked,
// e.g. while the panel is edited. The Robot Viewer is one
// with its widget's config; a plugin embeds one with displays of its choosing
// (Tassello's, its own), e.g. a map and the paths built on it:
//
//   const ViewerView = lazy(() => import('tassello/viewer').then((m) => ({ default: m.ViewerView })));
//   <ViewerView fixedFrame="map" view="2d" displays={[
//     { id: 'map', type: 'grid-display', name: 'Map', enabled: true, config: { topic: '/map' } },
//   ]} />
//
// Imported lazily, as above: tassello/viewer brings three.js, fetched only when
// a viewer is shown. It reaches what the widget it is in reaches.

import { useEffect, useMemo, useRef, useState } from 'react';

import { CubeIcon, FitIcon } from '../../icons.tsx';
import { useApi, useConnection } from '../../target.tsx';
import { displayDefinition, resolveConfig } from '../registry.ts';
import { clampPan, clampZoom, roundPan, roundZoom, wheelZoom, type ViewPan } from './model.ts';
import { PageScreen } from './page_screen.ts';
import { frameOptions, viewerWords, type ViewerViewProps } from './view_state.ts';
import { Viewer, type ViewerDisplay, type ViewerState } from './Viewer.ts';

// A scroll ends when the wheel has been still this long, in ms: its zoom is
// told then, once, not at each notch
const ZOOM_SETTLE_MS = 400;

export function ViewerView({
  fixedFrame,
  view,
  displays,
  onViewChange,
  onFixedFrameChange,
  zoom = 1,
  onZoomChange,
  pan,
  onPanChange,
  disabled = false,
  emptyMessage = 'No displays',
  children,
  tools,
  viewTools,
}: ViewerViewProps) {
  const connection = useConnection();
  const api = useApi();
  const containerRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [state, setState] = useState<ViewerState | null>(null);
  // The zoom given, and the one shown while a scroll chooses another
  const zoomRef = useRef(clampZoom(zoom));
  const zoomChangeRef = useRef(onZoomChange);
  const [shownZoom, setShownZoom] = useState(clampZoom(zoom));
  const choosingZoom = !!onZoomChange;
  // The pan given, and the one shown while a drag chooses another
  const panX = clampPan(pan?.x ?? 0);
  const panY = clampPan(pan?.y ?? 0);
  const panRef = useRef<ViewPan>({ x: panX, y: panY });
  const panChangeRef = useRef(onPanChange);
  const [shownPan, setShownPan] = useState<ViewPan>({ x: panX, y: panY });
  const choosingPan = !!onPanChange;
  const choosing = choosingZoom || choosingPan;
  // Gone: a scroll's zoom is not told then, e.g. the widget removed. Before
  // the zoom's effect below, whose cleanup tells it: cleaned up first.
  const unmounted = useRef(false);
  useEffect(
    () => () => {
      unmounted.current = true;
    },
    [],
  );

  // The connection and the API are the same while it is mounted: another
  // target mounts it anew (TargetProvider)
  useEffect(() => {
    const created = new Viewer(new PageScreen(containerRef.current!), connection, api, setState);
    viewer.current = created;
    return () => {
      created.dispose();
      viewer.current = null;
    };
  }, [connection, api]);

  useEffect(() => viewer.current?.setView(view), [view]);
  useEffect(() => viewer.current?.setFixedFrame(fixedFrame), [fixedFrame]);
  useEffect(() => {
    zoomRef.current = clampZoom(zoom);
    setShownZoom(zoomRef.current);
    viewer.current?.setZoom(zoomRef.current);
  }, [zoom]);
  useEffect(() => {
    panRef.current = { x: panX, y: panY };
    setShownPan(panRef.current);
    viewer.current?.setPan(panRef.current);
  }, [panX, panY]);
  useEffect(() => {
    zoomChangeRef.current = onZoomChange;
    panChangeRef.current = onPanChange;
  });

  // Choosing the zoom: the view at its home, the wheel's on the surface over
  // it. A press goes through it, to what is under the view: e.g. the edited
  // panel's widget, dragged.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!choosingZoom || !surface) {
      return;
    }
    let chosen = zoomRef.current;
    let settle: ReturnType<typeof setTimeout> | null = null;
    // Whom to tell: the one when the scroll began, even if gone since, e.g.
    // edit mode left within the scroll
    let tell: ((zoom: number) => void) | undefined;
    const end = () => {
      if (settle === null) {
        return;
      }
      clearTimeout(settle);
      settle = null;
      const value = roundZoom(chosen);
      if (value !== zoomRef.current && !unmounted.current) {
        zoomRef.current = value;
        tell?.(value);
      }
    };
    const onWheel = (event: WheelEvent) => {
      // Not the board's scroll, nor the page's zoom (a pinch is Ctrl+wheel)
      event.preventDefault();
      if (settle === null) {
        chosen = zoomRef.current;
        tell = zoomChangeRef.current;
      } else {
        clearTimeout(settle);
      }
      chosen = wheelZoom(chosen, event.deltaY, event.deltaMode, event.ctrlKey);
      viewer.current?.setZoom(chosen);
      setShownZoom(chosen);
      settle = setTimeout(end, ZOOM_SETTLE_MS);
    };
    surface.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      surface.removeEventListener('wheel', onWheel);
      end();
    };
  }, [choosingZoom]);

  // Choosing the pan: the view at its home, a right (or middle) drag on the
  // surface over it moves it. A left press goes through, as for the zoom.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!choosingPan || !surface) {
      return;
    }
    let drag: { pointerId: number; x: number; y: number; chosen: ViewPan; tell?: (pan: ViewPan) => void } | null =
      null;
    const end = (event?: PointerEvent) => {
      if (!drag || (event && event.pointerId !== drag.pointerId)) {
        return;
      }
      const { chosen, tell } = drag;
      drag = null;
      const value = { x: roundPan(chosen.x), y: roundPan(chosen.y) };
      if ((value.x !== panRef.current.x || value.y !== panRef.current.y) && !unmounted.current) {
        panRef.current = value;
        tell?.(value);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 1 && event.button !== 2) {
        return;
      }
      // Not the widget's drag, nor the middle button's scroll
      event.preventDefault();
      event.stopPropagation();
      if (drag) {
        return;
      }
      surface.setPointerCapture(event.pointerId);
      drag = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        chosen: panRef.current,
        // Whom to tell: the one when the drag began, as for the zoom
        tell: panChangeRef.current,
      };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId || !viewer.current) {
        return;
      }
      drag.chosen = viewer.current.dragPan(drag.chosen, event.clientX - drag.x, event.clientY - drag.y);
      drag.x = event.clientX;
      drag.y = event.clientY;
      viewer.current.setPan(drag.chosen);
      setShownPan(drag.chosen);
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    // The middle button's autoscroll comes of its mousedown
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 1) {
        event.preventDefault();
      }
    };
    surface.addEventListener('pointerdown', onPointerDown);
    surface.addEventListener('mousedown', onMouseDown);
    surface.addEventListener('pointermove', onPointerMove);
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
    surface.addEventListener('contextmenu', onContextMenu);
    return () => {
      surface.removeEventListener('pointerdown', onPointerDown);
      surface.removeEventListener('mousedown', onMouseDown);
      surface.removeEventListener('pointermove', onPointerMove);
      surface.removeEventListener('pointerup', end);
      surface.removeEventListener('pointercancel', end);
      surface.removeEventListener('contextmenu', onContextMenu);
      end();
    };
  }, [choosingPan]);

  // Choosing the home view: the view kept at it
  useEffect(() => {
    if (choosing) {
      viewer.current?.resetView();
    }
  }, [choosing]);

  const resolved = useMemo<ViewerDisplay[]>(
    () =>
      displays.map((instance) => {
        const definition = displayDefinition(instance.type);
        return { instance, definition, config: definition ? resolveConfig(definition, instance.config) : {} };
      }),
    [displays],
  );
  useEffect(() => viewer.current?.setDisplays(resolved), [resolved]);

  const { problem, info, notes } = viewerWords(state, emptyMessage);

  return (
    <div className="robot-model">
      <div ref={containerRef} className="robot-canvas" />
      {problem && (
        <div className={`robot-overlay ${problem.level}`}>
          <CubeIcon width={28} height={28} />
          <span>{problem.message}</span>
        </div>
      )}
      <div className="overlay-toolbar robot-toolbar">
        {tools && (
          <>
            {tools}
            <span className="overlay-separator" />
          </>
        )}
        <button
          type="button"
          className="overlay-button"
          title="Reset the view"
          aria-label="Reset the view"
          onClick={() => viewer.current?.resetView()}
        >
          <FitIcon width={17} height={17} />
        </button>
        {viewTools}
        {onViewChange && (
          <>
            <span className="overlay-separator" />
            <div className="robot-view-switch" role="group" aria-label="View">
              {(['3d', '2d'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="overlay-button robot-view-button"
                  aria-pressed={view === mode}
                  title={mode === '3d' ? '3D: drag to orbit' : '2D, from above: drag to pan'}
                  disabled={disabled}
                  onClick={() => onViewChange(mode)}
                >
                  {mode.toUpperCase()}
                </button>
              ))}
            </div>
          </>
        )}
        {onFixedFrameChange && (
          <>
            <span className="overlay-separator" />
            <select
              className="robot-frame-select"
              aria-label="Fixed frame"
              title={`Fixed frame: ${state?.fixedFrame || 'none'}`}
              value={fixedFrame}
              disabled={disabled}
              onChange={(e) => onFixedFrameChange(e.target.value)}
            >
              {frameOptions(state, fixedFrame).map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      {info.length > 0 && (
        <div className="robot-loading">
          {info.map((note) => (
            <div key={note.text}>{note.text}</div>
          ))}
        </div>
      )}
      <div className="robot-notes">
        {notes.map((note, i) => (
          <span key={`${i} ${note.text}`} className={note.tone === 'accent' ? 'robot-motion' : 'robot-note'}>
            {note.text}
          </span>
        ))}
        {choosing && (
          <span className="robot-zoom-chip">
            {homeChip(
              roundZoom(shownZoom),
              { x: roundPan(shownPan.x), y: roundPan(shownPan.y) },
              choosingZoom,
              choosingPan,
            )}
          </span>
        )}
      </div>
      {children}
      {choosing && <div ref={surfaceRef} className="robot-zoom-surface" />}
    </div>
  );
}

// What the home view is, and how to choose it: e.g. "Zoom ×1.5 · Pan 2, -0.5 m
// · scroll to zoom, right-drag to pan"
function homeChip(zoom: number, pan: ViewPan, choosingZoom: boolean, choosingPan: boolean): string {
  const parts = [`Zoom ×${zoom}`];
  if (pan.x !== 0 || pan.y !== 0) {
    parts.push(`Pan ${Number(pan.x.toFixed(2))}, ${Number(pan.y.toFixed(2))} m`);
  }
  const how = [choosingZoom && 'scroll to zoom', choosingPan && 'right-drag to pan'].filter(Boolean);
  return `${parts.join(' · ')} · ${how.join(', ')}`;
}
