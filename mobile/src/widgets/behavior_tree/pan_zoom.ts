// The view of a behavior tree's graph (src/client/widgets/behavior_tree/
// graph_view.ts) under fingers: they move the layer of nodes, on the phone's
// side, without React

import { useCallback, useMemo, useRef } from 'react';
import { Animated, type LayoutChangeEvent } from 'react-native';

import { GraphView, useGraphView, type GraphViewOptions } from '../../../../src/client/widgets/behavior_tree/graph_view.ts';
import { reducedMotion } from '../../motion.ts';
import { usePointers } from '../../pointers.ts';
import { touchedAt, type Touched } from './touched.ts';

// The first view is no smaller: phones are held close, but text is read
const MIN_FIRST_ZOOM = 0.75;
const TOP_MARGIN = 16;

export interface PanZoomOptions
  extends Omit<GraphViewOptions<Touched | null>, 'top' | 'minFirstZoom' | 'reducedMotion' | 'covered'> {
  // Whether a node has a fold's mark
  folds: (node: number) => boolean;
}

export function usePanZoom(options: PanZoomOptions) {
  const [x, y, k] = useRef([new Animated.Value(0), new Animated.Value(0), new Animated.Value(1)]).current;
  const graph = useMemo(
    () =>
      new GraphView<Touched | null>((view) => {
        x.setValue(view.x);
        y.setValue(view.y);
        k.setValue(view.k);
      }),
    [x, y, k],
  );
  useGraphView(graph, { ...options, top: TOP_MARGIN, minFirstZoom: MIN_FIRST_ZOOM, covered: 0, reducedMotion });

  const latest = useRef(options);
  latest.current = options;
  const gesture = usePointers({
    down: (id, point) => {
      const { layout, folds, vertical } = latest.current;
      const at = graph.toLayout(point);
      graph.press(id, point, at && graph.view ? touchedAt(layout.boxes, folds, at, graph.view.k, vertical) : null);
    },
    move: (id, point) => graph.move(id, point),
    up: (id, cancelled) => graph.lift(id, cancelled),
  });
  return {
    graph,
    gesture,
    // Of the layer, scaled from its corner
    transform: [{ translateX: x }, { translateY: y }, { scale: k }],
    onLayout: useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => graph.resize(layout.width, layout.height), [graph]),
  };
}
