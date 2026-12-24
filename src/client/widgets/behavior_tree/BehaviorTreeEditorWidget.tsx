// The behavior tree editor (tree_editor.ts) on the page: a BT.CPP behavior
// tree's XML file of the robot, edited as a graph, a BehaviorTree at a time.
// Nodes come from a palette (BT.CPP's, Nav2's, the libraries' loaded, the
// file's), dragged where they go or added with the selection; they move by
// dragging, with their children, and are edited in a side panel: name, ports,
// attributes. Undo, redo, copy, paste; an XML view; subtrees opened by double
// click.

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { useDialogs } from '../../dialogs.tsx';
import { FileBrowser } from '../../editor/FileInput.tsx';
import {
  AppsIcon,
  ArrowRightIcon,
  CodeIcon,
  FitIcon,
  MoreIcon,
  PlusIcon,
  RedoIcon,
  SaveIcon,
  SlidersIcon,
  UndoIcon,
} from '../../icons.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { EditorGraph, type EditorGraphHandle } from './EditorGraph.tsx';
import { FileDialog, XmlView } from './EditorDialogs.tsx';
import { unsavedEditors } from './editor_state.ts';
import { NodePalette } from './NodePalette.tsx';
import { NodePicker, NodeProperties, TreeProperties } from './NodeProperties.tsx';
import { pickerKinds, type PaletteItem } from './palette.ts';
import type { Point } from './pan_zoom.ts';
import { KindIcon } from './parts.tsx';
import { behaviorTreeEditor, useTreeEditor, type BehaviorTreeEditorConfig } from './tree_editor.ts';

// Narrower than this, the palette covers the graph, and starts closed
const NARROW_PX = 620;
// The palette's width (.bte-palette), and how far it is resized: the graph
// beside it keeps some
const PALETTE_PX = 240;
const PALETTE_MIN_PX = 180;
const GRAPH_MIN_PX = 240;
// The properties' (.bt-details), with their margins; on narrower graphs they
// cover it, which has no room to be beside them
const PANEL_PX = 300 + 16;
const BESIDE_PANEL_PX = 240;
// The palette's width as resized, kept by the browser for all the editors
const PALETTE_WIDTH_KEY = 'tassello.behaviorTreeEditor.paletteWidth';

// A page leaving with changes not saved asks first
let guarding = false;
function guardUnload(): void {
  if (!guarding) {
    guarding = true;
    window.addEventListener('beforeunload', (event) => {
      if (unsavedEditors()) {
        event.preventDefault();
      }
    });
  }
}

function storedPaletteWidth(): number | null {
  try {
    const width = Number(localStorage.getItem(PALETTE_WIDTH_KEY));
    return width > 0 ? width : null;
  } catch {
    return null;
  }
}

function storePaletteWidth(width: number | null): void {
  try {
    if (width === null) {
      localStorage.removeItem(PALETTE_WIDTH_KEY);
    } else {
      localStorage.setItem(PALETTE_WIDTH_KEY, String(width));
    }
  } catch {
    // No storage: for this page only
  }
}

function BehaviorTreeEditorWidget({ config, instance, panelId }: WidgetProps<BehaviorTreeEditorConfig>) {
  const editor = useTreeEditor(config, `${panelId}/${instance.id}`, useDialogs());
  const { state, doc, text, trees, main, tree, catalog, graph, selectedIndex, node, element, actions, xmlView, setXmlView, dialog } = editor;
  const [width, setWidth] = useState(0);
  const [paletteOpen, setPaletteOpen] = useState<boolean | null>(null);
  // As resized (null: its default)
  const [paletteWidth, setPaletteWidth] = useState(storedPaletteWidth);
  const [menuOpen, setMenuOpen] = useState(false);
  // A node of the palette dragged: what, where on the page, and whether it
  // would go somewhere there
  const [dragged, setDragged] = useState<{ item: PaletteItem; at: Point; goes: boolean } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<EditorGraphHandle>(null);

  useEffect(guardUnload, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const narrow = width > 0 && width < NARROW_PX;
  const showPalette = !xmlView && doc !== null && (paletteOpen ?? !narrow);
  // Over the graph when narrow: as wide as it at most
  const paletteMax = width <= 0 ? Infinity : narrow ? width : Math.max(PALETTE_MIN_PX, width - GRAPH_MIN_PX);
  const clampPalette = (wanted: number) => Math.round(Math.min(Math.max(wanted, PALETTE_MIN_PX), paletteMax));
  const paletteShown = clampPalette(paletteWidth ?? PALETTE_PX);
  const canvasWidth = width - (showPalette && !narrow ? paletteShown : 0);
  const panelShown = !xmlView && graph !== null && selectedIndex !== null;
  const covered = panelShown && canvasWidth - PANEL_PX >= BESIDE_PANEL_PX ? PANEL_PX : 0;

  const add: typeof editor.add = (item, at) => {
    const added = editor.add(item, at);
    if (added && narrow) {
      setPaletteOpen(false);
    }
    return added;
  };
  const focusProperties = () => rootRef.current?.querySelector<HTMLInputElement>('.bte-properties input')?.focus();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === 's') {
      event.preventDefault();
      void editor.save();
      return;
    }
    if (target.closest('input, textarea, select, [role="dialog"]') || !doc) {
      return;
    }
    const run = (action: (() => void) | null | undefined) => {
      event.preventDefault();
      action?.();
    };
    if (mod && key === 'z') {
      run(event.shiftKey ? editor.redo : editor.undo);
    } else if (mod && key === 'y') {
      run(editor.redo);
    } else if (mod && key === 'c') {
      run(actions.copy);
    } else if (mod && key === 'x') {
      run(() => (actions.copy?.(), actions.remove?.()));
    } else if (mod && key === 'v') {
      run(editor.paste);
    } else if (mod && key === 'd') {
      run(actions.duplicate);
    } else if ((key === 'delete' || key === 'backspace') && node) {
      run(actions.remove);
    } else if (key === 'escape') {
      editor.setSelected(null);
    } else if ((key === 'f2' || key === 'enter') && node) {
      run(focusProperties);
    } else if (key.startsWith('arrow') && graph) {
      const vertical = config.direction === 'vertical';
      const [up, down, back, next] = vertical ? ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'] : ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'];
      const current = selectedIndex ?? 0;
      if (event.altKey) {
        run(key === back ? actions.moveEarlier : key === next ? actions.moveLater : null);
        return;
      }
      let to: number | undefined;
      if (key === up) {
        to = graph.nodes[current].parent >= 0 ? graph.nodes[current].parent : undefined;
      } else if (key === down) {
        to = editor.folded.has(graph.nodes[current].key) ? undefined : graph.children[current][0];
      } else if (current > 0) {
        const kin = graph.children[graph.nodes[current].parent];
        to = kin[kin.indexOf(current) + (key === back ? -1 : key === next ? 1 : 0)];
      }
      if (to !== undefined) {
        run(() => editor.select(graph.nodes[to].key));
      }
    }
  };

  let content;
  if (!state.path) {
    content = (
      <div className="widget-message bte-empty">
        <p>No tree file: open one of the robot, or make a new one. Its file can be set in edit mode too.</p>
        <div>
          <button type="button" className="button" onClick={() => editor.setDialog('open')}>
            Open…
          </button>{' '}
          <button type="button" className="button primary" onClick={() => editor.setDialog('new')}>
            New…
          </button>
        </div>
      </div>
    );
  } else if (text !== null && (xmlView || !doc)) {
    content = <XmlView text={text} onDocument={editor.setDocument} onDone={editor.seal} />;
  } else if (!doc) {
    content = <div className="widget-message">{state.error ?? 'Reading the tree…'}</div>;
  } else if (!graph) {
    content = (
      <div className="widget-message bte-empty">
        <p>No BehaviorTree in this file.</p>
        <button type="button" className="button primary" onClick={() => void editor.newTree()}>
          Add a tree
        </button>
      </div>
    );
  } else {
    content = (
      <EditorGraph
        ref={graphRef}
        graph={graph}
        version={`${state.path}#${tree?.key}`}
        direction={config.direction}
        showPorts={editor.showPorts}
        folded={editor.folded}
        selected={editor.selected}
        focus={editor.focus}
        fitRequest={editor.fitRequest}
        covered={covered}
        onSelect={editor.setSelected}
        onOpen={(key) => editor.openNode(key) || (key !== graph.nodes[0].key && focusProperties())}
        onFold={editor.fold}
        onMove={editor.move}
      />
    );
  }

  let panel = null;
  if (panelShown && graph && catalog) {
    if (selectedIndex === 0 && tree) {
      panel = (
        <TreeProperties
          id={tree.id}
          isMain={main?.key === tree.key}
          trees={trees.filter((entry) => entry.key !== tree.key).map((entry) => entry.id)}
          problems={graph.nodes[0].problems}
          onRename={editor.renameTree}
          onMain={editor.makeMain}
          onRemove={editor.removeTree}
          onClose={() => editor.setSelected(null)}
        />
      );
    } else if (node && element) {
      panel = (
        <NodeProperties
          key={node.key}
          node={node}
          element={element}
          catalog={catalog}
          format={editor.format}
          actions={actions}
          onAttribute={editor.setAttribute}
          onRenameAttribute={editor.renameAttribute}
          onSeal={editor.seal}
          onOpenTree={(id) => void editor.openTree(id)}
          onClose={() => editor.setSelected(null)}
        />
      );
    }
  }

  return (
    <div ref={rootRef} className="bt bte" tabIndex={-1} onKeyDown={onKeyDown}>
      {editor.banners.map((banner) => (
        <div key={banner.text} className={`bt-banner ${banner.tone} bte-banner`} title={banner.text}>
          <span>{banner.text}</span>
          {banner.actions?.map((action) => (
            <button
              key={action.label}
              type="button"
              className="link-button"
              disabled={action.disabled}
              onClick={() => {
                action.run();
                // The banner goes: the keys still the editor's
                rootRef.current?.focus({ preventScroll: true });
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      ))}
      <div className="bte-toolbar" role="toolbar" aria-label="Editor">
        <button
          type="button"
          className="overlay-button"
          aria-pressed={showPalette}
          title="The nodes to add"
          aria-label="The nodes to add"
          disabled={!doc || xmlView}
          onClick={() => setPaletteOpen(!showPalette)}
        >
          <AppsIcon width={17} height={17} />
        </button>
        {editor.back && (
          <button type="button" className="overlay-button" title="Back to the tree it was opened from" aria-label="Back" onClick={editor.back}>
            <ArrowRightIcon width={17} height={17} style={{ transform: 'scaleX(-1)' }} />
          </button>
        )}
        <select
          className="bte-tree-select"
          aria-label="The tree shown"
          value={tree?.key ?? ''}
          disabled={trees.length === 0 || xmlView}
          onChange={(e) => editor.showTree(Number(e.target.value))}
        >
          {trees.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.id || 'Unnamed tree'}
              {entry.key === main?.key ? ' (main)' : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="overlay-button"
          title="New tree"
          aria-label="New tree"
          disabled={!doc || xmlView}
          onClick={() => void editor.newTree()}
        >
          <PlusIcon width={17} height={17} />
        </button>
        <span className="overlay-separator" />
        <button type="button" className="overlay-button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!editor.undo} onClick={() => editor.undo?.()}>
          <UndoIcon width={17} height={17} />
        </button>
        <button type="button" className="overlay-button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!editor.redo} onClick={() => editor.redo?.()}>
          <RedoIcon width={17} height={17} />
        </button>
        <span className="overlay-separator bte-wide" />
        <button
          type="button"
          className="overlay-button bte-wide"
          title="Fit the tree"
          aria-label="Fit the tree"
          disabled={!graph || xmlView}
          onClick={editor.fit}
        >
          <FitIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className="overlay-button bte-wide"
          aria-pressed={editor.showPorts}
          title="The ports on the nodes"
          aria-label="The ports on the nodes"
          disabled={!graph || xmlView}
          onClick={() => editor.setShowPorts((on) => !on)}
        >
          <SlidersIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className="overlay-button bte-wide"
          aria-pressed={xmlView}
          title="The XML"
          aria-label="The XML"
          disabled={text === null}
          onClick={() => setXmlView((on) => !on)}
        >
          <CodeIcon width={17} height={17} />
        </button>
        <span className="bte-toolbar-end" />
        <button
          type="button"
          className={`button bte-save${editor.dirty ? ' primary' : ''}`}
          disabled={!editor.dirty || editor.saving || state.readOnly !== null}
          title={state.readOnly ?? 'Save (Ctrl+S)'}
          onClick={() => void editor.save()}
        >
          <SaveIcon width={16} height={16} />
          <span className="bte-save-label">Save</span>
        </button>
        <div className="menu">
          <button type="button" className="overlay-button" aria-label="File" title="File" aria-expanded={menuOpen} onClick={() => setMenuOpen((on) => !on)}>
            <MoreIcon width={17} height={17} />
          </button>
          {menuOpen && (
            <>
              <div className="menu-backdrop" onPointerDown={() => setMenuOpen(false)} />
              <div className="menu-list" role="menu" onClick={() => setMenuOpen(false)}>
                {editor.menu.map((item) => (
                  <button key={item.label} type="button" role="menuitem" className={item.narrow ? 'bte-narrow' : undefined} disabled={item.disabled} onClick={item.run}>
                    {item.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div className={`bte-body${narrow ? ' narrow' : ''}`}>
        {showPalette && (
          <NodePalette
            items={editor.items}
            libraries={editor.libraries}
            warnings={editor.warnings}
            width={paletteShown}
            minWidth={PALETTE_MIN_PX}
            maxWidth={Number.isFinite(paletteMax) ? paletteMax : paletteShown}
            onAdd={(item) => add(item)}
            onDrag={(item, at, overPalette) => {
              const target = graphRef.current?.dragNew(overPalette ? null : at) ?? null;
              setDragged({ item, at, goes: target !== null });
            }}
            onDrop={(item, at) => {
              const target = at ? (graphRef.current?.dragNew(at) ?? null) : null;
              graphRef.current?.dragNew(null);
              setDragged(null);
              if (target) {
                add(item, target);
              }
            }}
            onResize={(wanted, done) => {
              const next = wanted === null ? null : clampPalette(wanted);
              setPaletteWidth(next);
              if (done) {
                storePaletteWidth(next);
              }
            }}
            onLoadLibrary={() => editor.setDialog('library')}
            onRemoveLibrary={editor.removeLibrary}
            onClose={() => setPaletteOpen(false)}
          />
        )}
        <div className="bt-main bte-canvas" onDoubleClick={() => graphRef.current?.tapAgain()}>
          {content}
          {panel}
        </div>
      </div>
      <div className={`bt-status ${editor.status.tone}`} title={state.path || undefined}>
        <span className="bt-dot" aria-hidden="true" />
        <span className="bt-status-text">{editor.status.text}</span>
        {editor.problems > 0 && !xmlView && (
          <button type="button" className="bte-problems-chip" onClick={editor.nextProblem} title="Show the next">
            {editor.problems} {editor.problems === 1 ? 'problem' : 'problems'}
          </button>
        )}
      </div>
      {dragged && (
        <div className={`bt-node bte-palette-ghost${dragged.goes ? '' : ' nowhere'}`} style={{ left: dragged.at.x + 12, top: dragged.at.y + 8 }}>
          <div className="bt-node-head">
            <KindIcon node={{ kind: dragged.item.model.kind, type: dragged.item.model.id }} />
            <span className="bt-node-type">{dragged.item.model.id}</span>
          </div>
        </div>
      )}
      {editor.picker && node && (
        <NodePicker
          title={editor.picker === 'wrap' ? `Wrap ${node.type} in` : `Replace ${node.type} with`}
          items={editor.items}
          kinds={pickerKinds(editor.picker, node.kind)}
          onPick={editor.pick}
          onClose={editor.closePicker}
        />
      )}
      {(dialog === 'open' || dialog === 'library') && (
        <FileBrowser kind="behavior-tree" start={editor.openFrom} onChoose={editor.chosen} onClose={() => editor.setDialog(null)} />
      )}
      {(dialog === 'new' || dialog === 'save-as') && (
        <FileDialog mode={dialog} initial={editor.saveAsPath} text={text ?? ''} onSaved={editor.saved} onClose={() => editor.setDialog(null)} />
      )}
    </div>
  );
}

export const behaviorTreeEditorWidget = defineWidget<BehaviorTreeEditorConfig>({ ...behaviorTreeEditor, component: BehaviorTreeEditorWidget });
