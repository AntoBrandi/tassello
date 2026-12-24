// The behavior tree editor's side panel: the selected node's name and ports
// (those of its model, with their types, defaults and descriptions, and any
// other attribute), what to do with it (move, duplicate, wrap, delete); or,
// the tree itself selected, its ID and whether it is the main one.

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';

import type { BtNodeModel } from '../../../shared/bt_nodes.ts';
import type { BtNodeKind } from '../../../shared/protocol.ts';
import { Modal } from '../../dialogs.tsx';
import { ArrowRightIcon, CloseIcon, CopyIcon, PlusIcon, TrashIcon, TreeIcon } from '../../icons.tsx';
import type { Catalog, GraphNode } from './editor_model.ts';
import { attributeProblem, DIRECTIONS, nodeFields, treeIdProblem } from './node_fields.ts';
import { groupItems, type PaletteItem } from './palette.ts';
import { KindIcon, kindLabel } from './parts.tsx';
import type { NodeActions } from './tree_editor.ts';
import type { XmlNode } from './xml_document.ts';

// A value typed in: the document follows each key, an undo step for all of them
function ValueInput({
  id,
  value,
  placeholder,
  onChange,
  onDone,
  label,
}: {
  id?: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  onDone: () => void;
  label?: string;
}) {
  const props = {
    id,
    value,
    placeholder,
    spellCheck: false,
    'aria-label': label,
    onBlur: onDone,
  };
  // Scripts on several lines
  return value.includes('\n') ? (
    <textarea {...props} rows={Math.min(8, value.split('\n').length + 1)} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <input {...props} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  );
}

// Applied when done (Enter, or leaving it), if valid: an ID, an attribute's name
function CommitInput({
  value,
  label,
  validate,
  onCommit,
}: {
  value: string;
  label: string;
  // Why it cannot be, null if it can
  validate: (value: string) => string | null;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const error = draft.trim() === value ? null : validate(draft.trim());
  const commit = () => {
    if (!error && draft.trim() !== value) {
      onCommit(draft.trim());
    } else {
      setDraft(value);
    }
  };
  return (
    <>
      <input
        value={draft}
        aria-label={label}
        aria-invalid={error !== null}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft(value);
          }
        }}
      />
      {error && <p className="field-help error">{error}</p>}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export function NodeProperties({
  node,
  element,
  catalog,
  format,
  actions,
  onAttribute,
  onRenameAttribute,
  onSeal,
  onOpenTree,
  onClose,
}: {
  node: GraphNode;
  element: XmlNode;
  catalog: Catalog;
  format: 3 | 4;
  actions: NodeActions;
  // Its attribute's value (null: removed), typed (tag: one undo step) or not
  onAttribute: (name: string, value: string | null, typed?: boolean) => void;
  onRenameAttribute: (from: string, to: string) => void;
  // Done typing
  onSeal: () => void;
  onOpenTree: (id: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [adding, setAdding] = useState({ name: '', value: '' });
  const model = node.model?.model ?? null;
  const fields = nodeFields(node, element, catalog, format);
  const { tree } = fields;
  const addError = adding.name ? attributeProblem(adding.name, element, fields) : null;
  const add = () => {
    if (adding.name && !addError) {
      onAttribute(adding.name, adding.value);
      setAdding({ name: '', value: '' });
    }
  };

  return (
    <aside className="bt-details bte-properties" aria-label={`${node.type}: properties`}>
      <header className="bt-details-header">
        <KindIcon node={node} size={18} />
        <div className="bt-details-title">
          <strong>{node.type}</strong>
          <span>
            {kindLabel(node)} · {node.from ?? 'not in the libraries'}
          </span>
        </div>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <div className="bte-actions" role="toolbar" aria-label="What to do with it">
        <button type="button" className="icon-button" title="Move earlier (Alt+←)" aria-label="Move earlier" disabled={!actions.moveEarlier} onClick={() => actions.moveEarlier?.()}>
          <ArrowRightIcon width={16} height={16} style={{ transform: 'scaleX(-1)' }} />
        </button>
        <button type="button" className="icon-button" title="Move later (Alt+→)" aria-label="Move later" disabled={!actions.moveLater} onClick={() => actions.moveLater?.()}>
          <ArrowRightIcon width={16} height={16} />
        </button>
        <button type="button" className="icon-button" title="Duplicate (Ctrl+D)" aria-label="Duplicate" disabled={!actions.duplicate} onClick={() => actions.duplicate?.()}>
          <CopyIcon width={16} height={16} />
        </button>
        <span className="bte-actions-text">
          <button type="button" className="link-button" disabled={!actions.replace} onClick={() => actions.replace?.()} title="Another node of its kind in its place: its name, ports and children kept">
            Change
          </button>
          <button type="button" className="link-button" disabled={!actions.wrap} onClick={() => actions.wrap?.()} title="Put it under a new control node or decorator">
            Wrap
          </button>
          <button type="button" className="link-button" disabled={!actions.unwrap} onClick={() => actions.unwrap?.()} title="Delete it, its children in its place">
            Unwrap
          </button>
        </span>
        <button type="button" className="icon-button danger" title="Delete, with its children (Delete)" aria-label="Delete" onClick={() => actions.remove?.()}>
          <TrashIcon width={16} height={16} />
        </button>
      </div>
      <div className="bt-details-body">
        {node.problems.length > 0 && (
          <ul className="bte-problems">
            {node.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
        {model?.description && <p className="bt-muted bte-description">{model.description}</p>}
        <div className="field">
          <label className="field-label" htmlFor={`${id}-name`}>
            Name
          </label>
          <ValueInput
            id={`${id}-name`}
            value={fields.name.value}
            placeholder={fields.name.placeholder}
            onChange={(value) => onAttribute('name', value || null, true)}
            onDone={onSeal}
          />
        </div>
        {tree && (
          <div className="field">
            <label className="field-label" htmlFor={`${id}-tree`}>
              Tree
            </label>
            <div className="bte-row">
              <select id={`${id}-tree`} value={tree.value} onChange={(e) => onAttribute('ID', e.target.value)}>
                {tree.options.map((option) => (
                  <option key={option} value={option}>
                    {option || '—'}
                  </option>
                ))}
              </select>
              <button type="button" className="button" disabled={!tree.value} onClick={() => onOpenTree(tree.value)}>
                Open
              </button>
            </div>
            <label className="bte-check">
              <input type="checkbox" checked={tree.remap.on} onChange={(e) => onAttribute(tree.remap.attribute, e.target.checked ? 'true' : null)} />
              {tree.remap.label}
            </label>
          </div>
        )}
        {fields.ports.length > 0 && (
          <Section title="Ports">
            {fields.ports.map(({ model: port, value, placeholder }) => (
              <div key={port.name} className="field bte-port">
                <label className="field-label" htmlFor={`${id}-port-${port.name}`}>
                  <span className="bte-port-name">{port.name}</span>
                  <span className={`bte-direction ${port.direction}`}>{DIRECTIONS[port.direction]}</span>
                  {port.type && <span className="bt-muted bte-port-type">{port.type}</span>}
                </label>
                <ValueInput
                  id={`${id}-port-${port.name}`}
                  value={value}
                  placeholder={placeholder}
                  onChange={(typed) => onAttribute(port.name, typed || null, true)}
                  onDone={onSeal}
                />
                {port.description && <p className="field-help">{port.description}</p>}
              </div>
            ))}
          </Section>
        )}
        {fields.others.length > 0 && (
          <Section title={model ? 'Other attributes' : 'Attributes'}>
            {fields.others.map(({ name, value }) => (
              <div key={name} className="bte-attribute">
                <CommitInput
                  value={name}
                  label="Its name"
                  validate={(typed) => attributeProblem(typed, element, fields)}
                  onCommit={(typed) => onRenameAttribute(name, typed)}
                />
                <ValueInput value={value} label={`${name}: its value`} onChange={(typed) => onAttribute(name, typed, true)} onDone={onSeal} />
                <button type="button" className="icon-button" aria-label={`Remove ${name}`} title="Remove" onClick={() => onAttribute(name, null)}>
                  <CloseIcon width={14} height={14} />
                </button>
              </div>
            ))}
          </Section>
        )}
        <Section title="Add an attribute">
          <form
            className="bte-attribute"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input
              list={`${id}-suggestions`}
              placeholder="name"
              aria-label="The new attribute’s name"
              spellCheck={false}
              value={adding.name}
              onChange={(e) => setAdding((current) => ({ ...current, name: e.target.value.trim() }))}
            />
            <datalist id={`${id}-suggestions`}>
              {fields.suggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
            <input
              placeholder="value"
              aria-label="The new attribute’s value"
              spellCheck={false}
              value={adding.value}
              onChange={(e) => setAdding((current) => ({ ...current, value: e.target.value }))}
            />
            <button type="submit" className="icon-button" aria-label="Add" title="Add" disabled={!adding.name || addError !== null}>
              <PlusIcon width={16} height={16} />
            </button>
          </form>
          {addError && <p className="field-help error">{addError}</p>}
        </Section>
      </div>
    </aside>
  );
}

export function TreeProperties({
  id,
  isMain,
  trees,
  problems,
  onRename,
  onMain,
  onRemove,
  onClose,
}: {
  id: string;
  isMain: boolean;
  // The file's tree IDs
  trees: string[];
  problems: string[];
  onRename: (id: string) => void;
  onMain: () => void;
  // null: its only tree
  onRemove: (() => void) | null;
  onClose: () => void;
}) {
  return (
    <aside className="bt-details bte-properties" aria-label={`The tree ${id}: properties`}>
      <header className="bt-details-header">
        <TreeIcon className="bt-kind" width={18} height={18} />
        <div className="bt-details-title">
          <strong>{id || 'Unnamed tree'}</strong>
          <span>BehaviorTree{isMain ? ' · the main one' : ''}</span>
        </div>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          <CloseIcon width={16} height={16} />
        </button>
      </header>
      <div className="bt-details-body">
        {problems.length > 0 && (
          <ul className="bte-problems">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}
        <div className="field">
          <span className="field-label">ID</span>
          <CommitInput
            value={id}
            label="The tree’s ID"
            validate={(value) => treeIdProblem(value, trees)}
            onCommit={onRename}
          />
          <p className="field-help">Its subtrees and main_tree_to_execute follow</p>
        </div>
        <label className="bte-check">
          <input type="checkbox" checked={isMain} disabled={isMain || !id} onChange={onMain} />
          The main tree: the one BT.CPP runs (main_tree_to_execute)
        </label>
        {onRemove && (
          <button type="button" className="button danger" onClick={onRemove}>
            <TrashIcon width={16} height={16} /> Delete the tree
          </button>
        )}
      </div>
    </aside>
  );
}

// A node model to pick: to wrap a node in, to replace it with
export function NodePicker({
  title,
  items,
  kinds,
  onPick,
  onClose,
}: {
  title: string;
  items: PaletteItem[];
  kinds: BtNodeKind[];
  onPick: (model: BtNodeModel) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => groupItems(items, query, kinds).flatMap((group) => group.items), [items, kinds, query]);
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="modal-body bte-picker"
        onSubmit={(e) => {
          e.preventDefault();
          if (shown[0]) {
            onPick(shown[0].model);
          }
        }}
      >
        <input type="search" placeholder="Search" aria-label="Search" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
        <ul>
          {shown.map(({ model, library }) => (
            <li key={`${library}/${model.id}`}>
              <button type="button" className="bte-palette-item" title={model.description} onClick={() => onPick(model)}>
                <KindIcon node={{ kind: model.kind, type: model.id }} />
                <span className="bte-palette-name">{model.id}</span>
                <span className="bte-palette-library">{library}</span>
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="bt-muted">None</li>}
        </ul>
      </form>
    </Modal>
  );
}
