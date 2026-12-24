// The ROS monitor on a page: its sheets' list, and the details of the one
// chosen beside it, or under it

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { EyeIcon, EyeOffIcon, SearchIcon, StopIcon } from '../../icons.tsx';
import { shortCount } from '../logs/model.ts';
import { defineWidget, type WidgetProps } from '../types.ts';
import { ActionDetails } from './ActionDetails.tsx';
import type { Entry } from './model.ts';
import { entryTexts, monitor as base, SHEETS, useMonitor, type MonitorConfig } from './monitor.ts';
import { Dot } from './parts.tsx';
import { ServiceDetails } from './ServiceDetails.tsx';
import { TopicDetails } from './TopicDetails.tsx';

// Wider than this, the details are beside the list, else under it
const DETAILS_BESIDE_PX = 680;
// Shorter than this, the details take the place of the list
const SHORT_PX = 380;

function Row({
  entry,
  sheet,
  selected,
  onSelect,
}: {
  entry: Entry;
  sheet: (typeof SHEETS)[number];
  selected: boolean;
  onSelect: (entry: Entry) => void;
}) {
  const { several, type, counts } = entryTexts(entry, sheet);
  return (
    <li>
      <button
        type="button"
        className={`mon-row${selected ? ' selected' : ''}${entry.hidden ? ' hidden' : ''}`}
        aria-current={selected || undefined}
        data-name={entry.name}
        onClick={() => onSelect(entry)}
      >
        <span className="mon-row-name">{entry.name}</span>
        <span className={`mon-row-type${several ? ' warn' : ''}`} title={entry.types.join(', ')}>
          {type}
        </span>
        <span className="mon-row-counts" title={counts}>
          <span className={`mon-count${entry.out === 0 ? ' none' : ''}`}>{shortCount(entry.out)}</span>
          <span className={`mon-count in${entry.in === 0 ? ' none' : ''}`}>{shortCount(entry.in)}</span>
        </span>
      </button>
    </li>
  );
}

function MonitorWidget({ config }: WidgetProps<MonitorConfig>) {
  const monitor = useMonitor(config);
  const { graph, sheet, sheetInfo, filterText, filterError, regex, hidden, hiddenCount, shown, missing, details, line, publishings, running } = monitor;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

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

  const onListKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    event.preventDefault();
    const index = shown.findIndex((e) => details?.sheet === sheet && e.name === details.entry.name);
    const next = shown[Math.max(0, Math.min(shown.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      monitor.open(next);
      listRef.current?.querySelector<HTMLElement>(`[data-name="${CSS.escape(next.name)}"]`)?.focus();
    }
  };

  const { width, height } = size;
  const beside = width >= DETAILS_BESIDE_PX;

  let content;
  if (missing) {
    content = <p className="mon-empty">{missing}</p>;
  } else {
    content = (
      <ul ref={listRef} className="mon-list" aria-label={sheetInfo.label} onKeyDown={onListKey}>
        {shown.map((entry) => (
          <Row
            key={entry.name}
            entry={entry}
            sheet={sheetInfo}
            selected={details?.sheet === sheet && details.entry.name === entry.name}
            onSelect={monitor.select}
          />
        ))}
      </ul>
    );
  }

  let panel = null;
  if (details && graph) {
    const { close } = monitor;
    const key = `${details.sheet} ${details.entry.name}`;
    if (details.sheet === 'topics') {
      panel = (
        <TopicDetails
          key={key}
          topic={details.entry}
          self={graph.self}
          initialTab="echo"
          window={config.window}
          truncate={config.truncate}
          publishings={publishings}
          onClose={close}
        />
      );
    } else if (details.sheet === 'services') {
      panel = <ServiceDetails key={key} service={details.entry} graph={graph} initialTab="call" truncate={config.truncate} onClose={close} />;
    } else {
      panel = <ActionDetails key={key} action={details.entry} graph={graph} initialTab="goals" onClose={close} />;
    }
  }

  return (
    <div
      ref={rootRef}
      className={`mon${panel && !beside && height > 0 && height < SHORT_PX ? ' cramped' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && details) {
          monitor.close();
        }
      }}
    >
      <div className="mon-toolbar" role="toolbar" aria-label="ROS monitor">
        <div className="mon-sheets" role="tablist" aria-label="Sheets">
          {SHEETS.map(({ sheet: s, label, title, Icon }) => (
            <button
              key={s}
              type="button"
              role="tab"
              className="mon-sheet"
              aria-selected={sheet === s}
              title={title}
              onClick={() => monitor.setSheet(s)}
            >
              <Icon width={14} height={14} />
              <span className="mon-sheet-name">{label}</span>
              <span className="mon-sheet-count">{monitor.count(s)}</span>
            </button>
          ))}
        </div>
        <label className={`mon-search${filterError ? ' invalid' : ''}`} title={filterError ?? 'Only those whose name or type contain any of these, separated by ;'}>
          <SearchIcon width={14} height={14} />
          <input
            type="search"
            value={filterText}
            placeholder="Filter…"
            aria-label="Only those whose name or type contain"
            spellCheck={false}
            onChange={(e) => monitor.setFilterText(e.target.value)}
          />
        </label>
        <div className="mon-tools">
          <button
            type="button"
            className="overlay-button mon-regex"
            aria-pressed={regex}
            title="As a regular expression"
            aria-label="As a regular expression"
            onClick={() => monitor.setRegex((on) => !on)}
          >
            .*
          </button>
          <button
            type="button"
            className="overlay-button"
            aria-pressed={hidden}
            title={`${hidden ? 'Hide' : 'Show'} the hidden ones (${hiddenCount}): names with a part starting with _ (an action’s topics and services)${sheet === 'services' ? ', and every node’s parameter services' : ''}`}
            aria-label={hidden ? 'Hide the hidden ones' : 'Show the hidden ones'}
            onClick={() => monitor.setHidden((on) => !on)}
          >
            {hidden ? <EyeIcon width={17} height={17} /> : <EyeOffIcon width={17} height={17} />}
          </button>
        </div>
      </div>
      <div className={`mon-body${beside ? ' beside' : ''}`}>
        <div className="mon-main">{content}</div>
        {panel}
      </div>
      <div className={`mon-status ${line.tone}`}>
        <Dot tone={line.tone} />
        <span className="mon-status-text" title={line.text}>
          {line.text}
        </span>
        {running.map((p) => (
          <span key={p.topic} className="mon-publishing" title={`Publishing on ${p.topic}: ${p.state.count.toLocaleString()} so far`}>
            <Dot tone="busy" />
            <span className="mon-publishing-topic">{p.topic}</span>
            <span className="mon-publishing-count">{shortCount(p.state.count)}</span>
            <button type="button" className="overlay-button" aria-label={`Stop publishing on ${p.topic}`} title="Stop publishing" onClick={() => publishings.stop(p.topic)}>
              <StopIcon width={11} height={11} />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

export const monitorWidget = defineWidget<MonitorConfig>({ ...base, component: MonitorWidget });
