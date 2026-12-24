// The properties of what is selected in the behavior tree editor: a node's
// name, ports and attributes (src/client/widgets/behavior_tree/
// node_fields.ts), or the tree's ID

import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CloseIcon, PlusIcon, TrashIcon } from '../../../../src/client/icons.tsx';
import type { Catalog, GraphNode } from '../../../../src/client/widgets/behavior_tree/editor_model.ts';
import { kindLabel } from '../../../../src/client/widgets/behavior_tree/kinds.ts';
import { attributeProblem, DIRECTIONS, nodeFields, treeIdProblem } from '../../../../src/client/widgets/behavior_tree/node_fields.ts';
import type { TreeEditor } from '../../../../src/client/widgets/behavior_tree/tree_editor.ts';
import type { XmlNode } from '../../../../src/client/widgets/behavior_tree/xml_document.ts';
import { Field, Select, Toggle, type FieldProps } from '../../fields.tsx';
import { Button, IconButton, Words } from '../../parts.tsx';
import { Sheet } from '../../sheet.tsx';
import { useTheme } from '../../theme.ts';
import { KindIcon } from './parts.tsx';

// Of the names it may be given, those shown
const MOST_SUGGESTED = 8;

function Heading({ text }: { text: string }) {
  return (
    <Words bold size={11} tone="muted" style={styles.heading}>
      {text.toUpperCase()}
    </Words>
  );
}

function Problems({ of }: { of: string[] }) {
  return of.map((problem) => (
    <Words key={problem} tone="danger" size={13}>
      {problem}
    </Words>
  ));
}

// A value: the tree follows each key, an undo step for all of them
function ValueField({ value, onDone, ...props }: Omit<FieldProps, 'mono' | 'lines' | 'onBlur'> & { onDone: () => void }) {
  // Scripts on several lines
  return <Field {...props} mono value={value} lines={Math.min(8, value.split('\n').length)} onBlur={onDone} />;
}

// Applied when done (the keyboard's, or leaving it), if valid: an ID, an
// attribute's name
function CommitField({ value, label, help, validate, onCommit, style }: Pick<FieldProps, 'value' | 'label' | 'help' | 'style'> & {
  // Why it cannot be, null if it can
  validate: (value: string) => string | null;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const typed = draft.trim();
  const problem = typed === value ? null : validate(typed);
  const commit = () => {
    if (typed !== value) {
      if (problem) {
        setDraft(value);
      } else {
        onCommit(typed);
      }
    }
  };
  // The sheet closed while it is typed in: that too
  const left = useRef(commit);
  left.current = commit;
  useEffect(() => () => left.current(), []);
  return (
    <Field mono label={label} help={help} value={draft} problem={problem} onChange={setDraft} onSubmit={commit} onBlur={commit} style={style} />
  );
}

export function NodeForm({ editor, node, element, catalog, onClose }: {
  editor: TreeEditor;
  node: GraphNode;
  element: XmlNode;
  catalog: Catalog;
  onClose: () => void;
}) {
  const theme = useTheme();
  const [adding, setAdding] = useState({ name: '', value: '' });
  const { setAttribute, seal } = editor;
  const model = node.model?.model ?? null;
  const fields = nodeFields(node, element, catalog, editor.format);
  const { tree } = fields;
  const addProblem = adding.name ? attributeProblem(adding.name, element, fields) : null;
  // The ports have fields of their own
  const suggested = fields.suggestions
    .filter((name) => !fields.ports.some((port) => port.model.name === name) && name !== adding.name)
    .filter((name) => name.toLowerCase().includes(adding.name.toLowerCase()))
    .slice(0, MOST_SUGGESTED);
  const add = () => {
    if (adding.name && !addProblem) {
      setAttribute(adding.name, adding.value);
      setAdding({ name: '', value: '' });
    }
  };
  return (
    <Sheet title={node.type} open onClose={onClose}>
      <View style={styles.row}>
        <KindIcon node={{ ...node, kind: node.kind! }} size={16} color={theme.textMuted} />
        <Words tone="muted" size={13} style={styles.fills}>
          {kindLabel(node)} · {node.from ?? 'not in the libraries'}
        </Words>
      </View>
      <Problems of={node.problems} />
      {!!model?.description && (
        <Words tone="muted" size={13}>
          {model.description}
        </Words>
      )}
      <ValueField
        label="Name"
        value={fields.name.value}
        placeholder={fields.name.placeholder}
        onChange={(value) => setAttribute('name', value || null, true)}
        onDone={seal}
      />
      {tree && (
        <>
          <View style={styles.bottom}>
            <Select
              label="Tree"
              value={tree.value}
              options={tree.options.map((id) => ({ value: id, label: id || '—' }))}
              onChange={(id) => setAttribute('ID', id)}
              style={styles.fills}
            />
            <Button
              label="Open"
              disabled={!tree.value}
              onPress={() => {
                onClose();
                void editor.openTree(tree.value);
              }}
            />
          </View>
          <Toggle label={tree.remap.label} on={tree.remap.on} onChange={(on) => setAttribute(tree.remap.attribute, on ? 'true' : null)} />
        </>
      )}
      {fields.ports.length > 0 && <Heading text="Ports" />}
      {fields.ports.map(({ model: port, value, placeholder }) => (
        <ValueField
          key={port.name}
          label={[port.name, DIRECTIONS[port.direction], port.type].filter(Boolean).join(' · ')}
          help={port.description || undefined}
          value={value}
          placeholder={placeholder}
          onChange={(typed) => setAttribute(port.name, typed || null, true)}
          onDone={seal}
        />
      ))}
      {fields.others.length > 0 && <Heading text={model ? 'Other attributes' : 'Attributes'} />}
      {fields.others.map(({ name, value }) => (
        <View key={name} style={styles.bottom}>
          <CommitField
            label="Name"
            value={name}
            validate={(typed) => attributeProblem(typed, element, fields)}
            onCommit={(typed) => editor.renameAttribute(name, typed)}
            style={styles.fills}
          />
          <ValueField label="Value" value={value} onChange={(typed) => setAttribute(name, typed, true)} onDone={seal} style={styles.fills} />
          <IconButton icon={CloseIcon} label={`Remove ${name}`} onPress={() => setAttribute(name, null)} />
        </View>
      ))}
      <Heading text="Add an attribute" />
      <View style={styles.bottom}>
        <Field
          mono
          label="Its name"
          value={adding.name}
          onChange={(name) => setAdding((current) => ({ ...current, name: name.trim() }))}
          style={styles.fills}
        />
        <Field
          mono
          label="Its value"
          value={adding.value}
          onChange={(value) => setAdding((current) => ({ ...current, value }))}
          onSubmit={add}
          style={styles.fills}
        />
        <IconButton icon={PlusIcon} label="Add it" tone="accent" disabled={!adding.name || addProblem !== null} onPress={add} />
      </View>
      {addProblem && (
        <Words tone="danger" size={12}>
          {addProblem}
        </Words>
      )}
      {suggested.length > 0 && (
        <View style={styles.suggested}>
          {suggested.map((name) => (
            <Button key={name} label={name} style={styles.small} onPress={() => setAdding((current) => ({ ...current, name }))} />
          ))}
        </View>
      )}
    </Sheet>
  );
}

export function TreeForm({ editor, onClose }: { editor: TreeEditor; onClose: () => void }) {
  const { tree, trees, main, graph } = editor;
  if (!tree) {
    return null;
  }
  const isMain = main?.key === tree.key;
  const others = trees.filter((entry) => entry.key !== tree.key).map((entry) => entry.id);
  return (
    <Sheet title={tree.id || 'Unnamed tree'} open onClose={onClose}>
      <Problems of={graph?.nodes[0].problems ?? []} />
      <CommitField
        label="The tree’s ID"
        help="Its subtrees and main_tree_to_execute follow"
        value={tree.id}
        validate={(id) => treeIdProblem(id, others)}
        onCommit={editor.renameTree}
      />
      <Toggle
        label="The main tree"
        help="The one BT.CPP runs (main_tree_to_execute)"
        on={isMain}
        disabled={isMain || !tree.id}
        onChange={editor.makeMain}
      />
      {editor.removeTree && (
        <Button
          kind="danger"
          icon={TrashIcon}
          label="Delete the tree"
          onPress={() => {
            onClose();
            editor.removeTree?.();
          }}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bottom: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  heading: { marginTop: 8, letterSpacing: 0.6 },
  suggested: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  small: { minHeight: 32, paddingHorizontal: 10 },
});
