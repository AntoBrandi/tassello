// Nodes' parameters on a page: the nodes beside those of the one chosen, each
// edited in its row

import { useEffect, useRef, useState, type MouseEvent } from 'react';

import { PARAM_TYPES, type ParamInfo, type ParamType, type ParamValue } from '../../../shared/parameters.ts';
import { useDialogs } from '../../dialogs.tsx';
import { FileBrowser } from '../../editor/FileInput.tsx';
import {
  ArrowRightIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  InfoIcon,
  LockIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from '../../icons.tsx';
import type { MenuItem } from '../../menu.ts';
import { ContextMenu } from '../file_manager/parts.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { setCommand, typeName, valueText, type ParamRow } from './model.ts';
import {
  ADD_HINT,
  copy,
  paramFacts,
  parameters,
  useAddForm,
  useParameters,
  useValueDraft,
  type ParametersConfig,
} from './parameters.ts';

// Narrower than this, the nodes are a list to pick from in the toolbar
const NODES_BESIDE_PX = 560;
const INDENT_PX = 16;

function ValueEditor({
  param,
  disabled,
  onCommit,
}: {
  param: ParamInfo;
  disabled: boolean;
  // Resolves with whether the node took it
  onCommit: (value: ParamValue) => Promise<boolean>;
}) {
  const { value } = param;
  const { draft, invalid, commit, edit, focus, cancel, numeric, slider } = useValueDraft(param, onCommit);

  if (value.type === 'not_set') {
    return <span className="prm-unset">not set</span>;
  }
  if (value.type === 'bool') {
    return (
      <label className="prm-switch" title={disabled ? undefined : 'Click to switch'}>
        <input
          type="checkbox"
          checked={value.value === true}
          disabled={disabled}
          aria-label={param.name}
          onChange={(event) => void onCommit({ type: 'bool', value: event.target.checked })}
        />
        <span className="prm-switch-track" aria-hidden="true" />
        <span className="prm-switch-text">{value.value ? 'true' : 'false'}</span>
      </label>
    );
  }
  return (
    <div className="prm-editor">
      {slider && (
        <input
          type="range"
          className="prm-slider"
          min={slider.from}
          max={slider.to}
          step={slider.step}
          value={Number(draft) || 0}
          disabled={disabled}
          aria-label={`${param.name}: slide`}
          onChange={(event) => edit(event.target.value)}
          onPointerUp={(event) => commit(event.currentTarget.value)}
          onKeyUp={(event) => commit(event.currentTarget.value)}
        />
      )}
      <input
        type="text"
        inputMode={value.type === 'integer' ? 'numeric' : value.type === 'double' ? 'decimal' : undefined}
        className={`prm-input${numeric ? ' numeric' : ''}${invalid ? ' invalid' : ''}`}
        value={draft}
        disabled={disabled}
        title={invalid ?? undefined}
        aria-label={param.name}
        aria-invalid={invalid !== null}
        spellCheck={false}
        onFocus={focus}
        onChange={(event) => edit(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit();
          } else if (event.key === 'Escape') {
            cancel();
          }
        }}
        onBlur={() => commit()}
      />
    </div>
  );
}

function ParamDetails({
  node,
  param,
  canDelete,
  onDelete,
}: {
  node: string;
  param: ParamInfo;
  canDelete: boolean;
  onDelete: () => void;
}) {
  return (
    <div className="prm-details">
      <dl className="prm-facts">
        {paramFacts(param).map(({ name, value, prose }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className={prose ? 'prose' : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="prm-details-actions">
        <button type="button" className="prm-small" onClick={() => copy(valueText(param.value), 'the value')}>
          <CopyIcon width={13} height={13} /> Value
        </button>
        <button type="button" className="prm-small" onClick={() => copy(setCommand(node, param.name, param.value), 'the command')}>
          <CopyIcon width={13} height={13} /> ros2 param set
        </button>
        {canDelete && (
          <button
            type="button"
            className="prm-small danger"
            title="ros2 param delete: only undeclared parameters can be"
            onClick={onDelete}
          >
            <TrashIcon width={13} height={13} /> Delete
          </button>
        )}
      </div>
    </div>
  );
}

function AddForm({ onAdd, onClose }: { onAdd: (name: string, value: ParamValue) => Promise<boolean>; onClose: () => void }) {
  const { name, setName, type, setType, text, setText, error, busy, submit } = useAddForm(onAdd, onClose);
  return (
    <form
      className="prm-add"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <input className="prm-input" placeholder="name.of.parameter" value={name} aria-label="Name" spellCheck={false} onChange={(e) => setName(e.target.value)} autoFocus />
      <select className="prm-select" value={type} aria-label="Type" onChange={(e) => setType(e.target.value as ParamType | 'auto')}>
        <option value="auto">As ros2 param set reads it</option>
        {PARAM_TYPES.filter((t) => t !== 'not_set').map((t) => (
          <option key={t} value={t}>
            {typeName(t)}
          </option>
        ))}
      </select>
      <input
        className="prm-input"
        placeholder={type === 'auto' ? '0.5, true, map, [1, 2]' : 'Value'}
        value={text}
        aria-label="Value"
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="button primary prm-add-button" disabled={busy}>
        Add
      </button>
      <button type="button" className="overlay-button" aria-label="Cancel" title="Cancel" onClick={onClose}>
        <CloseIcon width={15} height={15} />
      </button>
      {error && <p className="prm-add-error">{error}</p>}
      <p className="prm-add-hint">{ADD_HINT}</p>
    </form>
  );
}

function ParametersWidget({ config }: WidgetProps<ParametersConfig>) {
  const params = useParameters(config, useDialogs());
  const { pinned, node, graph, nodes, nodeFilter, filterText, ready, rows, missing, line, editable, expanded, pending, errors, adding, results } =
    params;
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [width, setWidth] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const openMenu = (event: MouseEvent<HTMLButtonElement>, items: MenuItem[]) => {
    const box = event.currentTarget.getBoundingClientRect();
    setMenu({ x: box.right - 210, y: box.bottom + 4, items });
  };

  const loadMenu = (event: MouseEvent<HTMLButtonElement>) =>
    openMenu(event, [
      { label: 'From a file of the robot…', run: () => setBrowsing(true) },
      { label: 'From a file of this device…', run: () => fileRef.current?.click() },
    ]);

  const narrow = width > 0 && width < NODES_BESIDE_PX;
  const nodeList = !pinned && !narrow && (
    <nav className="prm-nodes" aria-label="Nodes">
      <label className="prm-search">
        <SearchIcon width={13} height={13} />
        <input type="search" value={nodeFilter} placeholder="Nodes…" aria-label="Only the nodes containing" spellCheck={false} onChange={(e) => params.setNodeFilter(e.target.value)} />
      </label>
      <ul className="prm-node-list">
        {nodes.map((n) => (
          <li key={n}>
            <button type="button" className="prm-node" aria-current={n === node || undefined} title={n} onClick={() => params.chooseNode(n)}>
              <span className="prm-node-name">{n}</span>
              {n === graph?.self && <span className="prm-self">this dashboard</span>}
            </button>
          </li>
        ))}
        {graph && nodes.length === 0 && <li className="prm-muted">No node</li>}
      </ul>
    </nav>
  );

  return (
    <div ref={rootRef} className={`prm${narrow ? ' narrow' : ''}`}>
      <div className="prm-toolbar" role="toolbar" aria-label="Parameters">
        {!pinned && narrow && (
          <select className="prm-select prm-node-select" value={node} aria-label="Node" onChange={(e) => params.chooseNode(e.target.value)}>
            <option value="">Choose a node…</option>
            {nodes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        )}
        {(pinned || !narrow) && node && <strong className="prm-title" title={node}>{node}</strong>}
        <label className="prm-search prm-filter">
          <SearchIcon width={13} height={13} />
          <input
            type="search"
            value={filterText}
            placeholder="Filter…"
            aria-label="Only the parameters whose name or description contain"
            title="Only the parameters whose name or description contain any of these, separated by ;"
            spellCheck={false}
            disabled={!node}
            onChange={(e) => params.setFilterText(e.target.value)}
          />
        </label>
        <div className="prm-tools">
          <button type="button" className="overlay-button" title="Read them again" aria-label="Read them again" disabled={!node} onClick={params.readAgain}>
            <RefreshIcon width={16} height={16} />
          </button>
          {editable && (
            <button
              type="button"
              className="overlay-button"
              aria-pressed={adding}
              title="Set a parameter the node did not declare"
              aria-label="Add a parameter"
              disabled={!ready}
              onClick={() => params.setAdding((on) => !on)}
            >
              <PlusIcon width={16} height={16} />
            </button>
          )}
          <button type="button" className="overlay-button" title="Dump them as YAML (ros2 param dump)" aria-label="Dump" aria-haspopup="menu" disabled={!ready} onClick={(event) => openMenu(event, params.dumpItems)}>
            <DownloadIcon width={16} height={16} />
          </button>
          {editable && (
            <button type="button" className="overlay-button" title="Load a YAML file (ros2 param load)" aria-label="Load" aria-haspopup="menu" disabled={!ready} onClick={loadMenu}>
              <UploadIcon width={16} height={16} />
            </button>
          )}
        </div>
      </div>
      <div className="prm-body">
        {nodeList}
        <div className="prm-main">
          {adding && node && <AddForm onAdd={params.add} onClose={() => params.setAdding(false)} />}
          {results && (
            <div className="prm-results" role="status">
              <div className="prm-results-head">
                <strong>{results.title}</strong>
                <button type="button" className="overlay-button" aria-label="Close" title="Close" onClick={params.closeResults}>
                  <CloseIcon width={14} height={14} />
                </button>
              </div>
              <ul>
                {results.failed.map((r) => (
                  <li key={r.name}>
                    <code>{r.name}</code> {r.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {missing ? (
            <p className={`prm-empty${missing.error ? ' error' : ''}`}>{missing.text}</p>
          ) : (
            <ul className="prm-list" aria-label={`Parameters of ${node}`}>
              {rows.map((row: ParamRow) =>
                row.kind === 'group' ? (
                  <li key={`group ${row.key}`}>
                    <button
                      type="button"
                      className="prm-group"
                      style={{ paddingLeft: 6 + row.depth * INDENT_PX }}
                      aria-expanded={row.open}
                      onClick={() => params.fold(row.key, !row.open)}
                    >
                      <ArrowRightIcon width={11} height={11} className="prm-fold" />
                      <span className="prm-group-name">{row.label}</span>
                      <span className="prm-group-count">{row.count}</span>
                    </button>
                  </li>
                ) : (
                  <li key={row.key} className={`prm-item${expanded === row.key ? ' open' : ''}`}>
                    <div className={`prm-row${pending.has(row.key) ? ' pending' : ''}`}>
                      <button
                        type="button"
                        className="prm-name"
                        style={{ paddingLeft: 23 + row.depth * INDENT_PX }}
                        title={`${row.param.name}${row.param.descriptor?.description ? `: ${row.param.descriptor.description}` : ''}`}
                        aria-expanded={expanded === row.key}
                        onClick={() => params.expand(row.key)}
                      >
                        <span className="prm-name-text">{row.label}</span>
                        {row.param.descriptor?.description && <span className="prm-description">{row.param.descriptor.description}</span>}
                      </button>
                      <div className="prm-value">
                        <ValueEditor
                          param={row.param}
                          disabled={!editable || row.param.descriptor?.readOnly === true || pending.has(row.key)}
                          onCommit={(value) => params.set(row.param, value)}
                        />
                      </div>
                      <span className="prm-type" title={typeName(row.param.value.type)}>
                        {row.param.descriptor?.readOnly && <LockIcon width={11} height={11} aria-label="Read only" />}
                        {typeName(row.param.value.type)}
                      </span>
                      <button
                        type="button"
                        className="overlay-button prm-info"
                        aria-label={`Details of ${row.param.name}`}
                        aria-pressed={expanded === row.key}
                        title="Details"
                        onClick={() => params.expand(row.key)}
                      >
                        <InfoIcon width={14} height={14} />
                      </button>
                    </div>
                    {errors.get(row.key) && (
                      <p className="prm-error" style={{ marginLeft: 6 + row.depth * INDENT_PX }}>
                        {errors.get(row.key)}
                      </p>
                    )}
                    {expanded === row.key && (
                      <div style={{ marginLeft: 6 + row.depth * INDENT_PX }}>
                        <ParamDetails
                          node={node}
                          param={row.param}
                          canDelete={editable && !row.param.descriptor?.readOnly}
                          onDelete={() => void params.remove(row.param)}
                        />
                      </div>
                    )}
                  </li>
                ),
              )}
            </ul>
          )}
        </div>
      </div>
      <div className={`prm-status ${line.tone}`} title={line.text}>
        <span className="prm-status-text">{line.text}</span>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".yaml,.yml,application/yaml,text/yaml"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) {
            void file.text().then((yaml) => params.load(yaml, file.name));
          }
        }}
      />
      {browsing && (
        <FileBrowser
          kind="yaml"
          start="~"
          onClose={() => setBrowsing(false)}
          onChoose={(path) => {
            setBrowsing(false);
            void params.loadFromRobot(path);
          }}
        />
      )}
      {menu && <ContextMenu x={Math.max(4, menu.x)} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

export const parametersWidget = defineWidget<ParametersConfig>({ ...parameters, component: ParametersWidget });
