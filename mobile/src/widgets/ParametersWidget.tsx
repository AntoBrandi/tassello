// The page's Parameters (src/client/widgets/parameters), drawn natively: a
// parameter is edited in a sheet, with what its node says of it

import { useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { PARAM_TYPES, type ParamInfo, type ParamType, type ParamValue } from '../../../src/shared/parameters.ts';
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  LockIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
  UploadIcon,
} from '../../../src/client/icons.tsx';
import { notify } from '../../../src/client/notifications.tsx';
import { setCommand, typeName, valueText, type ParamRow } from '../../../src/client/widgets/parameters/model.ts';
import {
  ADD_HINT,
  copy,
  paramFacts,
  parameters,
  useAddForm,
  useParameters,
  useValueDraft,
  type ParametersConfig,
} from '../../../src/client/widgets/parameters/parameters.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Field, Item, Menu, SearchField, Select, Slider, Toggle } from '../fields.tsx';
import { pickText } from '../files.ts';
import { useDialogs } from '../panels/dialogs.tsx';
import { Message } from '../panels/Reached.tsx';
import { Button, Fact, IconButton, List, Toolbar, Words } from '../parts.tsx';
import { RobotFiles } from '../robot_files.tsx';
import { Sheet } from '../sheet.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';

const INDENT = 14;

type Parameters = ReturnType<typeof useParameters>;

function GroupRow({ row, onPress }: { row: ParamRow & { kind: 'group' }; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: row.open }}
      style={[styles.group, { paddingLeft: 10 + row.depth * INDENT, borderColor: theme.border, backgroundColor: theme.surface2 }]}
      onPress={onPress}
    >
      <Icon of={row.open ? ChevronDownIcon : ChevronRightIcon} size={14} color={theme.textMuted} />
      <Words bold size={13} lines={1} style={styles.fills}>
        {row.label}
      </Words>
      <Words size={12} tone="muted">
        {row.count}
      </Words>
    </Pressable>
  );
}

function ParamItem({ row, params }: { row: ParamRow & { kind: 'param' }; params: Parameters }) {
  const theme = useTheme();
  const { param } = row;
  const { value, descriptor } = param;
  const pending = params.pending.has(row.key);
  const error = params.errors.get(row.key);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${param.name}: ${valueText(value)}`}
      style={({ pressed }) => [
        styles.param,
        { paddingLeft: 10 + row.depth * INDENT, borderColor: theme.border, opacity: pending ? 0.5 : 1 },
        pressed && { backgroundColor: theme.surface3 },
      ]}
      onPress={() => params.expand(row.key)}
    >
      <View style={styles.name}>
        <Words size={13.5} lines={1}>
          {row.label}
        </Words>
        {(error || descriptor?.description) && (
          <Words size={11.5} tone={error ? 'danger' : 'muted'} lines={error ? 3 : 1}>
            {error ?? descriptor?.description}
          </Words>
        )}
      </View>
      {descriptor?.readOnly && <Icon of={LockIcon} size={12} color={theme.textMuted} />}
      {value.type === 'bool' ? (
        <Switch
          accessibilityLabel={param.name}
          value={value.value === true}
          disabled={!params.editable || descriptor?.readOnly || pending}
          trackColor={{ true: theme.accent, false: theme.surface3 }}
          thumbColor="#fff"
          onValueChange={(on) => void params.set(param, { type: 'bool', value: on })}
        />
      ) : (
        <Words mono size={12.5} lines={1} tone={value.type === 'not_set' ? 'muted' : 'accent'} style={styles.value}>
          {value.type === 'not_set' ? 'not set' : valueText(value)}
        </Words>
      )}
    </Pressable>
  );
}

function ValueEditor({ param, disabled, onCommit }: { param: ParamInfo; disabled: boolean; onCommit: (value: ParamValue) => Promise<boolean> }) {
  const { value } = param;
  const { draft, invalid, commit, edit, numeric, slider } = useValueDraft(param, onCommit);
  if (value.type === 'not_set') {
    return <Words tone="muted">not set</Words>;
  }
  if (value.type === 'bool') {
    return (
      <Toggle
        label={value.value ? 'true' : 'false'}
        on={value.value === true}
        disabled={disabled}
        onChange={(on) => void onCommit({ type: 'bool', value: on })}
      />
    );
  }
  return (
    <>
      {slider && (
        <Slider
          {...slider}
          label={`${param.name}: slide`}
          value={Number(draft) || 0}
          disabled={disabled}
          onChange={(next) => edit(String(next))}
          onDone={(next) => commit(String(next))}
        />
      )}
      <View style={styles.edited}>
        <Field
          mono
          style={styles.fills}
          value={draft}
          onChange={edit}
          problem={invalid}
          disabled={disabled}
          keyboard={numeric ? 'numeric' : 'default'}
          placeholder={param.name}
          onSubmit={() => commit()}
        />
        {!disabled && <Button label="Set" kind="primary" disabled={draft === valueText(value)} onPress={() => commit()} />}
      </View>
    </>
  );
}

function ParamSheet({ param, params }: { param: ParamInfo; params: Parameters }) {
  const { node, editable, pending, errors } = params;
  const fixed = !editable || param.descriptor?.readOnly === true;
  return (
    <Sheet title={param.name.split('.').at(-1)!} open onClose={() => params.expand(param.name)}>
      <ValueEditor
        key={param.name}
        param={param}
        disabled={fixed || pending.has(param.name)}
        onCommit={(value) => params.set(param, value)}
      />
      {errors.get(param.name) && <Words tone="danger">{errors.get(param.name)}</Words>}
      {paramFacts(param).map(({ name, value, prose }) => (
        <Fact key={name} name={name} value={value} mono={!prose} />
      ))}
      <View style={styles.actions}>
        <Button icon={CopyIcon} label="Value" title="Copy the value" onPress={() => copy(valueText(param.value), 'the value')} />
        <Button
          icon={CopyIcon}
          label="ros2 param set"
          title="Copy the command"
          onPress={() => copy(setCommand(node, param.name, param.value), 'the command')}
        />
        {!fixed && <Button icon={TrashIcon} label="Delete" onPress={() => void params.remove(param)} />}
      </View>
    </Sheet>
  );
}

const TYPES = [
  { value: 'auto' as const, label: 'As ros2 param set reads it' },
  ...PARAM_TYPES.filter((type) => type !== 'not_set').map((type) => ({ value: type, label: typeName(type) })),
];

function AddSheet({ onAdd, onClose }: { onAdd: Parameters['add']; onClose: () => void }) {
  const { name, setName, type, setType, text, setText, error, busy, submit } = useAddForm(onAdd, onClose);
  return (
    <Sheet
      title="Add a parameter"
      open
      onClose={onClose}
      footer={<Button label="Add" kind="primary" disabled={busy} onPress={() => void submit()} />}
    >
      <Field mono label="Name" placeholder="name.of.parameter" value={name} onChange={setName} autoFocus />
      <Select<ParamType | 'auto'> label="Type" value={type} options={TYPES} onChange={setType} />
      <Field
        mono
        label="Value"
        placeholder={type === 'auto' ? '0.5, true, map, [1, 2]' : 'Value'}
        value={text}
        onChange={setText}
        problem={error}
        onSubmit={() => void submit()}
      />
      <Words size={12} tone="muted">
        {ADD_HINT}
      </Words>
    </Sheet>
  );
}

function NodeSheet({ params, onClose }: { params: Parameters; onClose: () => void }) {
  const { nodes, node, graph, nodeFilter, setNodeFilter } = params;
  return (
    <Sheet title="Nodes" open tall onClose={onClose}>
      <SearchField value={nodeFilter} onChange={setNodeFilter} placeholder="Nodes…" style={styles.sheetSearch} />
      <List
        data={nodes}
        keyExtractor={(each) => each}
        ListEmptyComponent={
          <Words tone="muted" style={styles.words}>
            {graph ? 'No node' : 'Reading the ROS graph…'}
          </Words>
        }
        renderItem={({ item }) => (
          <Item
            label={item}
            help={item === graph?.self ? 'this dashboard' : undefined}
            chosen={item === node}
            onPress={() => {
              params.chooseNode(item);
              onClose();
            }}
          />
        )}
      />
    </Sheet>
  );
}

function ParametersWidget({ config }: WidgetProps<ParametersConfig>) {
  const theme = useTheme();
  const params = useParameters(config, useDialogs());
  const { pinned, node, ready, rows, missing, line, editable, results } = params;
  const [sheet, setSheet] = useState<'nodes' | 'dump' | 'load' | 'robot' | null>(null);
  const close = () => setSheet(null);
  const opened = rows.find((row) => row.kind === 'param' && row.key === params.expanded);
  const fromPhone = () =>
    pickText().then(
      (file) => file && params.load(file.text, file.name),
      (e: unknown) => notify(e instanceof Error ? e.message : String(e), 'error'),
    );
  return (
    <View style={styles.fills}>
      <Toolbar>
        {pinned ? (
          <Words bold lines={1} style={styles.node}>
            {node}
          </Words>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={node ? `Node: ${node}` : 'Choose a node'}
            style={[styles.node, styles.nodeButton, { backgroundColor: theme.surface3 }]}
            onPress={() => setSheet('nodes')}
          >
            <Words bold={node !== ''} tone={node ? 'plain' : 'muted'} lines={1} style={styles.fills}>
              {node || 'Choose a node…'}
            </Words>
            <Icon of={ChevronDownIcon} size={15} color={theme.textMuted} />
          </Pressable>
        )}
        <IconButton icon={RefreshIcon} label="Read them again" disabled={!node} onPress={params.readAgain} />
        {editable && <IconButton icon={PlusIcon} label="Add a parameter" disabled={!ready} onPress={() => params.setAdding(true)} />}
        <IconButton icon={DownloadIcon} label="Dump" disabled={!ready} onPress={() => setSheet('dump')} />
        {editable && <IconButton icon={UploadIcon} label="Load" disabled={!ready} onPress={() => setSheet('load')} />}
      </Toolbar>
      {node !== '' && <SearchField value={params.filterText} onChange={params.setFilterText} placeholder="Filter…" style={styles.search} />}
      {results && (
        <View style={[styles.results, { borderColor: theme.warning }]}>
          <View style={styles.edited}>
            <Words bold style={styles.fills}>
              {results.title}
            </Words>
            <IconButton icon={CloseIcon} label="Close" size={32} onPress={params.closeResults} />
          </View>
          {results.failed.slice(0, 20).map((each) => (
            <Words key={each.name} size={12}>
              {each.name}: {each.reason}
            </Words>
          ))}
        </View>
      )}
      {missing ? (
        <Message text={missing.text} error={missing.error} />
      ) : (
        <List
          data={rows}
          keyExtractor={(row) => `${row.kind} ${row.key}`}
          renderItem={({ item }) =>
            item.kind === 'group' ? (
              <GroupRow row={item} onPress={() => params.fold(item.key, !item.open)} />
            ) : (
              <ParamItem row={item} params={params} />
            )
          }
        />
      )}
      <Words size={12} lines={1} tone={line.tone === 'failed' ? 'danger' : 'muted'} style={[styles.status, { borderColor: theme.border }]}>
        {line.text}
      </Words>
      {sheet === 'nodes' && <NodeSheet params={params} onClose={close} />}
      <Menu title={`Dump ${node}`} items={params.dumpItems} open={sheet === 'dump'} onClose={close} />
      <Menu
        title={`Load into ${node}`}
        open={sheet === 'load'}
        onClose={close}
        items={[
          { label: 'From a file of the robot…', run: () => setSheet('robot') },
          { label: 'From a file of this phone…', run: () => void fromPhone() },
        ]}
      />
      {sheet === 'robot' && (
        <RobotFiles
          kind="yaml"
          start="~"
          onClose={close}
          onChoose={(path) => {
            close();
            void params.loadFromRobot(path);
          }}
        />
      )}
      {params.adding && node !== '' && <AddSheet onAdd={params.add} onClose={() => params.setAdding(false)} />}
      {opened?.kind === 'param' && <ParamSheet param={opened.param} params={params} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  node: { flex: 1, minWidth: 120 },
  nodeButton: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 10, borderRadius: 7 },
  search: { margin: 6 },
  sheetSearch: { marginHorizontal: 12, marginBottom: 6 },
  words: { padding: 16 },
  results: { gap: 3, margin: 6, padding: 8, borderWidth: 1, borderRadius: 8 },
  edited: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingRight: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  param: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingRight: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { flex: 3 },
  value: { flexShrink: 1, maxWidth: '50%', textAlign: 'right' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  status: { paddingHorizontal: 10, paddingVertical: 6, borderTopWidth: 1 },
});

export const parametersWidget = defineWidget<ParametersConfig>({ ...parameters, component: ParametersWidget });
