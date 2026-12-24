// An action, as the ros2 action verbs show it, and more: what its servers are
// doing, every goal whoever sent it with its status and latest feedback, to
// cancel one or all; a goal to send (send_goal) and how it goes, its result
// once done; the nodes serving and using it (info); its type's definition.

import { useState } from 'react';

import type { ActionGoal, GraphSnapshot } from '../../../shared/monitor.ts';
import { useDialogs } from '../../dialogs.tsx';
import { ActionIcon, BanIcon, CopyIcon, SendIcon } from '../../icons.tsx';
import { useServerNow } from '../../target.tsx';
import {
  ACTION_TABS,
  copy,
  goalsText,
  goalTexts,
  useCancelGoal,
  useGoals,
  useSendGoal,
  type ActionTab,
} from './details.ts';
import { MessageForm } from './MessageForm.tsx';
import { MessageView } from './MessageView.tsx';
import { yamlText, type Entry } from './model.ts';
import { Definition, DetailsHeader, Dot, NodeList, Section } from './parts.tsx';

function Payload({ title, value, what }: { title: string; value: unknown; what: string }) {
  return (
    <Section
      title={title}
      detail={
        <button
          type="button"
          className="overlay-button mon-heading-button"
          title={`Copy the ${what}, as YAML`}
          aria-label={`Copy the ${what}`}
          onClick={() => copy(yamlText(value), `the ${what}`)}
        >
          <CopyIcon width={13} height={13} />
        </button>
      }
    >
      <MessageView message={value} />
    </Section>
  );
}

// A goal: its status, and opened its goal, feedback and result
function GoalCard({
  goal,
  open,
  onToggle,
  onCancel,
  now,
}: {
  goal: ActionGoal;
  open: boolean;
  onToggle: () => void;
  onCancel: () => void;
  now: number;
}) {
  const { done, tone, since } = goalTexts(goal, now);
  return (
    <li className={`mon-goal${open ? ' open' : ''}`}>
      <div className="mon-goal-row">
        <button type="button" className="mon-goal-main" aria-expanded={open} onClick={onToggle}>
          <Dot tone={tone} />
          <span className={`mon-goal-status ${tone}`}>{goal.status}</span>
          <span className="mon-goal-id" title={goal.id}>
            {goal.id.slice(0, 8)}
          </span>
          {goal.sent && <span className="mon-self">sent here</span>}
          <span className="mon-goal-when" title={new Date(goal.acceptedAt).toLocaleString()}>
            {since}
          </span>
          {goal.feedbacks > 0 && <span className="mon-goal-feedbacks">{goal.feedbacks.toLocaleString()} feedback</span>}
        </button>
        {!done && (
          <button type="button" className="overlay-button" title="Cancel this goal" aria-label="Cancel this goal" onClick={onCancel}>
            <BanIcon width={15} height={15} />
          </button>
        )}
      </div>
      {open && (
        <div className="mon-goal-body">
          <dl className="mon-facts">
            <div>
              <dt>Goal ID</dt>
              <dd>{goal.id}</dd>
            </div>
            <div>
              <dt>Accepted</dt>
              <dd>{new Date(goal.acceptedAt).toLocaleString()}</dd>
            </div>
          </dl>
          {goal.sent && <Payload title="Goal" value={goal.sent.goal} what="goal" />}
          {goal.feedback !== null ? (
            <Payload title="Latest feedback" value={goal.feedback} what="feedback" />
          ) : (
            <p className="mon-muted">No feedback seen</p>
          )}
          {goal.sent?.result != null && <Payload title="Result" value={goal.sent.result} what="result" />}
          {goal.sent?.error && <p className="mon-error">{goal.sent.error}</p>}
          {!goal.sent && done && <p className="mon-muted">Its result went to the node that sent it</p>}
        </div>
      )}
    </li>
  );
}

function GoalsView({
  action,
  type,
  goals,
  status,
}: {
  action: string;
  type: string;
  goals: ActionGoal[] | null;
  status: { state: string; message: string };
}) {
  const [opened, setOpened] = useState<string | null>(null);
  const now = useServerNow(1000);
  const cancel = useCancelGoal(action, type, useDialogs());
  if (status.state === 'error') {
    return <p className="mon-error">{status.message}</p>;
  }
  if (!goals) {
    return <p className="mon-muted">Reading its goals…</p>;
  }
  const { running, text } = goalsText(goals);
  return (
    <div className="mon-pane-body">
      <div className="mon-bar">
        <span className="mon-bar-text">{text}</span>
        <span className="mon-spacer" />
        <button type="button" className="button danger mon-small" disabled={running === 0} onClick={() => cancel(null)}>
          <BanIcon width={13} height={13} /> Cancel all
        </button>
      </div>
      {goals.length === 0 ? (
        <p className="mon-muted">No goal yet: those its servers accept show here, whoever sends them</p>
      ) : (
        <ul className="mon-goals">
          {goals.map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              now={now}
              open={opened === goal.id}
              onToggle={() => setOpened((current) => (current === goal.id ? null : goal.id))}
              onCancel={() => cancel(goal.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function SendView({ action, type, goals }: { action: string; type: string; goals: ActionGoal[] | null }) {
  const cancel = useCancelGoal(action, type, useDialogs());
  const now = useServerNow(1000);
  const { info, part, missing, goal, edit, sending, send, failure, latest, waiting } = useSendGoal(action, type, goals);
  if (missing || !info || !part) {
    return <p className={missing?.error ? 'mon-error' : 'mon-muted'}>{missing?.text}</p>;
  }
  return (
    <div className="mon-pane-body">
      <MessageForm
        info={info}
        type={part.type}
        value={goal}
        initial={part.default}
        onChange={edit}
        disabled={sending}
      />
      <div className="mon-actions">
        <button type="button" className="button primary" disabled={sending} onClick={send}>
          <SendIcon width={14} height={14} /> {sending ? 'Sending…' : 'Send the goal'}
        </button>
        {failure && (
          <span className="mon-result failed">
            <Dot tone="failed" />
            {failure}
          </span>
        )}
      </div>
      {latest && (
        <ul className="mon-goals">
          <GoalCard goal={latest} open now={now} onToggle={() => {}} onCancel={() => cancel(latest.id)} />
        </ul>
      )}
      {waiting && <p className="mon-muted">Sent: waiting for its status…</p>}
    </div>
  );
}

export function ActionDetails({
  action,
  graph,
  initialTab,
  onClose,
}: {
  action: Entry;
  graph: GraphSnapshot;
  initialTab: ActionTab;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ActionTab>(initialTab);
  const type = action.types[0] ?? '';
  const { goals, status } = useGoals(action.name, type, (tab === 'goals' || tab === 'send') && type !== '');

  const endpoints = graph.actions.find((a) => a.name === action.name);
  let content;
  if (tab === 'goals') {
    content = <GoalsView action={action.name} type={type} goals={goals} status={status} />;
  } else if (tab === 'send') {
    content = <SendView action={action.name} type={type} goals={goals} />;
  } else if (tab === 'info') {
    content = (
      <div className="mon-pane-body">
        <Section title="Servers" detail={endpoints?.servers.length ?? 0}>
          <NodeList nodes={endpoints?.servers ?? []} self={graph.self} empty="None: goals wait for one" />
        </Section>
        <Section title="Clients" detail={endpoints?.clients.length ?? 0}>
          <NodeList nodes={endpoints?.clients ?? []} self={graph.self} empty="None" />
        </Section>
      </div>
    );
  } else {
    content = type ? <Definition type={type} /> : <p className="mon-muted">Its type is not known</p>;
  }
  return (
    <section className="mon-details" aria-label={`${action.name}: details`}>
      <DetailsHeader name={action.name} type={action.types.join(', ')} Icon={ActionIcon} tabs={ACTION_TABS} tab={tab} onTab={setTab} onClose={onClose} />
      <div className="mon-pane">{content}</div>
    </section>
  );
}
