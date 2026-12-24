// The robot's diagnostics, as rqt_robot_monitor and rqt_runtime_monitor show
// them: the diagnostic_msgs/msg/DiagnosticArray of /diagnostics (every node's
// diagnostic_updater, by node) or of /diagnostics_agg (the aggregator's
// tree). Each status with its level, the groups with the worst under them,
// those with problems unfolded; as a tree, as a list (the worst first), or as
// the latest changes of level. Filtered by level and text, and a widget can be
// for some statuses only (Sensors, motor_*). A status's details: its message,
// hardware id, values and latest changes. Pause, download, and forget the
// statuses no longer published.
//
// The server follows the diagnostics for every page, marks stale the statuses
// no longer received and keeps their changes of level (see
// src/server/diagnostics.ts): a page opened later sees what changed before.

import { useEffect, useMemo, useRef, useState } from 'react';

import type { DiagnosticChange, DiagnosticEntry } from '../../../shared/protocol.ts';
import {
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  HistoryIcon,
  ListIcon,
  PauseIcon,
  SearchIcon,
  TrashIcon,
  TreeIcon,
  UnfoldIcon,
} from '../../icons.tsx';
import { useServerNow } from '../../target.tsx';
import { shortCount } from '../logs/model.ts';
import { defineWidget, type WidgetProps } from '../types.ts';
import { copyStatus, diagnostics, latestChanges, statuses, useDiagnostics, type DiagnosticsConfig } from './diagnostics.ts';
import { LevelIcon } from './LevelIcon.tsx';
import { clockTime, duration, levelInfo, levelOf, LEVELS, statusLevel } from './model.ts';
import { StatusRows } from './StatusRows.tsx';

// Wider than this, a status's details are beside the statuses, else under
// them
const DETAILS_BESIDE_PX = 640;
// Shorter than this, a status's details take the place of the statuses
const SHORT_PX = 300;
function StatusDetails({
  entry,
  label,
  changes,
  onClose,
}: {
  entry: DiagnosticEntry;
  label: string;
  // All of them: its own are picked
  changes: DiagnosticChange[];
  onClose: () => void;
}) {
  const now = useServerNow(1000);
  const level = statusLevel(entry);
  const published = levelOf(entry.level);
  const recent = useMemo(() => latestChanges(changes, entry), [changes, entry]);
  return (
    <section className={`diag-details ${level}`} aria-label={`${label}: details`}>
      <header className="diag-details-header">
        <LevelIcon level={level} size={16} />
        <span className="diag-pill">{levelInfo(level).tag}</span>
        <strong className="diag-details-name" title={entry.name}>
          {label}
        </strong>
        <span className="diag-spacer" />
        <button type="button" className="overlay-button" title="Copy" aria-label="Copy" onClick={() => copyStatus(entry)}>
          <CopyIcon width={16} height={16} />
        </button>
        <button type="button" className="overlay-button" title="Close (Esc)" aria-label="Close" onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <div className="diag-details-body">
        {entry.message && <pre className="diag-details-msg">{entry.message}</pre>}
        <dl className="diag-facts">
          <div>
            <dt>Name</dt>
            <dd>{entry.name}</dd>
          </div>
          <div>
            <dt>Since</dt>
            <dd>
              {clockTime(entry.since)} · {duration(now - entry.since)}
            </dd>
          </div>
          {entry.stale && (
            <div>
              <dt>Last received</dt>
              <dd>
                {clockTime(entry.updated)} · {duration(now - entry.updated)} ago
                {published !== 'stale' && `, at ${levelInfo(published).tag}`}
              </dd>
            </div>
          )}
          {entry.hardwareId && (
            <div>
              <dt>Hardware ID</dt>
              <dd>{entry.hardwareId}</dd>
            </div>
          )}
        </dl>
        <h3>Values</h3>
        {entry.values.length > 0 ? (
          <dl className="diag-values">
            {entry.values.map(({ key, value }, index) => (
              <div key={index}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="diag-muted">None</p>
        )}
        <h3>Latest changes</h3>
        {recent.length > 0 ? (
          <ol className="diag-status-changes">
            {recent.map((change) => {
              const to = levelOf(change.level);
              return (
                <li key={change.seq} className={to}>
                  <time title={new Date(change.time).toLocaleString()}>{clockTime(change.time)}</time>
                  <span className="diag-pill">{levelInfo(to).tag}</span>
                  <span className="diag-msg">{change.message}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="diag-muted">None seen</p>
        )}
      </div>
    </section>
  );
}

// The latest changes of level, the latest first
function ChangeList({
  changes,
  entries,
  selected,
  empty,
  onSelect,
}: {
  changes: DiagnosticChange[];
  entries: ReadonlyMap<number, DiagnosticEntry>;
  // The status selected
  selected: number | null;
  empty: string;
  onSelect: (status: number) => void;
}) {
  if (changes.length === 0) {
    return <p className="diag-empty">{empty}</p>;
  }
  return (
    <ol className="diag-changes" aria-label="Latest changes">
      {changes.map((change) => {
        const level = levelOf(change.level);
        const name = entries.get(change.status)?.name ?? '';
        const said = change.message ? `${name}: ${change.message}` : name;
        return (
          <li key={change.seq}>
            <button
              type="button"
              className={`diag-change ${level}${change.status === selected ? ' selected' : ''}`}
              title={`${new Date(change.time).toLocaleString()} · ${said}`}
              onClick={() => onSelect(change.status)}
            >
              <time>{clockTime(change.time)}</time>
              <LevelIcon level={level} />
              <span className="diag-change-name">{name}</span>
              <span className="diag-msg">{change.message}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function DiagnosticsWidget({ config }: WidgetProps<DiagnosticsConfig>) {
  const {
    levels,
    counts,
    filterText,
    match,
    regex,
    view,
    setView,
    unfolded,
    paused,
    download,
    gone,
    rows,
    changes,
    empty,
    selected,
    select,
    details,
    line,
    ...tools
  } = useDiagnostics(config);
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
  const beside = width >= DETAILS_BESIDE_PX;

  let content;
  if (view === 'changes') {
    content = (
      <ChangeList
        changes={tools.shownChanges}
        entries={tools.entries}
        selected={details?.entry.id ?? null}
        empty={empty}
        onSelect={tools.selectStatus}
      />
    );
  } else {
    content = (
      <StatusRows
        kind={view}
        rows={rows}
        selected={selected}
        empty={empty}
        onSelect={select}
        onFold={tools.fold}
      />
    );
  }

  return (
    <div
      ref={rootRef}
      className={`diag${details && !beside && height > 0 && height < SHORT_PX ? ' cramped' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selected !== null) {
          select(null);
        }
      }}
    >
      <div className="diag-toolbar" role="toolbar" aria-label="Diagnostics">
        <div className="diag-levels" role="group" aria-label="Levels">
          {LEVELS.map(({ level, label }) => (
            <button
              key={level}
              type="button"
              className={`diag-level ${level}`}
              aria-pressed={levels.has(level)}
              aria-label={`${label}: ${counts[level]}`}
              title={`${label}: ${statuses(counts[level])}. Shift+click: this level only`}
              onClick={(event) => tools.toggleLevel(level, event.shiftKey)}
            >
              <LevelIcon level={level} size={13} />
              <span className="diag-level-name">{label}</span>
              <span className="diag-level-count">{shortCount(counts[level])}</span>
            </button>
          ))}
        </div>
        <div className="diag-filter">
          <label
            className={`diag-search${match.error ? ' invalid' : ''}`}
            title={
              match.error ?? 'Only the statuses whose name, message or hardware ID contain any of these, separated by ;'
            }
          >
            <SearchIcon width={14} height={14} />
            <input
              type="search"
              value={filterText}
              placeholder="Filter…"
              aria-label="Only the statuses containing"
              spellCheck={false}
              onChange={(e) => tools.setFilterText(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="overlay-button diag-regex"
            aria-pressed={regex}
            title="As a regular expression"
            aria-label="As a regular expression"
            onClick={tools.toggleRegex}
          >
            .*
          </button>
        </div>
        <div className="diag-tools">
          <button
            type="button"
            className="overlay-button"
            aria-pressed={view === 'tree'}
            title="As a tree"
            aria-label="As a tree"
            onClick={() => setView('tree')}
          >
            <TreeIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            aria-pressed={view === 'list'}
            title="As a list, the worst first"
            aria-label="As a list"
            onClick={() => setView('list')}
          >
            <ListIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            aria-pressed={view === 'changes'}
            title="The latest changes of level"
            aria-label="The latest changes"
            onClick={() => setView('changes')}
          >
            <HistoryIcon width={17} height={17} />
          </button>
          <span className="overlay-separator" />
          {view === 'tree' && (
            <button
              type="button"
              className="overlay-button"
              aria-pressed={unfolded}
              title={unfolded ? 'Unfold only the groups with problems' : 'Unfold all the groups'}
              aria-label="Unfold all the groups"
              onClick={tools.toggleUnfolded}
            >
              <UnfoldIcon width={17} height={17} />
            </button>
          )}
          <button
            type="button"
            className="overlay-button"
            aria-pressed={paused}
            title={paused ? 'Resume' : 'Pause: the statuses stay as they are'}
            aria-label={paused ? 'Resume' : 'Pause'}
            onClick={tools.togglePaused}
          >
            <PauseIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            title={view === 'changes' ? 'Download the changes shown' : 'Download the statuses shown'}
            aria-label={view === 'changes' ? 'Download the changes shown' : 'Download the statuses shown'}
            disabled={!download}
            onClick={() => download?.()}
          >
            <DownloadIcon width={17} height={17} />
          </button>
          <button
            type="button"
            className="overlay-button"
            title={`Forget the statuses no longer published${gone > 0 ? ` (${gone})` : ''}`}
            aria-label="Forget the statuses no longer published"
            disabled={gone === 0}
            onClick={tools.forgetGone}
          >
            <TrashIcon width={17} height={17} />
          </button>
        </div>
      </div>
      <div className={`diag-body${beside ? ' beside' : ''}`}>
        <div className="diag-main">{content}</div>
        {details && (
          <StatusDetails
            entry={details.entry}
            label={details.label}
            changes={changes}
            onClose={() => select(null)}
          />
        )}
      </div>
      <div className={`diag-status ${line.tone}`} title={line.text}>
        {line.tone === 'ok' || line.tone === 'warn' || line.tone === 'error' || line.tone === 'stale' ? (
          <LevelIcon level={line.tone} size={12} />
        ) : (
          <span className="diag-dot" aria-hidden="true" />
        )}
        <span className="diag-status-text">{line.text}</span>
      </div>
    </div>
  );
}

export const diagnosticsWidget = defineWidget<DiagnosticsConfig>({ ...diagnostics, component: DiagnosticsWidget });
