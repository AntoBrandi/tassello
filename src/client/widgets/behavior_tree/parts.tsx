// What the views of the behavior tree inspector and editor share

import type { BtNode } from '../../../shared/protocol.ts';
import { kindIcon } from './kinds.ts';

export { kindLabel } from './kinds.ts';

// None for the nodes not in the tree file, whose kind is not known
export function KindIcon({ node, size = 14 }: { node: Pick<BtNode, 'kind' | 'type'>; size?: number }) {
  const Icon = kindIcon(node);
  return Icon && <Icon className="bt-kind" width={size} height={size} />;
}
