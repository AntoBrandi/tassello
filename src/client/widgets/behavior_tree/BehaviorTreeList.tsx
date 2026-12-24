// The tree as a list: a node per row, under its parent, with its status in
// words and its counts. For narrow widgets and phones, and for the trees
// known only by their log.

import { memo, useEffect, useMemo, useRef } from 'react';

import type { BtNode, BtNodeState } from '../../../shared/protocol.ts';
import { activeNodes, listRows, rowStatus, shownAs, tonesOf, type ListRow, type Model } from './model.ts';
import { KindIcon, kindLabel } from './parts.tsx';
import { useFollowed } from './tree_graph.ts';

interface RowProps extends ListRow {
  node: BtNode;
  depth: number;
  state: BtNodeState | undefined;
  selected: boolean;
  // For the running ones' durations; 0 for the others, which do not tick
  now: number;
  onSelect: (node: number) => void;
  onFold: (node: number) => void;
}

const Row = memo(function Row({ index, node, depth, state, selected, folded, now, onSelect, onFold }: RowProps) {
  const { tone, result } = tonesOf(state);
  return (
    <li className={`bt-row ${tone}${result ? ` was-${result}` : ''}${selected ? ' selected' : ''}`} data-row={index}>
      <span className="bt-row-indent" style={{ width: depth * 14 }} />
      {folded >= 0 ? (
        <button
          type="button"
          className="bt-row-fold"
          aria-expanded={folded === 0}
          aria-label={folded === 0 ? `Fold ${node.name}` : `Unfold ${node.name}`}
          title={folded === 0 ? undefined : `${folded} nodes folded away`}
          onClick={() => onFold(index)}
        >
          <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
            <path d="m9 6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        </button>
      ) : (
        <span className="bt-row-fold" />
      )}
      <button type="button" className="bt-row-main" title={`${kindLabel(node)}: ${node.type}`} onClick={() => onSelect(index)}>
        <span className="bt-dot" aria-hidden="true" />
        <KindIcon node={node} />
        <span className="bt-row-labels">
          <span className="bt-row-type">{node.type}</span>
          {node.name !== node.type && <span className="bt-row-name">{node.name}</span>}
        </span>
        <span className="bt-row-status">
          {rowStatus(state, now)}
          {state && state.successes + state.failures > 0 && (
            <span className="bt-row-counts">
              <span className="success">✓{state.successes}</span> <span className="failure">✗{state.failures}</span>
            </span>
          )}
        </span>
      </button>
    </li>
  );
});

export interface ListProps {
  model: Model;
  folded: ReadonlySet<number>;
  selected: number | null;
  follow: boolean;
  now: number;
  onSelect: (node: number) => void;
  onFold: (node: number) => void;
}

export function BehaviorTreeList({ model, folded, selected, follow, now, onSelect, onFold }: ListProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const { nodes, treeSize, children, depths, states } = model;
  const rows = useMemo(() => listRows({ nodes, treeSize, children }, folded), [nodes, treeSize, children, folded]);
  // The running node at the end of the branch, scrolled to
  const followed = useFollowed(activeNodes(model, (node) => shownAs(model, folded, node)).join(','));
  // The list only: scrollIntoView would scroll the board to the widget too
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-row="${followed.split(',')[0]}"]`);
    if (!follow || !list || !row) {
      return;
    }
    if (row.offsetTop < list.scrollTop) {
      list.scrollTop = row.offsetTop;
    } else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  }, [follow, followed]);

  const render = ({ index, folded: hidden }: ListRow) => (
    <Row
      key={index}
      index={index}
      node={nodes[index]}
      depth={depths[index]}
      state={states[index]}
      selected={selected === index}
      folded={hidden}
      now={states[index]?.status === 'RUNNING' ? now : 0}
      onSelect={onSelect}
      onFold={onFold}
    />
  );
  const tree = rows.filter((row) => row.index < treeSize);
  const others = rows.filter((row) => row.index >= treeSize);
  return (
    <div ref={listRef} className="bt-list">
      {tree.length > 0 && <ul>{tree.map(render)}</ul>}
      {others.length > 0 && (
        <>
          {treeSize > 0 && <h3 className="bt-list-heading">Not in the tree file</h3>}
          <ul>{others.map(render)}</ul>
        </>
      )}
    </div>
  );
}
