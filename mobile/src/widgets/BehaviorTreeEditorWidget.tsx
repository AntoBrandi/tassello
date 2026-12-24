// The page's Behavior Tree Editor (src/client/widgets/behavior_tree/
// tree_editor.ts), drawn natively: what is done with the node selected is in a
// bar under the graph, its properties and the nodes to add are in sheets

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  MoreIcon,
  PencilIcon,
  PlusIcon,
  RedoIcon,
  SaveIcon,
  TrashIcon,
  UndoIcon,
} from '../../../src/client/icons.tsx';
import type { MenuItem } from '../../../src/client/menu.ts';
import { pickerKinds } from '../../../src/client/widgets/behavior_tree/palette.ts';
import { behaviorTreeEditor, useTreeEditor, type BehaviorTreeEditorConfig } from '../../../src/client/widgets/behavior_tree/tree_editor.ts';
import { baseName } from '../../../src/client/widgets/rosbags/model.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Menu, Select } from '../fields.tsx';
import { useDialogs } from '../panels/dialogs.tsx';
import { Message } from '../panels/Reached.tsx';
import { Button, IconButton, Toolbar, Words } from '../parts.tsx';
import { RobotFiles } from '../robot_files.tsx';
import { useTheme } from '../theme.ts';
import { NewFileSheet, XmlSheet } from './behavior_tree/EditorFiles.tsx';
import { EditorGraph } from './behavior_tree/EditorGraph.tsx';
import { NodeForm, TreeForm } from './behavior_tree/NodeForms.tsx';
import { NodeList } from './behavior_tree/NodeList.tsx';

function BehaviorTreeEditorWidget({ config, instance, panelId }: WidgetProps<BehaviorTreeEditorConfig>) {
  const theme = useTheme();
  const editor = useTreeEditor(config, `${panelId}/${instance.id}`, useDialogs());
  const { state, doc, text, trees, main, tree, catalog, graph, selectedIndex, node, element, actions, place, dialog, status } = editor;
  const [sheet, setSheet] = useState<'add' | 'properties' | 'menu' | 'node' | null>(null);
  const close = () => setSheet(null);
  const vertical = config.direction === 'vertical';
  const name = baseName(state.path);

  const where = place && graph ? graph.nodes[place.parent] : null;
  const nodeMenu: MenuItem[] = [
    { label: 'Duplicate', disabled: !actions.duplicate, run: () => actions.duplicate?.() },
    { label: 'Change to another node…', disabled: !actions.replace, run: () => actions.replace?.() },
    { label: 'Wrap in another node…', disabled: !actions.wrap, run: () => actions.wrap?.() },
    { label: 'Unwrap: its children in its place', disabled: !actions.unwrap, run: () => actions.unwrap?.() },
    { label: 'Copy', disabled: !actions.copy, run: () => actions.copy?.() },
    { label: 'Cut', disabled: !actions.copy, run: () => (actions.copy?.(), actions.remove?.()) },
    { label: 'Paste', disabled: !editor.canPaste || !place, run: editor.paste },
  ];

  let content;
  if (!state.path) {
    content = (
      <View style={styles.empty}>
        <Words tone="muted" style={styles.centred}>
          No tree file: open one of the robot, or make a new one.
        </Words>
        <View style={styles.buttons}>
          <Button label="Open…" onPress={() => editor.setDialog('open')} />
          <Button label="New…" kind="primary" onPress={() => editor.setDialog('new')} />
        </View>
      </View>
    );
  } else if (!doc) {
    content =
      text === null ? (
        <Message text={state.error ?? 'Reading the tree…'} error={state.error !== null} />
      ) : (
        <View style={styles.empty}>
          <Button label="Mend its XML" kind="primary" onPress={() => editor.setXmlView(true)} />
        </View>
      );
  } else if (!graph) {
    content = (
      <View style={styles.empty}>
        <Words tone="muted">No BehaviorTree in this file.</Words>
        <Button label="Add a tree" kind="primary" onPress={() => void editor.newTree()} />
      </View>
    );
  } else {
    content = (
      <EditorGraph
        graph={graph}
        version={`${state.path}#${tree?.key}`}
        direction={config.direction}
        showPorts={editor.showPorts}
        folded={editor.folded}
        selected={editor.selected}
        focus={editor.focus}
        fitRequest={editor.fitRequest}
        onSelect={editor.setSelected}
        onOpen={(key) => {
          if (!editor.openNode(key)) {
            editor.setSelected(key);
            setSheet('properties');
          }
        }}
        onFold={editor.fold}
        onMove={editor.move}
      />
    );
  }

  const tone = { idle: theme.textMuted, running: theme.warning, changed: theme.warning, success: theme.success }[status.tone];
  return (
    <View style={styles.fills}>
      <Toolbar style={styles.tools}>
        {editor.back && <IconButton icon={ArrowLeftIcon} label="Back to the tree it was opened from" onPress={editor.back} />}
        <Select
          title="The tree shown"
          value={String(tree?.key ?? '')}
          options={trees.map(({ key, id }) => ({ value: String(key), label: `${id || 'Unnamed tree'}${key === main?.key ? ' (main)' : ''}` }))}
          disabled={trees.length === 0}
          onChange={(key) => editor.showTree(Number(key))}
          style={styles.fills}
        />
        <IconButton icon={UndoIcon} label="Undo" disabled={!editor.undo} onPress={() => editor.undo?.()} />
        <IconButton icon={RedoIcon} label="Redo" disabled={!editor.redo} onPress={() => editor.redo?.()} />
        <IconButton
          icon={SaveIcon}
          label="Save"
          tone={editor.dirty ? 'accent' : 'muted'}
          disabled={!editor.dirty || editor.saving || state.readOnly !== null}
          onPress={() => void editor.save()}
        />
        <IconButton icon={MoreIcon} label="More" onPress={() => setSheet('menu')} />
      </Toolbar>
      {editor.banners.map((banner) => (
        <View
          key={banner.text}
          style={[styles.banner, { backgroundColor: theme.surface2, borderColor: banner.tone === 'error' ? theme.danger : theme.warning }]}
        >
          <Words size={12.5} tone={banner.tone === 'error' ? 'danger' : 'plain'} style={styles.fills}>
            {banner.text}
          </Words>
          {banner.actions?.map(({ label, run, disabled }) => (
            <Button key={label} label={label} disabled={disabled} style={styles.small} onPress={run} />
          ))}
        </View>
      ))}
      <View style={styles.fills}>{content}</View>
      {graph && (
        <View style={[styles.bar, { borderColor: theme.border }]}>
          <Button icon={PlusIcon} label="Add" title="Add a node" kind="primary" style={styles.add} onPress={() => setSheet('add')} />
          <View style={styles.fills} />
          <IconButton
            icon={vertical ? ArrowLeftIcon : ArrowUpIcon}
            label="Move earlier"
            disabled={!actions.moveEarlier}
            onPress={() => actions.moveEarlier?.()}
          />
          <IconButton
            icon={vertical ? ArrowRightIcon : ArrowDownIcon}
            label="Move later"
            disabled={!actions.moveLater}
            onPress={() => actions.moveLater?.()}
          />
          <IconButton icon={PencilIcon} label="Its properties" disabled={selectedIndex === null} onPress={() => setSheet('properties')} />
          <IconButton icon={TrashIcon} label="Delete, with its children" disabled={!actions.remove} onPress={() => actions.remove?.()} />
          <IconButton icon={MoreIcon} label="What else to do with it" disabled={selectedIndex === null} onPress={() => setSheet('node')} />
        </View>
      )}
      <View style={[styles.line, { borderColor: theme.border }]}>
        <View style={[styles.dot, { backgroundColor: tone }]} />
        <Words size={12} lines={2} tone="muted" title={state.path || undefined} style={styles.fills}>
          {status.text}
        </Words>
        {editor.problems > 0 && (
          <Pressable accessibilityRole="button" accessibilityHint="Shows the next" hitSlop={8} onPress={editor.nextProblem}>
            <Words size={12} bold tone="danger">
              {editor.problems} {editor.problems === 1 ? 'problem' : 'problems'}
            </Words>
          </Pressable>
        )}
      </View>
      {sheet === 'add' && (
        <NodeList
          title={where ? `Add to ${where.type}${where.name && where.name !== where.type ? ` “${where.name}”` : ''}` : 'Add a node'}
          items={editor.items}
          libraries={{
            all: editor.libraries,
            warnings: editor.warnings,
            onLoad: () => editor.setDialog('library'),
            onRemove: editor.removeLibrary,
          }}
          onPick={(item) => {
            close();
            editor.add(item);
          }}
          onClose={close}
        />
      )}
      {sheet === 'properties' && selectedIndex === 0 && <TreeForm editor={editor} onClose={close} />}
      {sheet === 'properties' && node && element && catalog && (
        <NodeForm key={node.key} editor={editor} node={node} element={element} catalog={catalog} onClose={close} />
      )}
      <Menu
        title={name || 'Behavior tree'}
        items={[{ label: 'New tree in this file…', disabled: !doc, run: () => void editor.newTree() }, ...editor.menu]}
        open={sheet === 'menu'}
        onClose={close}
      />
      <Menu title={node?.name ?? tree?.id ?? ''} items={nodeMenu} open={sheet === 'node'} onClose={close} />
      {editor.picker && node && (
        <NodeList
          title={editor.picker === 'wrap' ? `Wrap ${node.type} in` : `Replace ${node.type} with`}
          items={editor.items}
          kinds={pickerKinds(editor.picker, node.kind)}
          onPick={({ model }) => editor.pick(model)}
          onClose={editor.closePicker}
        />
      )}
      {editor.xmlView && text !== null && (
        <XmlSheet name={name} text={text} onDocument={editor.setDocument} onDone={editor.seal} onClose={() => editor.setXmlView(false)} />
      )}
      {(dialog === 'open' || dialog === 'library') && (
        <RobotFiles kind="behavior-tree" start={editor.openFrom} onChoose={editor.chosen} onClose={() => editor.setDialog(null)} />
      )}
      {(dialog === 'new' || dialog === 'save-as') && (
        <NewFileSheet mode={dialog} initial={editor.saveAsPath} text={text ?? ''} onSaved={editor.saved} onClose={() => editor.setDialog(null)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  tools: { flexWrap: 'nowrap', gap: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  centred: { textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: 10 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 6, paddingVertical: 5, borderLeftWidth: 3 },
  small: { minHeight: 34, paddingHorizontal: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 10, paddingRight: 4, paddingVertical: 4, borderTopWidth: 1 },
  add: { minHeight: 36, paddingHorizontal: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 28, paddingHorizontal: 12, paddingVertical: 4, borderTopWidth: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});

export const behaviorTreeEditorWidget = defineWidget<BehaviorTreeEditorConfig>({ ...behaviorTreeEditor, component: BehaviorTreeEditorWidget });
