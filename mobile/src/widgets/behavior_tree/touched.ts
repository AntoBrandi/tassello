// What a finger touches in a behavior tree's graph

import type { Point } from '../../../../src/client/widgets/affine.ts';
import type { Box } from '../../../../src/client/widgets/behavior_tree/layout.ts';

// Around the middle of a fold's mark, on the screen: past its node, and on it
const REACH = 24;
const MARK = 10;

export interface Touched {
  node: number;
  // Its mark, which folds its children away
  fold: boolean;
}

// What is under a point of the layout: a fold's mark (under its node, or beside
// it left to right) goes first, small as it is
export function touchedAt(
  boxes: ReadonlyMap<number, Box>,
  folds: (node: number) => boolean,
  { x, y }: Point,
  zoom: number,
  vertical: boolean,
): Touched | null {
  let nearest: { node: number; distance: number } | null = null;
  let on: number | null = null;
  for (const [node, box] of boxes) {
    if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) {
      on = node;
    }
    if (folds(node)) {
      const [markX, markY] = vertical ? [box.x + box.width / 2, box.y + box.height] : [box.x + box.width, box.y + box.height / 2];
      const distance = Math.hypot(x - markX, y - markY) * zoom;
      // On its node, no further than the mark: the rest is the node's
      const reach = on === node ? Math.min(MARK, (vertical ? box.height : box.width) * zoom * 0.25) : REACH;
      if (distance < reach && (!nearest || distance < nearest.distance)) {
        nearest = { node, distance };
      }
    }
  }
  return nearest ? { node: nearest.node, fold: true } : on === null ? null : { node: on, fold: false };
}
