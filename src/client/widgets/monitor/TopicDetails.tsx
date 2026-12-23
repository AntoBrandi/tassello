// A topic, as the ros2 topic verbs show it: its messages (echo), their rate,
// bandwidth and delay (hz, bw, delay), its publishers and subscriptions with
// their QoS (info --verbose), a message to publish (pub), and its type's
// definition (ros2 interface show).

import { useEffect, useState } from 'react';

import type { PublishQos, TopicEndpoint, TopicStats } from '../../../shared/monitor.ts';
import { ArrowLeftIcon, ArrowRightIcon, CopyIcon, PauseIcon, PencilIcon, SendIcon, StopIcon, TopicIcon } from '../../icons.tsx';
import {
  copy,
  DURABILITIES,
  endpointFacts,
  endpointTypes,
  RELIABILITIES,
  TOPIC_TABS,
  TRUNCATE_OPTIONS,
  useFigures,
  usePublish,
  useShownEcho,
  useTopicDetails,
  useTopicInfo,
  WINDOW_OPTIONS,
  withValue,
  type Echoes,
  type Figure,
  type TopicDraft,
  type TopicTab,
} from './details.ts';
import { MessageForm } from './MessageForm.tsx';
import { MessageView } from './MessageView.tsx';
import { qosSummary, yamlText, type Entry } from './model.ts';
import { Definition, DetailsHeader, Dot, Section } from './parts.tsx';
import type { Publishings } from './publishing.ts';

function FigureView({ label, value, detail, stale }: Figure) {
  return (
    <div className={`mon-figure${stale ? ' stale' : ''}`}>
      <span className="mon-figure-label">{label}</span>
      <span className="mon-figure-value">{value}</span>
      {detail && <span className="mon-figure-detail">{detail}</span>}
    </div>
  );
}

function RateView({
  stats,
  status,
  hasHeader,
  window,
  onWindow,
}: {
  stats: TopicStats | null;
  status: { state: string; message: string };
  hasHeader: boolean;
  window: number;
  onWindow: (window: number) => void;
}) {
  const figures = useFigures(stats, hasHeader);
  return (
    <div className="mon-pane-body">
      <div className="mon-bar">
        <label className="mon-inline">
          Window
          <select className="mon-select" value={window} onChange={(e) => onWindow(Number(e.target.value))} title="The latest messages the figures are of (ros2 topic hz --window)">
            {withValue(WINDOW_OPTIONS, window).map((w) => (
              <option key={w} value={w}>
                {w.toLocaleString()} messages
              </option>
            ))}
          </select>
        </label>
      </div>
      {!figures ? (
        <p className={status.state === 'error' ? 'mon-error' : 'mon-muted'}>{status.message || 'Waiting for messages…'}</p>
      ) : (
        <div className="mon-figures">
          {figures.map((figure) => (
            <FigureView key={figure.label} {...figure} />
          ))}
        </div>
      )}
    </div>
  );
}

export function EchoView({
  onPublish,
  ...followed
}: Echoes & {
  // Edits the message shown, to publish it; none for those that cannot be
  onPublish?: (message: unknown) => void;
}) {
  const { echoes, status, paused, onPause, field, onField, truncate, onTruncate } = followed;
  const [fieldText, setFieldText] = useState(field);
  useEffect(() => setFieldText(field), [field]);
  const { shown, at, goTo, facts, unpublishable } = useShownEcho(followed);
  return (
    <div className="mon-pane-body echo">
      <div className="mon-bar">
        <button
          type="button"
          className="overlay-button"
          aria-pressed={paused}
          title={paused ? 'Resume' : 'Pause: go back through the latest messages'}
          aria-label={paused ? 'Resume' : 'Pause'}
          onClick={onPause}
        >
          <PauseIcon width={15} height={15} />
        </button>
        <input
          type="search"
          className="mon-input mon-field-path"
          value={fieldText}
          placeholder="Field: pose.position"
          title="Only this field of the messages (ros2 topic echo --field): names separated by dots, list items by their index. Enter to apply"
          aria-label="Only this field"
          spellCheck={false}
          onChange={(e) => {
            setFieldText(e.target.value);
            if (!e.target.value) {
              onField('');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onField(fieldText.trim());
            }
          }}
          onBlur={() => onField(fieldText.trim())}
        />
        <select
          className="mon-select"
          value={truncate}
          title="Lists and strings longer than this are cut (ros2 topic echo --truncate-length)"
          aria-label="Lists cut after"
          onChange={(e) => onTruncate(Number(e.target.value))}
        >
          {withValue(TRUNCATE_OPTIONS, truncate).map((t) => (
            <option key={t} value={t}>
              ≤ {t.toLocaleString()} items
            </option>
          ))}
        </select>
        <span className="mon-spacer" />
        <button
          type="button"
          className="overlay-button"
          title="Copy the message, as YAML"
          aria-label="Copy the message"
          disabled={!shown || shown.message === undefined}
          onClick={() => shown && copy(yamlText(shown.message), 'the message')}
        >
          <CopyIcon width={15} height={15} />
        </button>
        {onPublish && (
          <button
            type="button"
            className="overlay-button"
            title={unpublishable ?? 'Edit it and publish it'}
            aria-label="Edit and publish"
            disabled={unpublishable !== null}
            onClick={() => shown && onPublish(shown.message)}
          >
            <PencilIcon width={15} height={15} />
          </button>
        )}
      </div>
      {shown && facts ? (
        <>
          <div className="mon-echo-meta">
            {paused && echoes.length > 1 && (
              <span className="mon-stepper">
                <button type="button" className="overlay-button" aria-label="The one before" disabled={at <= 0} onClick={() => goTo(at - 1)}>
                  <ArrowLeftIcon width={13} height={13} />
                </button>
                <span>
                  {at + 1} of {echoes.length}
                </span>
                <button type="button" className="overlay-button" aria-label="The one after" disabled={at >= echoes.length - 1} onClick={() => goTo(at + 1)}>
                  <ArrowRightIcon width={13} height={13} />
                </button>
              </span>
            )}
            <span title="Its number since the widget started following the topic">{facts.seq}</span>
            <time>{facts.at}</time>
            <span>{facts.size}</span>
            {facts.rate && <span>{facts.rate}</span>}
            {paused && <span className="mon-paused">paused</span>}
          </div>
          <div className="mon-echo">
            <MessageView message={shown.message} />
          </div>
        </>
      ) : (
        <p className={status.state === 'error' ? 'mon-error' : 'mon-muted'}>{status.message || 'Waiting for messages…'}</p>
      )}
    </div>
  );
}

function Endpoint({ endpoint, self }: { endpoint: TopicEndpoint; self: string }) {
  return (
    <li>
      <details className="mon-endpoint">
        <summary>
          <span className="mon-node">{endpoint.node}</span>
          {endpoint.node === self && <span className="mon-self">this dashboard</span>}
          <span className="mon-qos">{qosSummary(endpoint.qos)}</span>
        </summary>
        <dl className="mon-facts">
          {endpointFacts(endpoint).map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </li>
  );
}

function InfoView({ topic, self }: { topic: string; self: string }) {
  const details = useTopicInfo(topic);
  if (!details) {
    return <p className="mon-muted">Reading its endpoints…</p>;
  }
  const types = endpointTypes(details);
  return (
    <div className="mon-pane-body">
      {details.problems.length > 0 && (
        <Section title="They do not talk" detail={`${details.problems.length}`}>
          <ul className="mon-problems">
            {details.problems.map((problem, i) => (
              <li key={i}>
                <span className="mon-problem-nodes">
                  {details.publishers[problem.publisher]?.node} → {details.subscriptions[problem.subscription]?.node}
                </span>
                <span>{problem.message}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {types.length > 1 && <p className="mon-error">Its endpoints disagree on its type: {types.join(', ')}</p>}
      <Section title="Publishers" detail={details.publishers.length}>
        {details.publishers.length ? (
          <ul className="mon-endpoints">
            {details.publishers.map((endpoint, i) => (
              <Endpoint key={i} endpoint={endpoint} self={self} />
            ))}
          </ul>
        ) : (
          <p className="mon-muted">None</p>
        )}
      </Section>
      <Section title="Subscriptions" detail={details.subscriptions.length}>
        {details.subscriptions.length ? (
          <ul className="mon-endpoints">
            {details.subscriptions.map((endpoint, i) => (
              <Endpoint key={i} endpoint={endpoint} self={self} />
            ))}
          </ul>
        ) : (
          <p className="mon-muted">None</p>
        )}
      </Section>
    </div>
  );
}

function PublishView({
  topic,
  type,
  draft,
  onDraft,
  publishings,
}: {
  topic: string;
  type: string;
  draft: TopicDraft | null;
  onDraft: (draft: TopicDraft) => void;
  publishings: Publishings;
}) {
  const publish = usePublish(topic, type, draft, onDraft, publishings);
  const { info, part, missing, draft: current, update, running, invalid, line } = publish;
  if (missing || !info || !part) {
    return <p className={missing?.error ? 'mon-error' : 'mon-muted'}>{missing?.text}</p>;
  }
  return (
    <div className="mon-pane-body">
      <MessageForm
        info={info}
        type={part.type}
        value={current.message}
        initial={part.default}
        onChange={(message) => update({ message })}
        disabled={running}
      />
      <div className="mon-options">
        <div className="mon-segmented" role="group" aria-label="How often">
          <button type="button" aria-pressed={current.mode === 'once'} disabled={running} onClick={() => update({ mode: 'once' })}>
            Once
          </button>
          <button type="button" aria-pressed={current.mode === 'rate'} disabled={running} onClick={() => update({ mode: 'rate' })}>
            Repeatedly
          </button>
        </div>
        {current.mode === 'rate' && (
          <>
            <label className="mon-inline">
              <input
                type="text"
                inputMode="decimal"
                className="mon-input mon-short"
                value={current.rate}
                disabled={running}
                aria-label="Rate"
                onChange={(e) => update({ rate: e.target.value })}
              />
              Hz
            </label>
            <label className="mon-inline">
              <input
                type="text"
                inputMode="numeric"
                className="mon-input mon-short"
                value={current.times}
                placeholder="∞"
                title="How many messages: empty until stopped (ros2 topic pub --times)"
                disabled={running}
                aria-label="How many messages"
                onChange={(e) => update({ times: e.target.value })}
              />
              times
            </label>
          </>
        )}
      </div>
      <details className="mon-qos-options">
        <summary>
          {publish.qosText}
        </summary>
        <div className="mon-options">
          <label className="mon-inline">
            Reliability
            <select
              className="mon-select"
              value={current.qos.reliability}
              disabled={running}
              onChange={(e) => update({ qos: { ...current.qos, reliability: e.target.value as PublishQos['reliability'] } })}
            >
              {RELIABILITIES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="mon-inline">
            Durability
            <select
              className="mon-select"
              value={current.qos.durability}
              disabled={running}
              onChange={(e) => update({ qos: { ...current.qos, durability: e.target.value as PublishQos['durability'] } })}
            >
              {DURABILITIES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="mon-inline">
            Depth
            <input
              type="number"
              min={1}
              max={1000}
              className="mon-input mon-short"
              value={current.qos.depth}
              disabled={running}
              onChange={(e) => publish.setDepth(e.target.value)}
            />
          </label>
        </div>
      </details>
      <div className="mon-actions">
        {running ? (
          <button type="button" className="button danger" onClick={publish.stop}>
            <StopIcon width={14} height={14} /> Stop
          </button>
        ) : (
          <button type="button" className="button primary" disabled={invalid !== null} title={invalid ?? undefined} onClick={publish.start}>
            <SendIcon width={14} height={14} /> {publish.startLabel}
          </button>
        )}
        {line && (
          <span className={`mon-result ${line.tone}`}>
            <Dot tone={line.tone} />
            {line.text}
          </span>
        )}
      </div>
    </div>
  );
}

export function TopicDetails({
  topic,
  self,
  initialTab,
  window,
  truncate,
  publishings,
  onClose,
}: {
  topic: Entry;
  self: string;
  initialTab: TopicTab;
  window: number;
  truncate: number;
  publishings: Publishings;
  onClose: () => void;
}) {
  const { tab, setTab, type, windowSize, setWindowSize, echoes, hasHeader, draft, saveDraft, publishMessage } = useTopicDetails(
    topic,
    initialTab,
    window,
    truncate,
  );

  let content;
  if (tab === 'echo') {
    content = <EchoView {...echoes} onPublish={publishMessage} />;
  } else if (tab === 'rate') {
    content = <RateView stats={echoes.stats} status={echoes.status} hasHeader={hasHeader} window={windowSize} onWindow={setWindowSize} />;
  } else if (tab === 'info') {
    content = <InfoView topic={topic.name} self={self} />;
  } else if (tab === 'publish') {
    content = <PublishView topic={topic.name} type={type} draft={draft} onDraft={saveDraft} publishings={publishings} />;
  } else {
    content = type ? <Definition type={type} /> : <p className="mon-muted">Its type is not known</p>;
  }

  return (
    <section className="mon-details" aria-label={`${topic.name}: details`}>
      <DetailsHeader name={topic.name} type={topic.types.join(', ')} Icon={TopicIcon} tabs={TOPIC_TABS} tab={tab} onTab={setTab} onClose={onClose} />
      <div className="mon-pane">{content}</div>
    </section>
  );
}
