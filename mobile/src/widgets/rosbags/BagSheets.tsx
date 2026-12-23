// The Rosbags' forms (src/client/widgets/rosbags/BagDialogs.tsx) as sheets: a
// recording to start, a bag to play

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from '../../../../src/client/icons.tsx';
import { PLAY_HINT, usePlayForm, useRecordForm, type PlayFormProps, type RecordFormProps } from '../../../../src/client/widgets/rosbags/forms.ts';
import { elapsed, formatDuration, optionsSummary } from '../../../../src/client/widgets/rosbags/model.ts';
import { Field, Item, SearchField, Select, Slider, Tabs, Toggle } from '../../fields.tsx';
import { Button, IconButton, List, Words } from '../../parts.tsx';
import { Sheet } from '../../sheet.tsx';
import { Icon } from '../../svg.tsx';
import { useTheme } from '../../theme.ts';
import { BagPathField, RecordOptionsFields } from './RecordOptions.tsx';

type Rows = { name: string; note: string }[];

// Those chosen, in a sheet of their own: a robot has hundreds
function TopicsSheet({ rows, chosen, onToggle, onAll, onNone, empty, filter, onFilter, onClose }: {
  rows: Rows;
  chosen: ReadonlySet<string>;
  onToggle: (name: string, on: boolean) => void;
  onAll: () => void;
  onNone: () => void;
  empty: string;
  filter?: string;
  onFilter?: (filter: string) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title={`${chosen.size} chosen`} open tall onClose={onClose} footer={<Button kind="primary" label="Done" onPress={onClose} />}>
      <View style={styles.tools}>
        {onFilter && <SearchField style={styles.fills} value={filter ?? ''} placeholder="Filter…" onChange={onFilter} />}
        <Button label={onFilter ? 'All shown' : 'All'} onPress={onAll} />
        <Button label="None" onPress={onNone} />
      </View>
      <List
        data={rows}
        extraData={chosen}
        keyExtractor={(row) => row.name}
        ListEmptyComponent={
          <Words tone="muted" style={styles.empty}>
            {empty}
          </Words>
        }
        renderItem={({ item }) => (
          <Item label={item.name} help={item.note} chosen={chosen.has(item.name)} onPress={() => onToggle(item.name, !chosen.has(item.name))} />
        )}
      />
    </Sheet>
  );
}

function TopicsButton({ chosen, onPress }: { chosen: ReadonlySet<string>; onPress: () => void }) {
  const names = [...chosen];
  return (
    <View style={styles.topics}>
      <Button label={names.length === 0 ? 'Choose the topics…' : `${names.length} topic${names.length === 1 ? '' : 's'}…`} onPress={onPress} />
      {names.length > 0 && (
        <Words mono size={12} tone="muted" lines={4}>
          {names.join('  ')}
        </Words>
      )}
    </View>
  );
}

export function RecordSheet(props: RecordFormProps) {
  const theme = useTheme();
  const { capabilities, onClose } = props;
  const form = useRecordForm(props);
  const [choosing, setChoosing] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  return (
    <Sheet
      title="Record a rosbag"
      open
      onClose={onClose}
      footer={<Button kind="primary" label={form.starting ? 'Starting…' : 'Record'} disabled={!form.ready} onPress={() => void form.start()} />}
    >
      <BagPathField path={form.path} onChange={form.setPath} />
      <Tabs
        value={form.all ? 'all' : 'chosen'}
        options={[
          { value: 'chosen', label: 'Topics chosen' },
          { value: 'all', label: 'All of them' },
        ]}
        onChange={(which) => form.setAll(which === 'all')}
      />
      {!form.all && (
        <>
          <TopicsButton chosen={form.chosen} onPress={() => setChoosing(true)} />
          <View style={styles.beside}>
            <Field
              mono
              label="Another topic"
              placeholder="/not_published_yet"
              value={form.typed}
              onChange={form.setTyped}
              onSubmit={form.addTyped}
              style={styles.fills}
            />
            <IconButton icon={PlusIcon} label="Add the topic" disabled={!form.typed.trim()} onPress={form.addTyped} />
          </View>
          <Field mono label="Also those matching" placeholder="^/camera/.*/compressed$" value={form.regex} onChange={form.setRegex} />
        </>
      )}
      <Field mono label="But not those matching" placeholder="/image_raw$" value={form.exclude} onChange={form.setExclude} />
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: advanced }} style={styles.advanced} onPress={() => setAdvanced((on) => !on)}>
        <Icon of={advanced ? ChevronDownIcon : ChevronRightIcon} size={14} color={theme.textMuted} />
        <Words bold>Advanced</Words>
        <Words size={12} tone="muted" lines={1} style={styles.fills}>
          {optionsSummary(form.options, form.known.defaultStorage)}
        </Words>
      </Pressable>
      {advanced && <RecordOptionsFields options={form.options} capabilities={capabilities} onChange={form.setOptions} />}
      {form.error && <Words tone="danger">{form.error}</Words>}
      {choosing && (
        <TopicsSheet
          rows={form.rows}
          chosen={form.chosen}
          onToggle={form.toggle}
          onAll={form.chooseShown}
          onNone={form.chooseNone}
          empty={form.noRows}
          filter={form.filter}
          onFilter={form.setFilter}
          onClose={() => setChoosing(false)}
        />
      )}
    </Sheet>
  );
}

export function PlaySheet(props: PlayFormProps) {
  const { bag, onClose } = props;
  const form = usePlayForm(props);
  const [choosing, setChoosing] = useState(false);
  return (
    <Sheet
      title={`Play ${bag.name}`}
      open
      onClose={onClose}
      footer={<Button kind="primary" label={form.starting ? 'Opening…' : 'Play'} disabled={!form.ready} onPress={() => void form.start()} />}
    >
      <Words tone="muted">{PLAY_HINT}</Words>
      <Select
        label="Rate"
        value={String(form.rate)}
        options={form.rates.map((rate) => ({ value: String(rate), label: `${rate}×` }))}
        onChange={(rate) => form.setRate(Number(rate))}
      />
      {form.duration > 0 && (
        <View>
          <Words size={12} tone="muted">
            From {elapsed(form.offset)} of {formatDuration(form.duration)}
          </Words>
          <Slider label="From" value={form.offset} from={0} to={form.duration} step={Math.max(1, form.duration / 1000)} onChange={form.setOffset} />
        </View>
      )}
      <Toggle label="Loop" on={form.loop} onChange={form.setLoop} />
      <Toggle label="Publish /clock" help="Nodes using sim time follow the bag’s clock" on={form.clock} onChange={form.setClock} />
      <Toggle label="Start paused" on={form.paused} onChange={form.setPaused} />
      {form.rows.length > 0 && <TopicsButton chosen={form.chosen} onPress={() => setChoosing(true)} />}
      {form.error && <Words tone="danger">{form.error}</Words>}
      {choosing && (
        <TopicsSheet
          rows={form.rows}
          chosen={form.chosen}
          onToggle={form.toggle}
          onAll={form.chooseAll}
          onNone={form.chooseNone}
          empty=""
          onClose={() => setChoosing(false)}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
  empty: { padding: 16 },
  topics: { gap: 6 },
  beside: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  advanced: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
});
