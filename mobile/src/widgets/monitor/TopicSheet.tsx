// A topic: its messages, their figures, its endpoints, a message to publish

import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { TopicEndpoint } from '../../../../src/shared/monitor.ts';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  SendIcon,
  StopIcon,
} from '../../../../src/client/icons.tsx';
import {
  copy,
  DURABILITIES,
  endpointFacts,
  endpointTypes,
  RELIABILITIES,
  TRUNCATE_OPTIONS,
  useFigures,
  usePublish,
  useShownEcho,
  useTopicInfo,
  WINDOW_OPTIONS,
  withValue,
  type Echoes,
  type TopicDraft,
} from '../../../../src/client/widgets/monitor/details.ts';
import { qosSummary, yamlText } from '../../../../src/client/widgets/monitor/model.ts';
import type { Publishings } from '../../../../src/client/widgets/monitor/publishing.ts';
import { Field, Select, Tabs } from '../../fields.tsx';
import { Button, Fact, IconButton, Toolbar, Words } from '../../parts.tsx';
import { Icon } from '../../svg.tsx';
import { useTheme } from '../../theme.ts';
import { MessageForm } from './MessageForm.tsx';
import { MessageView, Missing, Pane, Section, TONES } from './parts.tsx';

export function EchoPane({ onPublish, ...followed }: Echoes & {
  // Edits the message shown, to publish it; none for those that cannot be
  onPublish?: (message: unknown) => void;
}) {
  const { echoes, status, paused, onPause, field, onField, truncate, onTruncate } = followed;
  const [fieldText, setFieldText] = useState(field);
  useEffect(() => setFieldText(field), [field]);
  const { shown, at, goTo, facts, unpublishable } = useShownEcho(followed);
  return (
    <View style={styles.fills}>
      <Toolbar>
        <IconButton icon={paused ? PlayIcon : PauseIcon} label={paused ? 'Resume' : 'Pause'} on={paused} onPress={onPause} />
        {paused && echoes.length > 1 ? (
          <View style={styles.stepper}>
            <IconButton icon={ArrowLeftIcon} label="The one before" disabled={at <= 0} onPress={() => goTo(at - 1)} />
            <Words size={12.5}>
              {at + 1} of {echoes.length}
            </Words>
            <IconButton icon={ArrowRightIcon} label="The one after" disabled={at >= echoes.length - 1} onPress={() => goTo(at + 1)} />
          </View>
        ) : (
          <Select
            title="Lists cut after"
            style={styles.stepper}
            value={String(truncate)}
            options={withValue(TRUNCATE_OPTIONS, truncate).map((t) => ({ value: String(t), label: `≤ ${t.toLocaleString()} items` }))}
            onChange={(value) => onTruncate(Number(value))}
          />
        )}
        <IconButton
          icon={CopyIcon}
          label="Copy the message"
          disabled={shown?.message === undefined}
          onPress={() => shown && copy(yamlText(shown.message), 'the message')}
        />
        {onPublish && (
          <IconButton icon={PencilIcon} label="Edit and publish" disabled={unpublishable !== null} onPress={() => shown && onPublish(shown.message)} />
        )}
      </Toolbar>
      <Field
        mono
        style={styles.path}
        value={fieldText}
        placeholder="Only a field: pose.position"
        onChange={(text) => {
          setFieldText(text);
          if (!text) {
            onField('');
          }
        }}
        onSubmit={() => onField(fieldText.trim())}
        onBlur={() => onField(fieldText.trim())}
      />
      {facts && shown ? (
        <Pane>
          <Words size={12} tone="muted">
            {[facts.seq, facts.at, facts.size, facts.rate, paused && 'paused'].filter(Boolean).join(' · ')}
          </Words>
          <MessageView message={shown.message} />
        </Pane>
      ) : (
        <Missing text={status.message || 'Waiting for messages…'} error={status.state === 'error'} />
      )}
    </View>
  );
}

export function RatePane({ echoes, hasHeader, window, onWindow }: { echoes: Echoes; hasHeader: boolean; window: number; onWindow: (window: number) => void }) {
  const theme = useTheme();
  const figures = useFigures(echoes.stats, hasHeader);
  const { status } = echoes;
  return (
    <Pane>
      <Select
        label="Of the latest"
        value={String(window)}
        options={withValue(WINDOW_OPTIONS, window).map((w) => ({ value: String(w), label: `${w.toLocaleString()} messages` }))}
        onChange={(value) => onWindow(Number(value))}
      />
      {figures ? (
        figures.map(({ label, value, detail, stale }) => (
          <View key={label} style={[styles.figure, { borderColor: theme.border, backgroundColor: theme.surface2, opacity: stale ? 0.6 : 1 }]}>
            <Words size={12} tone="muted">
              {label}
            </Words>
            <Words bold size={20}>
              {value}
            </Words>
            {detail && (
              <Words size={12} tone="muted">
                {detail}
              </Words>
            )}
          </View>
        ))
      ) : (
        <Words tone={status.state === 'error' ? 'danger' : 'muted'}>{status.message || 'Waiting for messages…'}</Words>
      )}
    </Pane>
  );
}

function Endpoint({ endpoint, self }: { endpoint: TopicEndpoint; self: string }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.endpoint} onPress={() => setOpen((now) => !now)}>
        <Icon of={open ? ChevronDownIcon : ChevronRightIcon} size={14} color={theme.textMuted} />
        <View style={styles.fills}>
          <Words mono size={12.5}>
            {endpoint.node}
          </Words>
          <Words size={11.5} tone="muted">
            {[endpoint.node === self && 'this dashboard', qosSummary(endpoint.qos)].filter(Boolean).join(' · ')}
          </Words>
        </View>
      </Pressable>
      {open && (
        <View style={styles.facts}>
          {endpointFacts(endpoint).map(([name, value]) => (
            <Fact key={name} name={name} value={value} />
          ))}
        </View>
      )}
    </View>
  );
}

export function InfoPane({ topic, self }: { topic: string; self: string }) {
  const details = useTopicInfo(topic);
  if (!details) {
    return <Missing text="Reading its endpoints…" />;
  }
  const { publishers, subscriptions, problems } = details;
  const types = endpointTypes(details);
  const list = (endpoints: TopicEndpoint[]) =>
    endpoints.length > 0 ? endpoints.map((endpoint, i) => <Endpoint key={i} endpoint={endpoint} self={self} />) : <Words tone="muted">None</Words>;
  return (
    <Pane>
      {problems.length > 0 && (
        <Section title="They do not talk" detail={problems.length}>
          {problems.map((problem, i) => (
            <Words key={i} tone="danger" size={12.5}>
              {publishers[problem.publisher]?.node} → {subscriptions[problem.subscription]?.node}: {problem.message}
            </Words>
          ))}
        </Section>
      )}
      {types.length > 1 && <Words tone="danger">Its endpoints disagree on its type: {types.join(', ')}</Words>}
      <Section title="Publishers" detail={publishers.length}>
        {list(publishers)}
      </Section>
      <Section title="Subscriptions" detail={subscriptions.length}>
        {list(subscriptions)}
      </Section>
    </Pane>
  );
}

export function PublishPane({ topic, type, draft, onDraft, publishings }: {
  topic: string;
  type: string;
  draft: TopicDraft | null;
  onDraft: (draft: TopicDraft) => void;
  publishings: Publishings;
}) {
  const publish = usePublish(topic, type, draft, onDraft, publishings);
  const { info, part, missing, draft: current, update, running, invalid, line } = publish;
  const [qos, setQos] = useState(false);
  const [depth, setDepth] = useState(String(current.qos.depth));
  if (missing || !info || !part) {
    return <Missing text={missing?.text ?? ''} error={missing?.error} />;
  }
  return (
    <Pane>
      <MessageForm
        info={info}
        type={part.type}
        value={current.message}
        initial={part.default}
        disabled={running}
        onChange={(message) => update({ message })}
      />
      {!running && (
        <Tabs
          value={current.mode}
          options={[
            { value: 'once', label: 'Once' },
            { value: 'rate', label: 'Repeatedly' },
          ]}
          onChange={(mode) => update({ mode })}
        />
      )}
      {current.mode === 'rate' && (
        <View style={styles.beside}>
          <Field label="Hz" keyboard="numeric" value={current.rate} disabled={running} onChange={(rate) => update({ rate })} style={styles.fills} />
          <Field
            label="Times"
            keyboard="numeric"
            placeholder="until stopped"
            value={current.times}
            disabled={running}
            onChange={(times) => update({ times })}
            style={styles.fills}
          />
        </View>
      )}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: qos }} style={styles.endpoint} onPress={() => setQos((now) => !now)}>
        <Words size={12.5} tone="muted">
          {publish.qosText}
        </Words>
      </Pressable>
      {qos && (
        <>
          <Select
            label="Reliability"
            value={current.qos.reliability}
            options={RELIABILITIES}
            disabled={running}
            onChange={(reliability) => update({ qos: { ...current.qos, reliability } })}
          />
          <Select
            label="Durability"
            value={current.qos.durability}
            options={DURABILITIES}
            disabled={running}
            onChange={(durability) => update({ qos: { ...current.qos, durability } })}
          />
          <Field label="Depth" keyboard="numeric" value={depth} disabled={running} onChange={setDepth} onBlur={() => publish.setDepth(depth)} />
        </>
      )}
      {running ? (
        <Button icon={StopIcon} kind="danger" label="Stop" onPress={publish.stop} />
      ) : (
        <Button icon={SendIcon} kind="primary" label={publish.startLabel} disabled={invalid !== null} onPress={publish.start} />
      )}
      {(invalid || line) && <Words tone={invalid ? 'danger' : TONES[line!.tone]}>{invalid ?? line!.text}</Words>}
    </Pane>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  path: { marginHorizontal: 8, marginTop: 6 },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  figure: { gap: 2, padding: 12, borderWidth: 1, borderRadius: 10 },
  endpoint: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  facts: { gap: 4, paddingLeft: 20 },
  beside: { flexDirection: 'row', gap: 8 },
});
