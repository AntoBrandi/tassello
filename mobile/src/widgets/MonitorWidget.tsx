// The page's ROS Monitor (src/client/widgets/monitor), drawn natively: the
// details of a topic, a service or an action are in a sheet

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { GraphSnapshot } from '../../../src/shared/monitor.ts';
import { CopyIcon, EyeIcon, EyeOffIcon, StopIcon } from '../../../src/client/icons.tsx';
import {
  ACTION_TABS,
  copy,
  noEvents,
  SERVICE_TABS,
  TOPIC_TABS,
  useEchoes,
  useGoals,
  useTopicDetails,
  type ActionTab,
  type ServiceTab,
} from '../../../src/client/widgets/monitor/details.ts';
import { serviceEventTopic, type Entry } from '../../../src/client/widgets/monitor/model.ts';
import { entryTexts, monitor as base, SHEETS, useMonitor, type MonitorConfig } from '../../../src/client/widgets/monitor/monitor.ts';
import type { Publishings } from '../../../src/client/widgets/monitor/publishing.ts';
import { shortCount } from '../../../src/client/widgets/logs/model.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { SearchField, Tabs } from '../fields.tsx';
import { Message } from '../panels/Reached.tsx';
import { Dot, IconButton, List, Words } from '../parts.tsx';
import { Sheet } from '../sheet.tsx';
import { useTheme } from '../theme.ts';
import { CallPane, GoalsPane, SendPane } from './monitor/CallPanes.tsx';
import { Definition, Missing, NodeList, Pane, Section, TONES } from './monitor/parts.tsx';
import { EchoPane, InfoPane, PublishPane, RatePane } from './monitor/TopicSheet.tsx';

const tabs = <Id extends string>(list: { id: Id; label: string }[]) => list.map(({ id, label }) => ({ value: id, label }));

function TopicDetails({ topic, self, config, publishings }: { topic: Entry; self: string; config: MonitorConfig; publishings: Publishings }) {
  const details = useTopicDetails(topic, 'echo', config.window, config.truncate);
  const { tab, setTab, type, echoes, windowSize, setWindowSize, hasHeader, draft, saveDraft, publishMessage } = details;
  return (
    <>
      <Tabs value={tab} options={tabs(TOPIC_TABS)} onChange={setTab} />
      {tab === 'echo' && <EchoPane {...echoes} onPublish={publishMessage} />}
      {tab === 'rate' && <RatePane echoes={echoes} hasHeader={hasHeader} window={windowSize} onWindow={setWindowSize} />}
      {tab === 'info' && <InfoPane topic={topic.name} self={self} />}
      {tab === 'publish' && <PublishPane topic={topic.name} type={type} draft={draft} onDraft={saveDraft} publishings={publishings} />}
      {tab === 'type' && <Definition type={type} />}
    </>
  );
}

function Nodes({ servers, clients, self, empty }: { servers: string[]; clients: string[]; self: string; empty: string }) {
  return (
    <Pane>
      <Section title="Servers" detail={servers.length}>
        <NodeList nodes={servers} self={self} empty={empty} />
      </Section>
      <Section title="Clients" detail={clients.length}>
        <NodeList nodes={clients} self={self} empty="None" />
      </Section>
    </Pane>
  );
}

function EventsPane({ service, graph, truncate }: { service: string; graph: GraphSnapshot; truncate: number }) {
  const topic = serviceEventTopic(service);
  const known = graph.topics.some((each) => each.name === topic);
  const echoes = useEchoes(topic, known, 100, truncate);
  const { status } = echoes;
  return known ? (
    <EchoPane {...echoes} status={{ ...status, message: status.message || 'Waiting for a call…' }} />
  ) : (
    <Missing text={noEvents(topic)} />
  );
}

function ServiceDetails({ service, graph, config }: { service: Entry; graph: GraphSnapshot; config: MonitorConfig }) {
  const [tab, setTab] = useState<ServiceTab>('call');
  const type = service.types[0] ?? '';
  const ends = graph.services.find(({ name }) => name === service.name);
  return (
    <>
      <Tabs value={tab} options={tabs(SERVICE_TABS)} onChange={setTab} />
      {tab === 'call' && <CallPane service={service.name} type={type} />}
      {tab === 'info' && <Nodes servers={ends?.servers ?? []} clients={ends?.clients ?? []} self={graph.self} empty="None: calls wait for one" />}
      {tab === 'echo' && <EventsPane service={service.name} graph={graph} truncate={config.truncate} />}
      {tab === 'type' && <Definition type={type} />}
    </>
  );
}

function ActionDetails({ action, graph }: { action: Entry; graph: GraphSnapshot }) {
  const [tab, setTab] = useState<ActionTab>('goals');
  const type = action.types[0] ?? '';
  const ends = graph.actions.find(({ name }) => name === action.name);
  const { goals, status } = useGoals(action.name, type, (tab === 'goals' || tab === 'send') && type !== '');
  return (
    <>
      <Tabs value={tab} options={tabs(ACTION_TABS)} onChange={setTab} />
      {tab === 'goals' && <GoalsPane action={action.name} type={type} goals={goals} status={status} />}
      {tab === 'send' && <SendPane action={action.name} type={type} goals={goals} />}
      {tab === 'info' && <Nodes servers={ends?.servers ?? []} clients={ends?.clients ?? []} self={graph.self} empty="None: goals wait for one" />}
      {tab === 'type' && <Definition type={type} />}
    </>
  );
}

function Row({ entry, sheet, onPress }: { entry: Entry; sheet: (typeof SHEETS)[number]; onPress: () => void }) {
  const theme = useTheme();
  const { several, type, counts } = entryTexts(entry, sheet);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${entry.name}, ${counts}`}
      style={({ pressed }) => [styles.row, { borderColor: theme.border, opacity: entry.hidden ? 0.65 : 1 }, pressed && { backgroundColor: theme.surface3 }]}
      onPress={onPress}
    >
      <View style={styles.fills}>
        <Words size={13.5} lines={1}>
          {entry.name}
        </Words>
        <Words size={11.5} tone={several ? 'warning' : 'muted'} lines={1}>
          {type}
        </Words>
      </View>
      <Words size={12} tone={entry.out === 0 ? 'muted' : 'accent'} style={styles.count}>
        {shortCount(entry.out)}
      </Words>
      <Words size={12} tone="muted" style={styles.count}>
        {shortCount(entry.in)}
      </Words>
    </Pressable>
  );
}

function MonitorWidget({ config }: WidgetProps<MonitorConfig>) {
  const theme = useTheme();
  const monitor = useMonitor(config);
  const { graph, sheet, sheetInfo, regex, hidden, shown, missing, details, line, publishings, running } = monitor;
  return (
    <View style={styles.fills}>
      <Tabs
        value={sheet}
        options={SHEETS.map(({ sheet: value, label }) => ({ value, label: `${label} ${monitor.count(value)}` }))}
        onChange={monitor.setSheet}
      />
      <View style={styles.tools}>
        <SearchField
          style={styles.fills}
          value={monitor.filterText}
          onChange={monitor.setFilterText}
          placeholder={regex ? 'Filter (regular expression)…' : 'Filter…'}
          problem={monitor.filterError !== null}
        />
        <IconButton
          icon={hidden ? EyeIcon : EyeOffIcon}
          label={hidden ? 'Hide the hidden ones' : `Show the hidden ones (${monitor.hiddenCount})`}
          on={hidden}
          onPress={() => monitor.setHidden((on) => !on)}
        />
      </View>
      {missing ? (
        <Message text={missing} />
      ) : (
        <List
          data={shown}
          keyExtractor={(entry) => entry.name}
          renderItem={({ item }) => <Row entry={item} sheet={sheetInfo} onPress={() => monitor.open(item)} />}
        />
      )}
      {running.map((each) => (
        <View key={each.topic} style={[styles.running, { borderColor: theme.border }]}>
          <Dot tone="accent" />
          <Words size={12.5} lines={1} style={styles.fills}>
            Publishing on {each.topic}: {shortCount(each.state.count)}
          </Words>
          <IconButton icon={StopIcon} size={34} tone="danger" label={`Stop publishing on ${each.topic}`} onPress={() => publishings.stop(each.topic)} />
        </View>
      ))}
      <Words size={12} lines={1} tone={TONES[line.tone]} style={[styles.status, { borderColor: theme.border }]}>
        {line.text}
      </Words>
      {details && graph && (
        <Sheet
          key={`${details.sheet} ${details.entry.name}`}
          title={details.entry.name}
          tools={<IconButton icon={CopyIcon} label="Copy the name" onPress={() => copy(details.entry.name, 'the name')} />}
          open
          tall
          onClose={monitor.close}
        >
          <Words size={12} tone={details.gone ? 'warning' : 'muted'} selectable style={styles.type}>
            {details.gone ? 'Gone from the graph' : details.entry.types.join(', ') || 'Type unknown'}
          </Words>
          {details.sheet === 'topics' && <TopicDetails topic={details.entry} self={graph.self} config={config} publishings={publishings} />}
          {details.sheet === 'services' && <ServiceDetails service={details.entry} graph={graph} config={config} />}
          {details.sheet === 'actions' && <ActionDetails action={details.entry} graph={graph} />}
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  count: { minWidth: 20, textAlign: 'right', fontVariant: ['tabular-nums'] },
  running: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 4, borderTopWidth: 1 },
  status: { paddingHorizontal: 12, paddingVertical: 6, borderTopWidth: 1 },
  type: { paddingHorizontal: 16, paddingBottom: 4 },
});

export const monitorWidget = defineWidget<MonitorConfig>({ ...base, component: MonitorWidget });
