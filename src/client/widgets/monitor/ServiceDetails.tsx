// A service, as the ros2 service verbs show it: a request to call it with,
// once or repeatedly, and its response (call), the nodes serving and using
// it (info), its requests and responses as they go (echo, when the service
// introspects them: since Jazzy), and its type's definition.

import { useState } from 'react';

import type { GraphSnapshot } from '../../../shared/monitor.ts';
import { CopyIcon, SendIcon, ServiceIcon, StopIcon } from '../../icons.tsx';
import { copy, noEvents, SERVICE_TABS, useEchoes, useServiceCall, type ServiceTab } from './details.ts';
import { MessageForm } from './MessageForm.tsx';
import { MessageView } from './MessageView.tsx';
import { serviceEventTopic, yamlText, type Entry } from './model.ts';
import { Definition, DetailsHeader, NodeList, Section } from './parts.tsx';
import { EchoView } from './TopicDetails.tsx';

function CallView({ service, type }: { service: string; type: string }) {
  const call = useServiceCall(service, type);
  const { info, request, missing, draft: current, update, invalid, calling, repeating, busy, count, last } = call;
  if (missing || !info || !request) {
    return <p className={missing?.error ? 'mon-error' : 'mon-muted'}>{missing?.text}</p>;
  }
  return (
    <div className="mon-pane-body">
      <MessageForm
        info={info}
        type={request.type}
        value={current.request}
        initial={request.default}
        onChange={(value) => update({ request: value })}
        disabled={busy}
      />
      <div className="mon-options">
        <div className="mon-segmented" role="group" aria-label="How often">
          <button type="button" aria-pressed={!current.repeat} disabled={busy} onClick={() => update({ repeat: false })}>
            Once
          </button>
          <button type="button" aria-pressed={current.repeat} disabled={busy} onClick={() => update({ repeat: true })}>
            Repeatedly
          </button>
        </div>
        {current.repeat && (
          <label className="mon-inline">
            <input
              type="text"
              inputMode="decimal"
              className="mon-input mon-short"
              value={current.rate}
              disabled={busy}
              aria-label="Calls a second"
              onChange={(e) => update({ rate: e.target.value })}
            />
            Hz
          </label>
        )}
        <label className="mon-inline" title="How long to wait for the service, then for its response">
          Timeout
          <input
            type="text"
            inputMode="decimal"
            className="mon-input mon-short"
            value={current.timeout}
            disabled={busy}
            onChange={(e) => update({ timeout: e.target.value })}
          />
          s
        </label>
      </div>
      <div className="mon-actions">
        {repeating ? (
          <button type="button" className="button danger" onClick={call.stop}>
            <StopIcon width={14} height={14} /> Stop
          </button>
        ) : (
          <button type="button" className="button primary" disabled={invalid !== null || calling} title={invalid ?? undefined} onClick={call.start}>
            <SendIcon width={14} height={14} /> {call.startLabel}
          </button>
        )}
        {repeating && <span className="mon-result busy">{count.toLocaleString()} calls so far</span>}
      </div>
      {last && (
        <Section
          title={last.error ? 'Failed' : 'Response'}
          detail={last.detail}
        >
          {last.error ? (
            <p className="mon-error">{last.error}</p>
          ) : (
            <div className="mon-response">
              <button
                type="button"
                className="overlay-button mon-response-copy"
                title="Copy the response, as YAML"
                aria-label="Copy the response"
                onClick={() => copy(yamlText(last.response), 'the response')}
              >
                <CopyIcon width={14} height={14} />
              </button>
              <MessageView message={last.response} />
            </div>
          )}
        </Section>
      )}
    </div>
  );
}

// ros2 service echo: the service's events, which its node publishes on
// <service>/_service_event when introspecting it
function EventsView({ service, graph, truncate }: { service: string; graph: GraphSnapshot; truncate: number }) {
  const topic = serviceEventTopic(service);
  const known = graph.topics.some((t) => t.name === topic);
  const echoes = useEchoes(topic, known, 100, truncate);
  if (!known) {
    return <p className="mon-muted">{noEvents(topic)}</p>;
  }
  const { status } = echoes;
  return <EchoView {...echoes} status={{ ...status, message: status.message || 'Waiting for a call…' }} />;
}

export function ServiceDetails({
  service,
  graph,
  initialTab,
  truncate,
  onClose,
}: {
  service: Entry;
  graph: GraphSnapshot;
  initialTab: ServiceTab;
  truncate: number;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ServiceTab>(initialTab);
  const type = service.types[0] ?? '';
  const endpoints = graph.services.find((s) => s.name === service.name);
  let content;
  if (tab === 'call') {
    content = <CallView service={service.name} type={type} />;
  } else if (tab === 'info') {
    content = (
      <div className="mon-pane-body">
        <Section title="Servers" detail={endpoints?.servers.length ?? 0}>
          <NodeList nodes={endpoints?.servers ?? []} self={graph.self} empty="None: calls wait for one" />
        </Section>
        <Section title="Clients" detail={endpoints?.clients.length ?? 0}>
          <NodeList nodes={endpoints?.clients ?? []} self={graph.self} empty="None" />
        </Section>
      </div>
    );
  } else if (tab === 'echo') {
    content = <EventsView service={service.name} graph={graph} truncate={truncate} />;
  } else {
    content = type ? <Definition type={type} /> : <p className="mon-muted">Its type is not known</p>;
  }
  return (
    <section className="mon-details" aria-label={`${service.name}: details`}>
      <DetailsHeader name={service.name} type={service.types.join(', ')} Icon={ServiceIcon} tabs={SERVICE_TABS} tab={tab} onTab={setTab} onClose={onClose} />
      <div className="mon-pane">{content}</div>
    </section>
  );
}
