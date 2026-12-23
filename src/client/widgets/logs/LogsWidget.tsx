// The ROS log, as rqt_console and swri_console show it: the messages of every
// node (rcl_interfaces/msg/Log, on /rosout), coloured by level, filtered by
// node (those running and those that logged, with their counts), by level,
// and by text: terms or a regular expression, to show or to hide. Pause,
// follow the newest, clear, download them as ROS prints them, and see a
// message whole, with where it was logged.
//
// The server follows the log for every page, keeps its latest messages and
// sends the new ones at most 10 times a second (see src/server/rosout.ts): a
// page opened later sees what was logged before.

import { useEffect, useRef, useState } from 'react';

import type { LogEntry } from '../../../shared/protocol.ts';
import {
  ArrowDownToLineIcon,
  BanIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  FilterIcon,
  NodesIcon,
  PauseIcon,
  SearchIcon,
  TrashIcon,
} from '../../icons.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { LogList } from './LogList.tsx';
import { copyMessage, logs, messages, useLogs, type LogsConfig } from './logs.ts';
import { clockTime, LEVELS, levelIndex, runningNode, shortCount, stampTime, type NodeInfo } from './model.ts';

// Wider than this, the nodes are listed beside the messages, else over them
const NODES_BESIDE_PX = 560;
// Narrower than this, a message takes two lines
const COMPACT_PX = 420;
// Shorter than this, a message's details take the place of the list
const SHORT_PX = 300;
// Of the node column, in characters
const NODE_COLUMN = { min: 6, max: 22 };

function NodeList({
  nodes,
  chosen,
  overlay,
  onToggle,
  onAll,
  onClose,
}: {
  nodes: NodeInfo[];
  chosen: ReadonlySet<string>;
  overlay: boolean;
  onToggle: (name: string) => void;
  onAll: () => void;
  onClose: () => void;
}) {
  return (
    <aside className={`logs-nodes${overlay ? ' overlay' : ''}`} aria-label="Nodes">
      <header className="logs-nodes-header">
        <span>Nodes</span>
        <button type="button" className="link-button" disabled={chosen.size === 0} onClick={onAll}>
          Show all
        </button>
        {overlay && (
          <button type="button" className="overlay-button" aria-label="Close" onClick={onClose}>
            <CloseIcon width={15} height={15} />
          </button>
        )}
      </header>
      {nodes.length === 0 ? (
        <p className="logs-nodes-empty">No node yet</p>
      ) : (
        <ul>
          {nodes.map((info) => {
            const on = chosen.has(info.name);
            const problems = info.counts[3] + info.counts[4];
            const warnings = info.counts[2];
            return (
              <li key={info.name}>
                <button
                  type="button"
                  className={`logs-node${info.node ? '' : ' gone'}`}
                  aria-pressed={on}
                  title={`${info.node ?? `${info.name}: not running`} · ${messages(info.total)}`}
                  onClick={() => onToggle(info.name)}
                >
                  <span className="logs-node-dot" aria-hidden="true" />
                  <span className="logs-node-name">{info.name}</span>
                  {problems > 0 && <span className="logs-node-badge error">{shortCount(problems)}</span>}
                  {warnings > 0 && <span className="logs-node-badge warn">{shortCount(warnings)}</span>}
                  <span className="logs-node-count">{shortCount(info.total)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

function LogDetails({
  entry,
  running,
  onOnly,
  onClose,
}: {
  entry: LogEntry;
  running: ReadonlyMap<string, string>;
  onOnly: () => void;
  onClose: () => void;
}) {
  const { level, tag } = LEVELS[levelIndex(entry.level)];
  const node = runningNode(entry.name, running);
  return (
    <section className={`logs-details ${level}`} aria-label="The message">
      <header className="logs-details-header">
        <span className="logs-pill">{tag}</span>
        <strong className="logs-details-node" title={node ?? `${entry.name}: not running`}>
          {entry.name}
        </strong>
        <span className="logs-toolbar-end" />
        <button
          type="button"
          className="overlay-button"
          title="Only this node’s messages"
          aria-label="Only this node’s messages"
          onClick={onOnly}
        >
          <FilterIcon width={16} height={16} />
        </button>
        <button type="button" className="overlay-button" title="Copy" aria-label="Copy" onClick={() => copyMessage(entry)}>
          <CopyIcon width={16} height={16} />
        </button>
        <button type="button" className="overlay-button" title="Close (Esc)" aria-label="Close" onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <pre className="logs-details-msg">{entry.msg}</pre>
      <dl className="logs-details-facts">
        <div>
          <dt>Time</dt>
          <dd>
            {clockTime(entry.stamp)} · {stampTime(entry.stamp)}
          </dd>
        </div>
        {entry.file && (
          <div>
            <dt>Where</dt>
            <dd>
              {entry.file}:{entry.line}
              {entry.function && ` · ${entry.function}`}
            </dd>
          </div>
        )}
        <div>
          <dt>Node</dt>
          <dd>{node ?? 'Not running'}</dd>
        </div>
      </dl>
    </section>
  );
}

function LogsWidget({ config }: WidgetProps<LogsConfig>) {
  const { levels, view, chosen, paused, follow, regex, includeMatch, excludeMatch, details, line, ...tools } = useLogs(config);
  // Shown or hidden with the toolbar, over what the width has
  const [nodesOpen, setNodesOpen] = useState<boolean | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const { width, height } = size;
  const nodesBeside = width >= NODES_BESIDE_PX;
  const nodesShown = nodesOpen ?? nodesBeside;
  const nodeWidth = Math.min(
    NODE_COLUMN.max,
    Math.max(NODE_COLUMN.min, ...tools.logged.map((info) => info.name.length)),
  );

  return (
    <div
      ref={rootRef}
      className={`logs${details && height > 0 && height < SHORT_PX ? ' cramped' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && tools.selected !== null) {
          tools.select(null);
        }
      }}
    >
      <div className="logs-toolbar" role="toolbar" aria-label="Logs">
        <button
          type="button"
          className="overlay-button"
          aria-pressed={nodesShown}
          title="The nodes"
          aria-label="The nodes"
          onClick={() => setNodesOpen(!nodesShown)}
        >
          <NodesIcon width={17} height={17} />
        </button>
        <div className="logs-levels" role="group" aria-label="Levels">
          {LEVELS.map(({ level, label, letter }, index) => (
            <button
              key={level}
              type="button"
              className={`logs-level ${level}`}
              aria-pressed={levels.has(level)}
              aria-label={`${label}: ${view.levels[index]}`}
              title={`${label}: ${messages(view.levels[index])}. Shift+click: this level only`}
              onClick={(event) => tools.toggleLevel(level, event.shiftKey)}
            >
              <span className="logs-level-dot" aria-hidden="true" />
              <span className="logs-level-name">{label}</span>
              <span className="logs-level-letter" aria-hidden="true">
                {letter}
              </span>
              <span className="logs-level-count">{shortCount(view.levels[index])}</span>
            </button>
          ))}
        </div>
        <div className="logs-tools">
          <label
            className={`logs-search${includeMatch.error ? ' invalid' : ''}`}
            title={includeMatch.error ?? 'Only the messages containing any of these, separated by ;'}
          >
            <SearchIcon width={14} height={14} />
            <input
              type="search"
              value={tools.include}
              placeholder="Include…"
              aria-label="Only the messages containing"
              spellCheck={false}
              onChange={(e) => tools.setInclude(e.target.value)}
            />
          </label>
          <label
            className={`logs-search${excludeMatch.error ? ' invalid' : ''}`}
            title={excludeMatch.error ?? 'Not the messages containing any of these, separated by ;'}
          >
            <BanIcon width={14} height={14} />
            <input
              type="search"
              value={tools.exclude}
              placeholder="Exclude…"
              aria-label="Not the messages containing"
              spellCheck={false}
              onChange={(e) => tools.setExclude(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="overlay-button logs-regex"
            aria-pressed={regex}
            title="As regular expressions"
            aria-label="As regular expressions"
            onClick={tools.toggleRegex}
          >
            .*
          </button>
          <span className="overlay-separator" />
          <button
            type="button"
            className="overlay-button"
            aria-pressed={paused}
            title={paused ? 'Resume' : 'Pause: the new messages wait'}
            aria-label={paused ? 'Resume' : 'Pause'}
            onClick={tools.togglePaused}
          >
            <PauseIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            aria-pressed={follow}
            title="Follow the newest"
            aria-label="Follow the newest"
            onClick={() => tools.setFollow(!follow)}
          >
            <ArrowDownToLineIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            title="Download the messages shown"
            aria-label="Download the messages shown"
            disabled={view.shown.length === 0}
            onClick={tools.download}
          >
            <DownloadIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            title="Clear the messages"
            aria-label="Clear the messages"
            disabled={!tools.clear}
            onClick={() => tools.clear?.()}
          >
            <TrashIcon width={17} height={17} />
          </button>
        </div>
      </div>
      <div className="logs-main">
        {nodesShown && (
          <NodeList
            nodes={view.nodes}
            chosen={chosen}
            overlay={!nodesBeside}
            onToggle={tools.toggleNode}
            onAll={() => tools.setChosen(new Set())}
            onClose={() => setNodesOpen(false)}
          />
        )}
        <LogList
          entries={view.shown}
          version={tools.version}
          selected={tools.selected}
          follow={follow}
          time={config.time}
          showNode={tools.showNode}
          nodeWidth={nodeWidth}
          compact={width > 0 && width < COMPACT_PX}
          empty={tools.empty}
          onSelect={tools.select}
          onFollow={tools.setFollow}
        />
      </div>
      {details && (
        <LogDetails
          entry={details}
          running={tools.running}
          onOnly={() => tools.setChosen(new Set([details.name]))}
          onClose={() => tools.select(null)}
        />
      )}
      <div className={`logs-status ${line.tone}`} title={line.text}>
        <span className="logs-dot" aria-hidden="true" />
        <span className="logs-status-text">{line.text}</span>
      </div>
    </div>
  );
}

export const logsWidget = defineWidget<LogsConfig>({ ...logs, component: LogsWidget });
