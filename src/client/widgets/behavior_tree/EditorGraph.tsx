// The behavior tree editor's graph: a BehaviorTree's nodes under the tree
// itself, what is wrong with them marked. Click a node to edit it, double
// click a subtree to open its tree, drag a node to move it (with its
// children): into a node, or beside one. The palette's nodes are dragged in
// the same way (dragNew), and dropped off the nodes go by the nearest one
// that takes them. Pan, zoom and pinch as in the inspector.

import { memo, useEffect, useImperativeHandle, type Ref } from 'react';

import { TreeIcon } from '../../icons.tsx';
import { Links, nodeTextWidth } from './BehaviorTreeGraph.tsx';
import { useEditorFocus, useEditorGraph, type EditorCard, type EditorGraphProps } from './editor_graph.ts';
import type { DropTarget, GraphNode } from './editor_model.ts';
import { usePanZoom, type Point } from './pan_zoom.ts';
import { KindIcon, kindLabel } from './parts.tsx';

export interface EditorGraphHandle {
  // Shows where a node of the palette dragged at the point of the page would
  // go, and returns it (null: nowhere); a null point ends the drag
  dragNew: (client: Point | null) => DropTarget | null;
  // Double clicked on the properties, which came over the node clicked
  tapAgain: () => void;
}

interface CardProps extends EditorCard {
  node: GraphNode;
  showPorts: boolean;
  vertical: boolean;
}

const Card = memo(function Card({ index, node, box, selected, showPorts, vertical, folded, dropInto, dragged }: CardProps) {
  const tree = node.kind === null;
  const ports = showPorts ? Object.entries(node.ports) : [];
  const label = tree ? 'BehaviorTree' : node.type;
  const name = tree ? node.name || 'Unnamed' : node.name !== node.type ? node.name : '';
  const title = [
    tree ? `The tree ${node.name}` : `${kindLabel(node)}: ${node.type}${name ? ` “${name}”` : ''}`,
    node.from === null && 'Not in the node libraries',
    ...node.problems,
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <div
      data-node={index}
      className={`bt-node bte-node${tree ? ' tree' : ''}${selected ? ' selected' : ''}${node.problems.length > 0 ? ' problem' : ''}${
        node.from === null ? ' unknown' : ''
      }${dropInto ? ' drop-into' : ''}${dragged ? ' dragged' : ''}`}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      title={title}
    >
      <div className="bt-node-head">
        {tree ? <TreeIcon className="bt-kind" width={14} height={14} /> : <KindIcon node={node} />}
        <div className="bt-node-labels">
          <span className="bt-node-type">{label}</span>
          {name && <span className="bt-node-name">{name}</span>}
        </div>
        {node.problems.length > 0 && (
          <span className="bte-problem" aria-label={node.problems.join('. ')}>
            !
          </span>
        )}
      </div>
      {ports.length > 0 && (
        <dl className="bt-node-ports">
          {ports.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd className={/^\{.*\}$/.test(value) ? 'entry' : undefined}>{value || '—'}</dd>
            </div>
          ))}
        </dl>
      )}
      {folded >= 0 && (
        <span
          data-fold={index}
          className={`bt-fold${vertical ? '' : ' side'}`}
          title={folded === 0 ? 'Fold its children away' : 'Show its children'}
        >
          {folded === 0 ? '−' : `+${folded}`}
        </span>
      )}
    </div>
  );
});

// What is under the pointer: a node, or its fold's mark
function touchedIn(target: Element): { node: number; fold: boolean } | null {
  const mark = target.closest('[data-fold]');
  const card = target.closest('[data-node]');
  if (mark) {
    return { node: Number(mark.getAttribute('data-fold')), fold: true };
  }
  return card && { node: Number(card.getAttribute('data-node')), fold: false };
}

export function EditorGraph({ ref, ...props }: EditorGraphProps & { ref?: Ref<EditorGraphHandle> }) {
  const { graph, version, direction, showPorts, covered } = props;
  const vertical = direction === 'vertical';
  const { nodes } = graph;
  const shown = useEditorGraph(props, nodeTextWidth);
  const { layout, slot, bar, ghost, dragging } = shown;

  const view = usePanZoom({
    layout,
    root: 0,
    vertical,
    covered,
    version,
    onTap: (target, at) => shown.tap(view.graph, touchedIn(target), at),
    onPan: () => {},
    onDragStart: (target) => shown.startDrag(touchedIn(target)?.node ?? null),
    onDragMove: shown.dragTo,
    onDragEnd: shown.drop,
  });
  useEditorFocus(view.graph, shown, props);

  useImperativeHandle(ref, () => ({
    dragNew: (client) => shown.dragNew(client && view.toLayout(client), client !== null),
    tapAgain: shown.tapAgain,
  }));

  useEffect(() => {
    if (!dragging) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        view.graph.cancelDrag();
        shown.drop(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dragging, view.graph]);

  return (
    <div ref={view.viewportRef} className={`bt-graph bte-graph${dragging ? ' dragging' : ''}`} {...view.handlers}>
      <div ref={view.layerRef} className="bt-layer" style={{ width: layout.width, height: layout.height }}>
        <Links links={shown.links} running="" width={layout.width} height={layout.height} />
        {slot && (
          <div className={`bte-slot${shown.dropIntoSlot ? ' drop-into' : ''}`} style={{ left: slot.x, top: slot.y, width: slot.width, height: slot.height }}>
            Add a node from the palette
          </div>
        )}
        {shown.cards.map((card) => (
          <Card key={nodes[card.index].key} {...card} node={nodes[card.index]} showPorts={showPorts} vertical={vertical} />
        ))}
        {bar && <div className="bte-drop-bar" style={{ left: bar.x, top: bar.y, width: bar.width, height: bar.height }} />}
        {ghost && (
          <div
            className={`bt-node bte-ghost${ghost.goes ? '' : ' nowhere'}`}
            style={{ left: ghost.box.x, top: ghost.box.y, width: ghost.box.width, height: ghost.box.height }}
          >
            <div className="bt-node-head">
              <KindIcon node={nodes[ghost.index]} />
              <div className="bt-node-labels">
                <span className="bt-node-type">{nodes[ghost.index].type}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
