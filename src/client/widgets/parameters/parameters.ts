// Nodes' parameters, as rqt_reconfigure and ros2 param show them: the nodes
// of the graph, and the parameters of the one chosen, grouped by their
// prefixes, each edited in place with an editor of its type and range; their
// descriptions, constraints and ranges (ros2 param describe); new ones added
// and undeclared ones deleted (ros2 param set, delete); all of them dumped as
// YAML, downloaded or saved on the robot (dump), and loaded from a YAML file
// of the robot or of this device (load). Changes made elsewhere show as they
// come: the server follows /parameter_events (see src/server/parameters.ts).

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';

import type { ParamInfo, ParamResult, ParamType, ParamValue } from '../../../shared/parameters.ts';
import { ApiError } from '../../api.ts';
import type { Dialogs } from '../../dialogs.tsx';
import { downloadText } from '../../download.ts';
import { SlidersIcon } from '../../icons.tsx';
import type { MenuItem } from '../../menu.ts';
import { notify } from '../../notifications.tsx';
import { useApi, useConnection, useGraph } from '../../target.tsx';
import { copyText } from '../file_manager/folders.ts';
import { textMatch } from '../logs/model.ts';
import type { WidgetBase } from '../types.ts';
import { inferValue, isHiddenNode, paramRows, parseValueText, rangeText, typeName, valueText } from './model.ts';

export interface ParametersConfig {
  node: string;
  filter: string;
  readOnly: boolean;
}

function nodeName(node: string): string {
  const trimmed = node.trim().replace(/\/+$/, '');
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function copy(text: string, what: string): void {
  copyText(text).then(
    () => notify(`Copied ${what}`),
    (e: unknown) => notify(`Could not copy ${what}: ${e instanceof Error ? e.message : e}`, 'error'),
  );
}

// /robot1/amcl: robot1__amcl.yaml
function fileName(node: string): string {
  return `${node.replace(/^\//, '').replace(/\//g, '__') || 'node'}.yaml`;
}

// What the node said of a parameter, by name
export function paramFacts({ name, value, descriptor: d }: ParamInfo): { name: string; value: string; prose?: boolean }[] {
  const range = rangeText(d);
  return [
    { name: 'Name', value: name },
    { name: 'Type', value: `${typeName(value.type)}${d?.dynamicTyping ? ' (dynamic: may change type)' : ''}` },
    ...(d?.description ? [{ name: 'Description', value: d.description, prose: true }] : []),
    ...(range ? [{ name: 'Range', value: range }] : []),
    ...(d?.additionalConstraints ? [{ name: 'Constraints', value: d.additionalConstraints, prose: true }] : []),
    ...(d?.readOnly ? [{ name: 'Read only', value: 'Set when the node starts, not after', prose: true }] : []),
    ...(d ? [] : [{ name: 'Descriptor', value: 'The node did not describe it', prose: true }]),
  ];
}

// A parameter's value, edited in place: committed on Enter or when left
// (sliders and switches at once); its text kept while being edited, else
// following the value as it changes elsewhere, and back to it when the node
// refuses the new one. onCommit resolves with whether the node took it.
export function useValueDraft(param: ParamInfo, onCommit: (value: ParamValue) => Promise<boolean>) {
  const { value, descriptor } = param;
  const text = valueText(value);
  const [draft, setDraft] = useState(text);
  const [invalid, setInvalid] = useState<string | null>(null);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) {
      setDraft(text);
      setInvalid(null);
    }
  }, [text]);

  const commit = (next = draft) => {
    editing.current = false;
    if (next === text) {
      setInvalid(null);
      return;
    }
    const parsed = parseValueText(next, value.type);
    if ('error' in parsed) {
      setInvalid(parsed.error);
      return;
    }
    setInvalid(null);
    void onCommit(parsed.value).then((taken) => {
      if (!taken && !editing.current) {
        setDraft(text);
      }
    });
  };

  const range = descriptor?.range;
  const numeric = value.type === 'integer' || value.type === 'double';
  const slider =
    range && numeric && Number.isFinite(range.from) && Number.isFinite(range.to) && range.to > range.from;
  return {
    draft,
    invalid,
    commit,
    // By the user
    edit: (next: string) => {
      editing.current = true;
      setDraft(next);
      setInvalid(null);
    },
    focus: () => {
      editing.current = true;
    },
    cancel: () => {
      editing.current = false;
      setDraft(text);
      setInvalid(null);
    },
    numeric,
    slider: slider ? { from: range.from, to: range.to, step: range.step || (value.type === 'integer' ? 1 : (range.to - range.from) / 1000) } : null,
  };
}

export function useAddForm(onAdd: (name: string, value: ParamValue) => Promise<boolean>, onClose: () => void) {
  const [name, setName] = useState('');
  const [type, setType] = useState<ParamType | 'auto'>('auto');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) {
      setError('A name');
      return;
    }
    let value: ParamValue;
    if (type === 'auto') {
      value = inferValue(text);
    } else {
      const parsed = parseValueText(text, type);
      if ('error' in parsed) {
        setError(parsed.error);
        return;
      }
      value = parsed.value;
    }
    setBusy(true);
    setError(null);
    if (await onAdd(name.trim(), value)) {
      onClose();
    }
    setBusy(false);
  };
  return { name, setName, type, setType, text, setText, error, busy, submit };
}

export const ADD_HINT = 'Nodes take parameters they did not declare only if they allow it.';

export function useParameters(config: ParametersConfig, dialogs: Dialogs) {
  const connection = useConnection();
  const api = useApi();
  const pinned = config.node.trim() ? nodeName(config.node) : '';
  const [chosenNode, setChosenNode] = useState('');
  const node = pinned || chosenNode;
  const [nodeFilter, setNodeFilter] = useState('');
  const [filterText, setFilterText] = useState(config.filter);
  const [params, setParams] = useState<Map<string, ParamInfo> | null>(null);
  const [status, setStatus] = useState<{ state: string; message: string }>({ state: 'waiting', message: '' });
  const [reload, setReload] = useState(0);
  const [folding, setFolding] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [results, setResults] = useState<{ title: string; failed: ParamResult[] } | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => setFilterText(config.filter), [config.filter]);
  const graph = useGraph(!pinned);

  // Another node: what was shown of the last one goes
  useEffect(() => {
    setParams(null);
    setExpanded(null);
    setErrors(new Map());
    setResults(null);
    setAdding(false);
    setFolding(new Map());
  }, [node]);

  useEffect(() => {
    if (!node) {
      return;
    }
    setStatus({ state: 'waiting', message: '' });
    return connection.subscribeParameters(node, {
      status: (state, message) => setStatus({ state, message }),
      update: (update) =>
        setParams((current) => {
          const next = new Map(update.reset ? [] : (current ?? []));
          for (const param of update.parameters) {
            next.set(param.name, param);
          }
          for (const name of update.deleted) {
            next.delete(name);
          }
          return next;
        }),
    });
  }, [connection, node, reload]);

  const nodes = useMemo(
    () =>
      (graph?.nodes ?? [])
        .filter((n) => !isHiddenNode(n))
        .filter((n) => !nodeFilter.trim() || n.toLowerCase().includes(nodeFilter.trim().toLowerCase())),
    [graph, nodeFilter],
  );

  const text = useDeferredValue(filterText);
  const match = useMemo(() => textMatch(text, false), [text]);
  const list = useMemo(() => [...(params?.values() ?? [])], [params]);
  const rows = useMemo(() => paramRows(list, match.test, folding), [list, match, folding]);

  const editable = !config.readOnly;

  const setValues = useCallback(
    async (changes: { name: string; value: ParamValue }[]): Promise<ParamResult[] | null> => {
      const names = changes.map((c) => c.name);
      setPending((current) => new Set([...current, ...names]));
      try {
        const answers = await connection.setParameters(node, changes);
        setErrors((current) => {
          const next = new Map(current);
          for (const answer of answers) {
            if (answer.successful) {
              next.delete(answer.name);
            } else {
              next.set(answer.name, answer.reason || 'The node refused it');
            }
          }
          return next;
        });
        return answers;
      } catch (e) {
        notify(`Could not set ${names.join(', ')}: ${e instanceof Error ? e.message : e}`, 'error');
        return null;
      } finally {
        setPending((current) => new Set([...current].filter((n) => !names.includes(n))));
      }
    },
    [connection, node],
  );

  const remove = async (param: ParamInfo) => {
    if (
      !(await dialogs.confirm({
        title: `Delete ${param.name}?`,
        message: `ros2 param delete ${node} ${param.name}: only parameters the node did not declare can be.`,
        confirmLabel: 'Delete',
        danger: true,
      }))
    ) {
      return;
    }
    const answers = await setValues([{ name: param.name, value: { type: 'not_set', value: null } }]);
    if (answers?.[0] && !answers[0].successful) {
      notify(`${param.name} not deleted: ${answers[0].reason}`, 'error');
    }
  };

  const add = async (name: string, value: ParamValue): Promise<boolean> => {
    const answers = await setValues([{ name, value }]);
    if (answers?.[0]?.successful) {
      notify(`${name} set`);
      setExpanded(name);
      return true;
    }
    if (answers?.[0]) {
      notify(`${name} not set: ${answers[0].reason}`, 'error');
    }
    return false;
  };

  const load = async (yaml: string, source: string) => {
    try {
      const answers = await connection.loadParameters(node, yaml);
      const failed = answers.filter((a) => !a.successful);
      const done = answers.length - failed.length;
      if (failed.length === 0) {
        notify(`Loaded ${done} parameter${done === 1 ? '' : 's'} from ${source}`);
        setResults(null);
      } else {
        setResults({ title: `Loaded ${done} of ${answers.length} parameters from ${source}`, failed });
      }
    } catch (e) {
      notify(`Could not load ${source}: ${e instanceof Error ? e.message : e}`, 'error');
    }
  };

  const dump = async (): Promise<string | null> => {
    try {
      return await connection.dumpParameters(node);
    } catch (e) {
      notify(`Could not dump the parameters: ${e instanceof Error ? e.message : e}`, 'error');
      return null;
    }
  };

  const saveOnRobot = async () => {
    const path = await dialogs.prompt({
      title: `Save the parameters of ${node}`,
      label: 'File on the robot',
      initial: `~/${fileName(node)}`,
      confirmLabel: 'Save',
    });
    if (!path?.trim()) {
      return;
    }
    const yaml = await dump();
    if (yaml === null) {
      return;
    }
    try {
      await api.fs.saveText(path.trim(), yaml, null, true);
      notify(`Saved ${path.trim()}`);
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status === 409 &&
        (await dialogs.confirm({ title: `Replace ${path.trim()}?`, message: 'The file exists.', confirmLabel: 'Replace', danger: true }))
      ) {
        await api.fs.saveText(path.trim(), yaml, null, false).then(
          () => notify(`Saved ${path.trim()}`),
          (err: unknown) => notify(`Could not save: ${err instanceof Error ? err.message : err}`, 'error'),
        );
      } else if (!(e instanceof ApiError && e.status === 409)) {
        notify(`Could not save: ${e instanceof Error ? e.message : e}`, 'error');
      }
    }
  };

  const count = params?.size ?? 0;
  const readOnlyCount = list.filter((p) => p.descriptor?.readOnly).length;

  let line: { text: string; tone: string };
  if (!node) {
    line = { text: graph ? `${nodes.length} nodes` : 'Reading the ROS graph…', tone: 'idle' };
  } else if (status.state === 'error') {
    line = { text: status.message, tone: 'failed' };
  } else if (!params) {
    line = { text: `Reading the parameters of ${node}…`, tone: 'idle' };
  } else {
    const parts = [node, `${count} parameter${count === 1 ? '' : 's'}`];
    if (readOnlyCount > 0) {
      parts.push(`${readOnlyCount} read-only`);
    }
    if (config.readOnly) {
      parts.push('view only');
    }
    line = { text: parts.join(' · '), tone: 'idle' };
  }

  const dumpItems: MenuItem[] = [
    {
      label: 'Download as YAML',
      run: () => void dump().then((yaml) => yaml !== null && downloadText(fileName(node), yaml, 'application/yaml')),
    },
    { label: 'Save on the robot…', run: () => void saveOnRobot() },
    { label: 'Copy the YAML', run: () => void dump().then((yaml) => yaml !== null && copy(yaml, 'the parameters')) },
  ];

  // Instead of the parameters
  let missing: { text: string; error?: boolean } | null = null;
  if (!node) {
    missing = { text: graph ? 'Choose a node to see its parameters' : 'Reading the ROS graph…' };
  } else if (status.state === 'error' && !params) {
    missing = { text: status.message, error: true };
  } else if (!params) {
    missing = { text: `Reading the parameters of ${node}…` };
  } else if (rows.length === 0) {
    missing = { text: count === 0 ? `${node} has no parameters` : 'No parameter matches the filter' };
  }

  return {
    // Of the config: no other is chosen
    pinned: pinned !== '',
    node,
    chooseNode: setChosenNode,
    graph,
    nodes,
    nodeFilter,
    setNodeFilter,
    filterText,
    setFilterText,
    ready: node !== '' && params !== null,
    rows,
    missing,
    line,
    editable,
    fold: (key: string, open: boolean) => setFolding((current) => new Map(current).set(key, open)),
    expanded,
    expand: (key: string) => setExpanded((current) => (current === key ? null : key)),
    pending,
    errors,
    set: (param: ParamInfo, value: ParamValue) =>
      setValues([{ name: param.name, value }]).then((answers) => answers?.[0]?.successful === true),
    remove,
    add,
    adding,
    setAdding,
    results,
    closeResults: () => setResults(null),
    readAgain: () => setReload((r) => r + 1),
    dumpItems,
    load,
    loadFromRobot: (path: string) =>
      api.fs.readText(path).then(
        (file) => file && void load(file.text, path),
        (e: unknown) => notify(`Could not read ${path}: ${e instanceof Error ? e.message : e}`, 'error'),
      ),
  };
}

export const parameters: WidgetBase<ParametersConfig> = {
  type: 'parameters',
  name: 'Parameters',
  description: 'Nodes’ parameters, read and set live as rqt_reconfigure does; described, added, deleted, dumped and loaded as ros2 param does.',
  icon: SlidersIcon,
  defaultSize: { w: 9, h: 8 },
  minSize: { w: 3, h: 4 },
  roomy: true,
  properties: [
    {
      key: 'node',
      label: 'Node',
      kind: 'string',
      default: '',
      placeholder: '/controller_server',
      help: 'Only this node’s parameters, e.g. a panel to tune one node. Any node of the graph if empty',
    },
    {
      key: 'filter',
      label: 'Filter',
      kind: 'string',
      default: '',
      placeholder: 'inflation; max_vel',
      help: 'Only the parameters whose name or description contain any of these, separated by ;. The toolbar changes it',
    },
    {
      key: 'readOnly',
      label: 'View only',
      kind: 'boolean',
      default: false,
      help: 'Shows the parameters without editing them: the page’s choice, not a protection',
    },
  ],
};
