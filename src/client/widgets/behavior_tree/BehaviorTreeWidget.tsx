// The behavior tree inspector (behavior_tree.ts), drawn by the page

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { FileBrowser } from '../../editor/FileInput.tsx';
import {
  CloseIcon,
  FilmIcon,
  FitIcon,
  HistoryIcon,
  ListIcon,
  NavigationIcon,
  RecordIcon,
  TreeIcon,
} from '../../icons.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { behaviorTree, useBehaviorTree, type BehaviorTreeConfig } from './behavior_tree.ts';
import { BehaviorTreeGraph } from './BehaviorTreeGraph.tsx';
import { BehaviorTreeList } from './BehaviorTreeList.tsx';
import { clockTime, duration, isEntry, nodeDetails, nodeLabel, statusLabel, toneOf, type Model } from './model.ts';
import { KindIcon, kindLabel } from './parts.tsx';
import { PlaybackBar, RecordDialog } from './RecordPlayback.tsx';

// The details' (.bt-details), with their margins; on narrower widgets they
// cover the tree, which has no room to be beside them
const DETAILS_PX = 300 + 16;
const BESIDE_DETAILS_PX = 240;

function NodeDetails({
  model,
  index,
  now,
  onSelect,
  onClose,
}: {
  model: Model;
  index: number;
  now: number;
  onSelect: (node: number) => void;
  onClose: () => void;
}) {
  const { node, state, ancestors, since, ports, recent } = nodeDetails(model, index, now);
  return (
    <aside className="bt-details" aria-label={`${node.name}: details`}>
      <header className="bt-details-header">
        <KindIcon node={node} size={18} />
        <div className="bt-details-title">
          <strong>{node.type}</strong>
          <span>
            {node.name !== node.type ? `${node.name} · ` : ''}
            {kindLabel(node)}
          </span>
        </div>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <div className="bt-details-body">
        {ancestors.length > 0 && (
          <nav className="bt-path" aria-label="Its parents">
            {ancestors.map((ancestor) => (
              <button key={ancestor} type="button" onClick={() => onSelect(ancestor)}>
                {model.nodes[ancestor].name}
              </button>
            ))}
          </nav>
        )}
        <dl className="bt-facts">
          <dt>Status</dt>
          <dd>
            {state?.status ? <span className={`bt-pill ${toneOf(state.status)}`}>{statusLabel(state.status)}</span> : 'Unknown'}{' '}
            <span className="bt-muted">{since}</span>
          </dd>
          {state?.result && (
            <>
              <dt>Last result</dt>
              <dd>
                <span className={`bt-pill ${toneOf(state.result)}`}>{statusLabel(state.result)}</span>
              </dd>
            </>
          )}
          <dt>Seen</dt>
          <dd>
            {state?.changes ?? 0} transitions · <span className="success">{state?.successes ?? 0} successes</span> ·{' '}
            <span className="failure">{state?.failures ?? 0} failures</span>
          </dd>
        </dl>
        {ports.length > 0 && (
          <section>
            <h3>Ports</h3>
            <dl className="bt-ports">
              {ports.map(([key, value]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd className={isEntry(value) ? 'entry' : undefined}>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        <section>
          <h3>Latest transitions</h3>
          {recent.length > 0 ? (
            <ol className="bt-node-log">
              {recent.map((t) => (
                <li key={t.id}>
                  <time>{clockTime(t.time)}</time>
                  <span className={`bt-pill ${toneOf(t.from)}`}>{statusLabel(t.from)}</span>→
                  <span className={`bt-pill ${toneOf(t.to)}`}>{statusLabel(t.to)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="bt-muted">None seen</p>
          )}
        </section>
      </div>
    </aside>
  );
}

// The latest transitions of all the nodes, the newest at the bottom, followed
// unless scrolled up
function TransitionLog({ model, onSelect }: { model: Model; onSelect: (node: number) => void }) {
  const listRef = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && following.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [model.transitions]);
  return (
    <section className="bt-log" aria-label="Latest transitions">
      {model.transitions.length === 0 ? (
        <p className="bt-muted bt-log-empty">No transition yet</p>
      ) : (
        <ol
          ref={listRef}
          onScroll={(e) => {
            const list = e.currentTarget;
            following.current = list.scrollHeight - list.scrollTop - list.clientHeight < 8;
          }}
        >
          {model.transitions.map((t) => (
            <li key={t.id}>
              <button type="button" onClick={() => onSelect(t.node)}>
                <time>{clockTime(t.time)}</time>
                <span className="bt-log-node">{nodeLabel(model.nodes[t.node])}</span>
                <span className={`bt-pill ${toneOf(t.from)}`}>{statusLabel(t.from)}</span>→
                <span className={`bt-pill ${toneOf(t.to)}`}>{statusLabel(t.to)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function BehaviorTreeWidget({ config, editing }: WidgetProps<BehaviorTreeConfig>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const shown = useBehaviorTree(config, width);
  const { topic, model, view, hasTree, follow, setFollow, selected, select, clock, now, line, bag, playback, recording } = shown;
  const [showLog, setShowLog] = useState(false);
  const [recordDialog, setRecordDialog] = useState(false);
  const [choosingBag, setChoosingBag] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (selected === null) {
      return;
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && select(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, select]);

  const views = {
    model,
    folded: shown.folded,
    selected,
    follow,
    onSelect: select,
    onFold: shown.fold,
  };
  return (
    <div ref={rootRef} className="bt">
      {shown.banners.map((banner) => (
        <div key={banner.text} className={`bt-banner ${banner.tone}`} title={banner.title ?? banner.text}>
          {banner.text}
        </div>
      ))}
      <div className={`bt-main ${view}`}>
        {shown.message !== null ? (
          <div className="widget-message">{shown.message}</div>
        ) : view === 'graph' ? (
          <BehaviorTreeGraph
            {...views}
            direction={config.direction}
            showPorts={config.showPorts}
            focus={shown.focus}
            fitRequest={shown.fitRequest}
            covered={selected !== null && width - DETAILS_PX >= BESIDE_DETAILS_PX ? DETAILS_PX : 0}
            onPan={() => setFollow(false)}
          />
        ) : (
          <BehaviorTreeList {...views} now={clock} />
        )}
        <div className="overlay-toolbar">
          {view === 'graph' && (
            <button
              type="button"
              className="overlay-button"
              title="Fit the tree"
              aria-label="Fit the tree"
              onClick={shown.fit}
            >
              <FitIcon width={17} height={17} />
            </button>
          )}
          <button
            type="button"
            className="overlay-button"
            aria-pressed={follow}
            title="Follow the running nodes"
            aria-label="Follow the running nodes"
            onClick={() => setFollow(!follow)}
          >
            <NavigationIcon width={17} height={17} />
          </button>
          <span className="overlay-separator" />
          <button
            type="button"
            className="overlay-button"
            aria-pressed={view === 'graph'}
            title={hasTree ? 'As a graph' : 'As a graph: needs the tree’s file'}
            aria-label="As a graph"
            disabled={!hasTree}
            onClick={() => shown.setView('graph')}
          >
            <TreeIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            aria-pressed={view === 'list'}
            title="As a list"
            aria-label="As a list"
            onClick={() => shown.setView('list')}
          >
            <ListIcon width={17} height={17} />
          </button>
          <span className="overlay-separator" />
          <button
            type="button"
            className="overlay-button"
            aria-pressed={showLog}
            title="The latest transitions"
            aria-label="The latest transitions"
            onClick={() => setShowLog((on) => !on)}
          >
            <HistoryIcon width={17} height={17} />
          </button>
          <span className="overlay-separator" />
          {!bag && (
            <button
              type="button"
              className={`overlay-button${recording ? ' recording' : ''}`}
              aria-pressed={recording !== null}
              title={recording ? `Stop recording into ${recording.path}` : 'Record the log into a rosbag'}
              aria-label={recording ? 'Stop recording' : 'Record the log'}
              disabled={!topic || editing}
              onClick={() => (recording ? void shown.stopRecording() : setRecordDialog(true))}
            >
              <RecordIcon width={17} height={17} />
            </button>
          )}
          <button
            type="button"
            className="overlay-button"
            aria-pressed={bag !== null}
            title={bag ? `Back to the live log, from ${bag}` : 'Play a rosbag back'}
            aria-label={bag ? 'Back to the live log' : 'Play a rosbag back'}
            disabled={editing}
            onClick={() => (bag ? shown.play(null) : setChoosingBag(true))}
          >
            <FilmIcon width={17} height={17} />
          </button>
        </div>
        {selected !== null && (
          <NodeDetails model={model} index={selected} now={clock} onSelect={shown.show} onClose={() => select(null)} />
        )}
      </div>
      {showLog && <TransitionLog model={model} onSelect={shown.show} />}
      {bag && playback && <PlaybackBar playback={playback} onClose={() => shown.play(null)} />}
      <div className={`bt-status ${line.tone}`} title={line.text}>
        <span className="bt-dot" aria-hidden="true" />
        <span className="bt-status-text">{line.text}</span>
        {recording && !bag && (
          <span className="bt-rec" title={`Recording into ${recording.path}`}>
            REC {duration(now - recording.since)}
          </span>
        )}
      </div>
      {recordDialog && (
        <RecordDialog
          topic={topic}
          folder={config.recordFolder}
          onRecording={shown.recorded}
          onClose={() => setRecordDialog(false)}
        />
      )}
      {choosingBag && (
        <FileBrowser
          kind="bag"
          start={shown.bagsFrom}
          onChoose={(path) => {
            setChoosingBag(false);
            shown.play(path);
          }}
          onClose={() => setChoosingBag(false)}
        />
      )}
    </div>
  );
}

export const behaviorTreeWidget = defineWidget<BehaviorTreeConfig>({ ...behaviorTree, component: BehaviorTreeWidget });
