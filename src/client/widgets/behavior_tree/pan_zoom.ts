// The view of a behavior tree's graph (graph_view.ts) on the page: from its
// pointers and the wheel, to a CSS transform of the layer of nodes, set
// without React.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type PointerEvent } from 'react';

import type { Point } from '../affine.ts';
import { GraphView, useGraphView, type GraphViewOptions, type View } from './graph_view.ts';

export type { Point } from '../affine.ts';

const GRID_PX = 24;
// The toolbar is at the top
const TOP_MARGIN = 54;
const MIN_FIRST_ZOOM = 0.55;

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export type PanZoomOptions = Omit<GraphViewOptions<Element>, 'top' | 'minFirstZoom' | 'reducedMotion'>;

export function usePanZoom(options: PanZoomOptions) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const graph = useMemo(
    () =>
      new GraphView<Element>(({ x, y, k }: View) => {
        const layer = layerRef.current;
        const viewport = viewportRef.current;
        if (!layer || !viewport) {
          return;
        }
        layer.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
        let grid = GRID_PX * k;
        while (grid < 12) {
          grid *= 2;
        }
        viewport.style.backgroundSize = `${grid}px ${grid}px`;
        viewport.style.backgroundPosition = `${x}px ${y}px`;
      }),
    [],
  );
  // Before its first view, which needs it
  useLayoutEffect(() => {
    graph.width = viewportRef.current?.clientWidth ?? 0;
    graph.height = viewportRef.current?.clientHeight ?? 0;
  }, [graph]);
  useGraphView(graph, { ...options, top: TOP_MARGIN, minFirstZoom: MIN_FIRST_ZOOM, reducedMotion });

  const local = useCallback(({ x, y }: Point): Point => {
    const { left, top } = viewportRef.current!.getBoundingClientRect();
    return { x: x - left, y: y - top };
  }, []);
  const at = (event: PointerEvent) => local({ x: event.clientX, y: event.clientY });

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const observer = new ResizeObserver(() => graph.resize(viewport.clientWidth, viewport.clientHeight));
    observer.observe(viewport);
    // Not React's onWheel, which is passive: the page would scroll
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      graph.zoomAt(local({ x: event.clientX, y: event.clientY }), Math.exp(-event.deltaY * 0.0015));
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      viewport.removeEventListener('wheel', onWheel);
    };
  }, [graph, local]);

  const lift = (event: PointerEvent) => graph.lift(event.pointerId, event.type !== 'pointerup');
  return {
    graph,
    viewportRef,
    layerRef,
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        if (event.pointerType !== 'mouse' || event.button === 0) {
          event.currentTarget.setPointerCapture(event.pointerId);
          graph.press(event.pointerId, at(event), event.target as Element);
        }
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>) => graph.move(event.pointerId, at(event)),
      onPointerUp: lift,
      onPointerCancel: lift,
    },
    // Of the layout, under a point of the page; null if outside the view
    toLayout: useCallback((client: Point) => (viewportRef.current ? graph.toLayout(local(client)) : null), [graph, local]),
  };
}
