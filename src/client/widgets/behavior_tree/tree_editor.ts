// The behavior tree editor, the page's and the phones': its settings, the
// file and its trees, the node selected and what can be done with it, the
// libraries loaded, and what its menus and dialogs do.
//
// The server reads the file, and again whenever it changes, for every viewer
// (src/server/behavior_tree_files.ts); a save writes only what changed, and
// only over the version read: changes on the robot are never lost unseen.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import type { BtNodeModel } from '../../../shared/bt_nodes.ts';
import type { BehaviorTreeModels } from '../../../shared/protocol.ts';
import { scopedKey } from '../../../shared/robots.ts';
import { downloadText } from '../../download.ts';
import { TreeEditIcon } from '../../icons.tsx';
import type { MenuItem } from '../../menu.ts';
import { notify } from '../../notifications.tsx';
import { useConnection, useTarget } from '../../target.tsx';
import type { Questions } from '../file_manager/operations.ts';
import { baseName } from '../rosbags/model.ts';
import type { WidgetBase } from '../types.ts';
import {
  addTree,
  behaviorTrees,
  buildCatalog,
  canUnwrap,
  freeTreeId,
  insertionPoint,
  mainTree,
  newNode,
  removeTree,
  renameTree,
  setMainTree,
  treeFormat,
  treeGraph,
  withType,
  type DropTarget,
} from './editor_model.ts';
import { documentText, editorReducer, editorSessions, initialState, isDirty } from './editor_state.ts';
import type { Direction } from './layout.ts';
import { paletteItems, type PaletteItem } from './palette.ts';
import {
  cloneNode,
  insertNode,
  locate,
  moveNode,
  removeNode,
  renameAttribute,
  replaceNode,
  setAttribute,
  unwrapNode,
  wrapNode,
  writeDocument,
  type XmlDocument,
  type XmlNode,
} from './xml_document.ts';

export interface BehaviorTreeEditorConfig {
  tree: string;
  libraries: string;
  direction: Direction;
  showPorts: boolean;
}

export const behaviorTreeEditor: WidgetBase<BehaviorTreeEditorConfig> = {
  type: 'behavior-tree-editor',
  name: 'Behavior Tree Editor',
  description: 'Edits a behavior tree’s XML file of the robot as a graph: nodes from palettes, ports, subtrees.',
  icon: TreeEditIcon,
  defaultSize: { w: 10, h: 7 },
  minSize: { w: 4, h: 4 },
  roomy: true,
  properties: [
    {
      key: 'tree',
      label: 'Tree file',
      kind: 'behavior-tree',
      default: '',
      placeholder: '~/behavior_trees/main.xml',
      help: 'The XML file it opens (/…, ~/…, package://…): its toolbar opens others, and makes new ones. Uploads are saved as robot files',
    },
    {
      key: 'libraries',
      label: 'Node libraries',
      kind: 'text',
      default: '',
      placeholder: '~/my_robot/behavior_trees/my_nodes.xml\npackage://my_robot_bt/nodes.xml',
      help: 'XML files of TreeNodesModel (as Groot exports them), one a line: their nodes join the palette, besides BT.CPP’s, Nav2’s and the file’s',
    },
    {
      key: 'direction',
      label: 'Graph direction',
      kind: 'select',
      default: 'vertical',
      options: [
        { value: 'vertical', label: 'Top to bottom' },
        { value: 'horizontal', label: 'Left to right' },
      ],
    },
    {
      key: 'showPorts',
      label: 'Show the ports in the graph',
      kind: 'boolean',
      default: false,
      help: 'The toolbar switches them; the side panel edits them',
    },
  ],
};

// Libraries loaded in a page, by widget and robot: kept by the browser
const LIBRARIES_KEY = 'tassello.behaviorTreeEditor.libraries';
const NO_ROOM = 'No node of this tree takes another child: wrap one in a control node first';

// Copied or cut: pasted into any editor of the page
let clipboard: XmlNode | null = null;

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function allLibraries(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(LIBRARIES_KEY) ?? '{}') as Record<string, string[]>;
  } catch {
    return {};
  }
}

function storedLibraries(key: string): string[] {
  const stored = allLibraries()[key];
  return Array.isArray(stored) ? stored : [];
}

function storeLibraries(key: string, libraries: string[]): void {
  const stored = allLibraries();
  if (libraries.length > 0) {
    stored[key] = libraries;
  } else {
    delete stored[key];
  }
  try {
    localStorage.setItem(LIBRARIES_KEY, JSON.stringify(stored));
  } catch {
    // No storage: for this page only
  }
}

// The XML of a node alone, for the system's clipboard
function nodeXml(document: XmlDocument, node: XmlNode): string {
  return writeDocument({ ...document, prolog: '', epilog: '', root: { ...node, source: null } });
}

export interface NodeActions {
  // null: not possible
  moveEarlier: (() => void) | null;
  moveLater: (() => void) | null;
  duplicate: (() => void) | null;
  wrap: (() => void) | null;
  unwrap: (() => void) | null;
  replace: (() => void) | null;
  remove: (() => void) | null;
  copy: (() => void) | null;
}

export interface Banner {
  text: string;
  tone: 'error' | 'warning';
  actions?: { label: string; run: () => void; disabled?: boolean }[];
}

export type EditorDialog = 'open' | 'new' | 'save-as' | 'library';

// id: of the widget, in its panel
export function useTreeEditor(config: BehaviorTreeEditorConfig, id: string, ask: Questions) {
  const connection = useConnection();
  const target = useTarget();
  // Its session and libraries, by robot: this server's under the key of before
  const sessionKey = scopedKey(id, target, 'robot');
  const configPath = config.tree.trim();
  const [session] = useState(() => {
    const kept = editorSessions.get(sessionKey);
    return kept?.config === configPath ? kept : { config: configPath, state: initialState(configPath), libraries: storedLibraries(sessionKey) };
  });
  const [state, dispatch] = useReducer(editorReducer, session.state);
  const [extraLibraries, setExtraLibraries] = useState(session.libraries);
  const [models, setModels] = useState<BehaviorTreeModels | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<number>>(new Set());
  const [focus, setFocus] = useState<{ key: number; seq: number } | null>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const [showPorts, setShowPorts] = useState(config.showPorts);
  const [xmlView, setXmlView] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<EditorDialog | null>(null);
  const [picker, setPicker] = useState<'wrap' | 'replace' | null>(null);
  // Trees opened from their subtrees, to go back to
  const [trail, setTrail] = useState<number[]>([]);
  const startedFrom = useRef(session.config);

  // The widget's file changed (edit mode): it, from the start
  useEffect(() => {
    if (configPath !== startedFrom.current) {
      startedFrom.current = configPath;
      dispatch({ type: 'open', path: configPath });
    }
  }, [configPath]);

  useEffect(() => {
    editorSessions.set(sessionKey, { config: startedFrom.current, state, libraries: extraLibraries });
  }, [sessionKey, state, extraLibraries]);

  const libraries = useMemo(() => [...new Set([...lines(config.libraries), ...extraLibraries])], [config.libraries, extraLibraries]);
  const librariesKey = libraries.join('\n');
  useEffect(() => {
    if (!state.path) {
      return;
    }
    return connection.subscribeBehaviorTreeFile(
      { path: state.path, libraries: librariesKey ? librariesKey.split('\n') : [] },
      { file: (file) => dispatch({ type: 'file', file }), models: setModels },
    );
  }, [connection, state.path, state.opened, librariesKey]);

  const { document: doc } = state;
  const format = doc ? treeFormat(doc) : 4;
  const trees = useMemo(() => (doc ? behaviorTrees(doc) : []), [doc]);
  const main = useMemo(() => (doc ? mainTree(doc) : undefined), [doc]);
  const tree = trees.find((entry) => entry.key === state.tree) ?? main;
  const catalog = useMemo(() => (doc ? buildCatalog(doc, models?.libraries ?? [], models?.trees ?? []) : null), [doc, models]);
  const graph = useMemo(() => (tree && catalog ? treeGraph(tree.node, catalog) : null), [tree, catalog]);
  const indices = useMemo(() => new Map(graph?.nodes.map((node, index) => [node.key, index]) ?? []), [graph]);
  const selectedIndex = selected === null ? null : (indices.get(selected) ?? null);
  const dirty = isDirty(state);
  const items = useMemo(() => (catalog ? paletteItems(catalog, trees, tree?.id) : []), [catalog, trees, tree?.id]);

  // Another tree, another document: what was chosen of it goes
  useEffect(() => {
    setFolded(new Set());
    setTrail((current) => current.filter((key) => trees.some((entry) => entry.key === key)));
  }, [tree?.key]);

  const bringIntoView = (key: number) => setFocus((current) => ({ key, seq: (current?.seq ?? 0) + 1 }));
  const select = (key: number) => {
    setSelected(key);
    bringIntoView(key);
  };

  const edit = useCallback((next: XmlDocument, options: { tag?: string; select?: number | null; tree?: number } = {}) => {
    dispatch({ type: 'edit', document: next, tag: options.tag, tree: options.tree });
    if (options.select !== undefined) {
      setSelected(options.select);
      if (options.select !== null) {
        bringIntoView(options.select);
      }
    }
  }, []);
  // Done typing: the next change is another undo step
  const seal = () => dispatch({ type: 'seal' });

  const save = async () => {
    if (!doc || saving || !dirty) {
      return;
    }
    if (state.readOnly) {
      notify(`${state.readOnly}: Save as…`, 'error');
      return;
    }
    const text = documentText(doc);
    setSaving(true);
    try {
      const result = await connection.saveBehaviorTreeFile(state.path, text, state.base);
      if (result.conflict) {
        dispatch({ type: 'conflict', version: result.version });
        notify('Not saved: the file changed on the robot since it was read', 'error');
      } else {
        dispatch({ type: 'saved', text, version: result.version });
        notify(`Saved ${baseName(state.path)}`);
      }
    } catch (e) {
      notify(`Could not save ${state.path}: ${e instanceof Error ? e.message : e}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const discarding = (message: string) =>
    ask.confirm({ title: 'Discard the changes?', message, confirmLabel: 'Discard them', danger: true });
  // Another file: the changes to this one are lost, if the user agrees
  const open = async (path: string) => {
    if (dirty && !(await discarding(`${baseName(state.path)} has changes not saved.`))) {
      return;
    }
    setSelected(null);
    setTrail([]);
    dispatch({ type: 'open', path });
  };
  const discard = async () => {
    if (await discarding('The file is read again from the robot.')) {
      setSelected(null);
      dispatch({ type: 'open', path: state.path });
    }
  };

  // Where a node added with the selection goes
  const place = graph ? insertionPoint(graph, selectedIndex) : null;
  const insert = (node: XmlNode, at: { parent: number; index: number } | null = place): boolean => {
    if (!doc || !graph) {
      return false;
    }
    if (!at) {
      notify(NO_ROOM, 'error');
      return false;
    }
    edit(insertNode(doc, graph.nodes[at.parent].key, at.index, node), { select: node.key });
    return true;
  };
  const add = (item: PaletteItem, at?: DropTarget): boolean => insert(newNode(item.model, format), at);
  const paste = () => void (clipboard && insert(cloneNode(clipboard)));
  const [, setCopied] = useState(0);

  const move = (key: number, { parent, index }: { parent: number; index: number }) => {
    const moved = doc && graph && moveNode(doc, key, graph.nodes[parent].key, index);
    if (moved) {
      edit(moved, { select: key });
    }
  };

  // Of the node selected, what can be done with it
  const node = graph && selectedIndex !== null && selectedIndex > 0 ? graph.nodes[selectedIndex] : null;
  const element = node && doc ? (locate(doc, node.key)?.node ?? null) : null;
  const parent = node ? node.parent : -1;
  const siblings = graph && parent >= 0 ? graph.children[parent] : [];
  const position = node ? siblings.indexOf(selectedIndex!) : -1;
  const parentRoom = graph && parent >= 0 ? graph.nodes[parent].capacity > siblings.length : false;
  const actions: NodeActions = {
    moveEarlier: node && position > 0 ? () => move(node.key, { parent, index: position - 1 }) : null,
    moveLater: node && position >= 0 && position < siblings.length - 1 ? () => move(node.key, { parent, index: position + 2 }) : null,
    duplicate: element && parentRoom ? () => insert(cloneNode(element), { parent, index: position + 1 }) : null,
    wrap: node ? () => setPicker('wrap') : null,
    replace: node && node.kind !== 'subtree' ? () => setPicker('replace') : null,
    unwrap:
      doc && node && graph && canUnwrap(graph, selectedIndex!)
        ? () => edit(unwrapNode(doc, node.key), { select: graph.nodes[graph.children[selectedIndex!][0]].key })
        : null,
    remove: doc && node && graph ? () => edit(removeNode(doc, node.key), { select: graph.nodes[parent].key }) : null,
    copy:
      doc && element
        ? () => {
            clipboard = element;
            setCopied((n) => n + 1);
            void navigator.clipboard?.writeText(nodeXml(doc, element)).catch(() => {});
          }
        : null,
  };

  // The node picked to wrap the selected one in, or to replace it with
  const pick = (model: BtNodeModel) => {
    setPicker(null);
    if (!doc || !node || !element) {
      return;
    }
    if (picker === 'wrap') {
      const wrapper = newNode(model, format);
      edit(wrapNode(doc, node.key, wrapper), { select: wrapper.key });
    } else {
      edit(replaceNode(doc, element.key, withType(element, model, format)), { select: element.key });
    }
  };

  const showTree = (key: number, from: number[] = []) => {
    setSelected(null);
    setTrail(from);
    dispatch({ type: 'tree', key });
  };
  // The tree of the ID: this file's, or its include's, opened
  const openTree = async (treeId: string) => {
    const found = trees.find((entry) => entry.id === treeId);
    if (found && tree) {
      showTree(found.key, [...trail, tree.key]);
      return;
    }
    const file = catalog?.treeFiles.get(treeId);
    if (file) {
      await open(file);
    } else {
      notify(`No tree ${treeId}, in the file nor its includes`, 'error');
    }
  };

  const newTree = async () => {
    if (!doc) {
      return;
    }
    const given = await ask.prompt({ title: 'New tree', label: 'Its ID', initial: freeTreeId(doc, 'Subtree'), confirmLabel: 'Add' });
    if (!given) {
      return;
    }
    if (trees.some((entry) => entry.id === given)) {
      notify(`There is a tree ${given} already`, 'error');
      return;
    }
    const added = addTree(doc, given);
    setSelected(null);
    edit(added.document, { tree: added.key });
  };

  // Problems of the tree shown, in turn
  const problemNodes = graph ? graph.nodes.flatMap((graphNode, index) => (graphNode.problems.length > 0 ? [index] : [])) : [];
  const nextProblem = () => {
    if (graph && problemNodes.length > 0) {
      select(graph.nodes[problemNodes.find((index) => index > (selectedIndex ?? -1)) ?? problemNodes[0]].key);
    }
  };

  const setLibraries = (next: string[]) => {
    setExtraLibraries(next);
    storeLibraries(sessionKey, next);
  };

  const banners: Banner[] = [];
  if (state.error && (doc || state.savedText !== null)) {
    banners.push({ text: state.error, tone: 'error' });
  }
  if (state.external) {
    banners.push({
      text: state.external.text === null ? 'Not saved: the file changed on the robot since it was read' : 'The file changed on the robot, and this one has changes',
      tone: 'warning',
      actions: [
        { label: 'Load it', run: () => dispatch({ type: 'reload' }), disabled: state.external.text === null },
        { label: 'Keep mine', run: () => dispatch({ type: 'keep' }) },
      ],
    });
  }

  const name = baseName(state.path);
  const status: { text: string; tone: 'idle' | 'running' | 'changed' | 'success' } = !state.path
    ? { text: 'No file', tone: 'idle' }
    : saving
      ? { text: `Saving ${name}…`, tone: 'running' }
      : dirty
        ? { text: `${name} · changed`, tone: 'changed' }
        : state.readOnly && doc
          ? { text: `${name} · read-only: ${state.readOnly}`, tone: 'idle' }
          : { text: doc ? `${name} · saved` : name, tone: doc ? 'success' : 'idle' };

  // The file as text, to edit: the document's, or what is not XML
  const text = doc ? documentText(doc) : state.savedText;
  const menu: MenuItem[] = [
    // The toolbar's, when it has no room for them
    { label: 'Fit the tree', narrow: true, disabled: !graph || xmlView, run: () => setFitRequest((n) => n + 1) },
    { label: showPorts ? 'Hide the ports' : 'Show the ports', narrow: true, disabled: !graph || xmlView, run: () => setShowPorts((on) => !on) },
    { label: xmlView ? 'Back to the graph' : 'The XML', narrow: true, disabled: text === null, run: () => setXmlView((on) => !on) },
    { label: 'Open…', run: () => setDialog('open') },
    { label: 'New file…', run: () => setDialog('new') },
    { label: 'Save as…', disabled: !doc, run: () => setDialog('save-as') },
    { label: 'Download', disabled: !doc, run: () => doc && downloadText(name || 'tree.xml', documentText(doc), 'application/xml') },
    { label: 'Discard the changes', disabled: !dirty, run: () => void discard() },
  ];

  const known = state.path.startsWith('/') || state.path.startsWith('~/');
  return {
    state,
    doc,
    text,
    format,
    trees,
    main,
    tree,
    catalog,
    graph,
    dirty,
    saving,
    save,
    status,
    banners,
    menu,
    undo: state.past.length > 0 ? () => dispatch({ type: 'undo' }) : null,
    redo: state.future.length > 0 ? () => dispatch({ type: 'redo' }) : null,

    // ── What is shown ──
    xmlView,
    setXmlView,
    showPorts,
    setShowPorts,
    fitRequest,
    fit: () => setFitRequest((n) => n + 1),
    folded,
    fold: (key: number) =>
      setFolded((current) => {
        const next = new Set(current);
        if (!next.delete(key)) {
          next.add(key);
        }
        return next;
      }),
    focus,
    showTree,
    openTree,
    newTree,
    back: trail.length > 0 ? () => showTree(trail.at(-1)!, trail.slice(0, -1)) : null,
    problems: problemNodes.length,
    nextProblem,

    // ── What is selected ──
    // By key, in view with select
    selected,
    setSelected,
    select,
    // In the graph: 0 is the tree itself, of which there is no node
    selectedIndex,
    node,
    element,
    actions,
    move,
    // Opened by a double click: the subtree's tree; false: no subtree
    openNode: (key: number): boolean => {
      const opened = graph?.nodes[indices.get(key) ?? -1];
      if (opened?.kind === 'subtree' && opened.ports.ID) {
        void openTree(opened.ports.ID);
        return true;
      }
      return false;
    },
    setAttribute: (attribute: string, value: string | null, typed = false) =>
      doc && node && edit(setAttribute(doc, node.key, attribute, value), typed ? { tag: `${node.key}:${attribute}` } : {}),
    renameAttribute: (from: string, to: string) => doc && node && edit(renameAttribute(doc, node.key, from, to)),
    renameTree: (to: string) => doc && tree && edit(renameTree(doc, tree.key, to)),
    makeMain: () => doc && tree && edit(setMainTree(doc, tree.id)),
    // null: its only tree
    removeTree:
      doc && tree && trees.length > 1
        ? () => {
            setSelected(null);
            edit(removeTree(doc, tree.key), { tree: trees.find((entry) => entry.key !== tree.key)!.key });
          }
        : null,
    setDocument: (document: XmlDocument) => edit(document, { tag: 'xml' }),
    seal,

    // ── The nodes to add ──
    items,
    // Whether it was
    add,
    place,
    paste,
    canPaste: clipboard !== null,
    libraries: libraries.map((path) => ({ path, removable: extraLibraries.includes(path) && !lines(config.libraries).includes(path) })),
    warnings: models?.warnings ?? [],
    removeLibrary: (path: string) => setLibraries(extraLibraries.filter((entry) => entry !== path)),
    picker,
    pick,
    closePicker: () => setPicker(null),

    // ── The dialogs: a file or a library to open, a file to make ──
    dialog,
    setDialog,
    openFrom: known ? state.path : '~',
    chosen: (path: string) => {
      setDialog(null);
      if (dialog === 'open') {
        void open(path);
      } else if (!libraries.includes(path)) {
        setLibraries([...extraLibraries, path]);
      }
    },
    saveAsPath:
      dialog === 'new'
        ? `${known ? state.path.replace(/\/[^/]*$/, '') : '~'}/behavior_tree.xml`
        : known
          ? state.path.replace(/(\.xml)?$/i, '_copy.xml')
          : `~/${name}`,
    saved: (path: string, written: string, version: string) => {
      setDialog(null);
      if (dialog === 'save-as') {
        dispatch({ type: 'saved', text: written, version, path });
        notify(`Saved as ${path}`);
      } else {
        void open(path);
      }
    },
  };
}

export type TreeEditor = ReturnType<typeof useTreeEditor>;
