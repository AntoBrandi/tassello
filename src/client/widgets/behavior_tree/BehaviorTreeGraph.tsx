// The tree as a graph: its nodes coloured by what they do now, the links to
// the running ones lit, so that the running branch shows from the root to the
// node at its end. Drag to pan, scroll or pinch to zoom (pan_zoom.ts), click
// a node for its details, click under a node to fold its children away.
//
// The view moves the layer of nodes as a whole: a node renders again only
// when its state changes.

import { memo, useEffect, useRef } from 'react';

import type { BtNode, BtNodeState } from '../../../shared/protocol.ts';
import type { Box, Link } from './layout.ts';
import { isEntry, statusLabel, tonesOf, type Tone } from './model.ts';
import { reducedMotion, usePanZoom } from './pan_zoom.ts';
import { KindIcon, kindLabel } from './parts.tsx';
import { useGraphFocus, useTreeGraph, type GraphNode, type GraphProps, type TextWidth } from './tree_graph.ts';

let measuring: CanvasRenderingContext2D | null = null;

function textWidth(text: string, font: string): number {
  measuring ??= document.createElement('canvas').getContext('2d');
  if (!measuring) {
    return text.length * 7;
  }
  measuring.font = font;
  return measuring.measureText(text).width;
}

const FONTS = { type: '650 12px', name: '11px', ports: '10.5px' };

// In the page's fonts, as the nodes' text (.bt-node in styles.css)
export const nodeTextWidth: TextWidth = (text, of) => {
  const font =
    of === 'ports'
      ? getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() || 'monospace'
      : getComputedStyle(document.body).fontFamily;
  return textWidth(text, `${FONTS[of]} ${font}`);
};

// A ring for every change, in the colour of what the node became (those of
// styles.css): the nodes that change all the time ripple all the time
const RING: Record<Tone, string> = {
  running: '240 160 32',
  success: '47 191 113',
  failure: '240 82 82',
  skipped: '139 149 167',
  idle: '139 149 167',
};

interface NodeCardProps extends GraphNode {
  node: BtNode;
  box: Box;
  state: BtNodeState | undefined;
  selected: boolean;
  showPorts: boolean;
  vertical: boolean;
}

const NodeCard = memo(function NodeCard({
  index,
  node,
  box,
  state,
  selected,
  showPorts,
  vertical,
  folded,
  foldedRunning,
}: NodeCardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const changes = state?.changes ?? 0;
  const seen = useRef(changes);
  const { tone, result } = tonesOf(state);
  // Even a change undone before the update came: a condition ticked
  useEffect(() => {
    if (changes !== seen.current) {
      seen.current = changes;
      if (!reducedMotion()) {
        const color = RING[result ?? tone];
        ref.current?.animate?.(
          [{ boxShadow: `0 0 0 0 rgb(${color} / 60%)` }, { boxShadow: `0 0 0 8px rgb(${color} / 0%)` }],
          { duration: 500, easing: 'ease-out' },
        );
      }
    }
  }, [changes, tone, result]);
  const ports = showPorts ? Object.entries(node.ports) : [];
  const title = `${kindLabel(node)}: ${node.type}${node.name === node.type ? '' : ` “${node.name}”`}${
    state?.status ? ` · ${statusLabel(state.status)}` : ''
  }`;
  return (
    <div
      ref={ref}
      data-node={index}
      className={`bt-node ${tone}${result ? ` was-${result}` : ''}${selected ? ' selected' : ''}`}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      title={title}
    >
      <div className="bt-node-head">
        <KindIcon node={node} />
        <div className="bt-node-labels">
          <span className="bt-node-type">{node.type}</span>
          {node.name !== node.type && <span className="bt-node-name">{node.name}</span>}
        </div>
      </div>
      {ports.length > 0 && (
        <dl className="bt-node-ports">
          {ports.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd className={isEntry(value) ? 'entry' : undefined}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {folded >= 0 && (
        <span
          data-fold={index}
          className={`bt-fold${vertical ? '' : ' side'}${foldedRunning ? ' running' : ''}`}
          title={folded === 0 ? 'Fold its children away' : 'Show its children'}
        >
          {folded === 0 ? '−' : `+${folded}`}
        </span>
      )}
    </div>
  );
});

// The links, those to running nodes last: on top
export const Links = memo(function Links({ links, running, width, height }: { links: Link[]; running: string; width: number; height: number }) {
  const lit = new Set(running ? running.split(',').map(Number) : []);
  const ordered = [...links.filter((link) => !lit.has(link.child)), ...links.filter((link) => lit.has(link.child))];
  return (
    <svg className="bt-links" width={width} height={height} aria-hidden="true">
      {ordered.map((link) => (
        <path key={link.child} d={link.d} className={lit.has(link.child) ? 'running' : undefined} />
      ))}
    </svg>
  );
});

export function BehaviorTreeGraph(props: GraphProps) {
  const { model, direction, showPorts, selected, covered, onSelect, onFold, onPan } = props;
  const vertical = direction === 'vertical';
  const tree = useTreeGraph(props, nodeTextWidth);
  const { layout } = tree;

  // Tapped: the fold toggle, a node, or nothing
  const onTap = (target: Element) => {
    const toggle = target.closest('[data-fold]');
    const card = target.closest('[data-node]');
    if (toggle) {
      const node = Number(toggle.getAttribute('data-fold'));
      graph.keepInPlace(node);
      onFold(node);
    } else {
      onSelect(card ? Number(card.getAttribute('data-node')) : null);
    }
  };
  const { graph, viewportRef, layerRef, handlers } = usePanZoom({
    layout,
    root: tree.root,
    vertical,
    covered,
    version: model.version,
    onTap,
    onPan,
  });
  useGraphFocus(graph, tree, props);

  return (
    <div ref={viewportRef} className="bt-graph" {...handlers}>
      <div ref={layerRef} className="bt-layer" style={{ width: layout.width, height: layout.height }}>
        <Links links={layout.links} running={tree.running} width={layout.width} height={layout.height} />
        {tree.nodes.map((each) => (
          <NodeCard
            key={each.index}
            {...each}
            node={model.nodes[each.index]}
            box={layout.boxes.get(each.index)!}
            state={model.states[each.index]}
            selected={selected === each.index}
            showPorts={showPorts}
            vertical={vertical}
          />
        ))}
      </div>
    </div>
  );
}
