// A service to call, and an action's goals: those there are, one to send

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { ActionGoal } from '../../../../src/shared/monitor.ts';
import { BanIcon, CopyIcon, SendIcon, StopIcon } from '../../../../src/client/icons.tsx';
import { useServerNow } from '../../../../src/client/target.tsx';
import {
  copy,
  goalsText,
  goalTexts,
  useCancelGoal,
  useSendGoal,
  useServiceCall,
} from '../../../../src/client/widgets/monitor/details.ts';
import { yamlText } from '../../../../src/client/widgets/monitor/model.ts';
import { Field, Tabs } from '../../fields.tsx';
import { useDialogs } from '../../panels/dialogs.tsx';
import { Button, Dot, Fact, IconButton, Tag, Words } from '../../parts.tsx';
import { useTheme } from '../../theme.ts';
import { MessageForm } from './MessageForm.tsx';
import { MessageView, Missing, Pane, Section, TONES } from './parts.tsx';

function Payload({ title, value, what, note }: { title: string; value: unknown; what: string; note?: string }) {
  return (
    <Section
      title={title}
      detail={<IconButton icon={CopyIcon} size={32} label={`Copy the ${what}`} onPress={() => copy(yamlText(value), `the ${what}`)} />}
    >
      {note && (
        <Words size={12} tone="muted">
          {note}
        </Words>
      )}
      <MessageView message={value} />
    </Section>
  );
}

export function CallPane({ service, type }: { service: string; type: string }) {
  const call = useServiceCall(service, type);
  const { info, request, missing, draft, update, invalid, calling, repeating, busy, count, last } = call;
  if (missing || !info || !request) {
    return <Missing text={missing?.text ?? ''} error={missing?.error} />;
  }
  return (
    <Pane>
      <MessageForm
        info={info}
        type={request.type}
        value={draft.request}
        initial={request.default}
        disabled={busy}
        onChange={(value) => update({ request: value })}
      />
      {!busy && (
        <Tabs
          value={draft.repeat ? 'rate' : 'once'}
          options={[
            { value: 'once', label: 'Once' },
            { value: 'rate', label: 'Repeatedly' },
          ]}
          onChange={(mode) => update({ repeat: mode === 'rate' })}
        />
      )}
      <View style={styles.beside}>
        {draft.repeat && <Field label="Hz" keyboard="numeric" value={draft.rate} disabled={busy} onChange={(rate) => update({ rate })} style={styles.fills} />}
        <Field
          label="Timeout (s)"
          keyboard="numeric"
          value={draft.timeout}
          disabled={busy}
          onChange={(timeout) => update({ timeout })}
          style={styles.fills}
        />
      </View>
      {repeating ? (
        <Button icon={StopIcon} kind="danger" label={`Stop (${count.toLocaleString()} calls so far)`} onPress={call.stop} />
      ) : (
        <Button icon={SendIcon} kind="primary" label={call.startLabel} disabled={invalid !== null || calling} onPress={call.start} />
      )}
      {invalid && <Words tone="danger">{invalid}</Words>}
      {last &&
        (last.error ? (
          <Section title="Failed" detail={last.detail}>
            <Words tone="danger">{last.error}</Words>
          </Section>
        ) : (
          <Payload title="Response" what="response" value={last.response} note={last.detail} />
        ))}
    </Pane>
  );
}

function GoalCard({ goal, now, open, onToggle, onCancel }: { goal: ActionGoal; now: number; open: boolean; onToggle?: () => void; onCancel: () => void }) {
  const theme = useTheme();
  const { done, tone, since } = goalTexts(goal, now);
  return (
    <View style={[styles.goal, { borderColor: theme.border }]}>
      <View style={styles.beside}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} disabled={!onToggle} style={styles.goalMain} onPress={onToggle}>
          <Dot tone={TONES[tone]} />
          <View style={styles.fills}>
            <Words bold tone={TONES[tone]}>
              {goal.status}
            </Words>
            <Words size={12} tone="muted">
              {[goal.id.slice(0, 8), since, goal.feedbacks > 0 && `${goal.feedbacks.toLocaleString()} feedback`].filter(Boolean).join(' · ')}
            </Words>
          </View>
          {goal.sent && <Tag text="sent here" />}
        </Pressable>
        {!done && <IconButton icon={BanIcon} tone="danger" label="Cancel this goal" onPress={onCancel} />}
      </View>
      {open && (
        <View style={styles.goalBody}>
          <Fact name="Goal ID" value={goal.id} mono />
          <Fact name="Accepted" value={new Date(goal.acceptedAt).toLocaleString()} />
          {goal.sent && <Payload title="Goal" value={goal.sent.goal} what="goal" />}
          {goal.feedback !== null ? (
            <Payload title="Latest feedback" value={goal.feedback} what="feedback" />
          ) : (
            <Words tone="muted">No feedback seen</Words>
          )}
          {goal.sent?.result != null && <Payload title="Result" value={goal.sent.result} what="result" />}
          {goal.sent?.error && <Words tone="danger">{goal.sent.error}</Words>}
          {!goal.sent && done && <Words tone="muted">Its result went to the node that sent it</Words>}
        </View>
      )}
    </View>
  );
}

export function GoalsPane({ action, type, goals, status }: {
  action: string;
  type: string;
  goals: ActionGoal[] | null;
  status: { state: string; message: string };
}) {
  const [opened, setOpened] = useState<string | null>(null);
  const now = useServerNow(1000);
  const cancel = useCancelGoal(action, type, useDialogs());
  if (status.state === 'error' || !goals) {
    return <Missing text={status.state === 'error' ? status.message : 'Reading its goals…'} error={status.state === 'error'} />;
  }
  const { running, text } = goalsText(goals);
  return (
    <Pane>
      <View style={styles.beside}>
        <Words tone="muted" style={styles.fills}>
          {text}
        </Words>
        <Button icon={BanIcon} label="Cancel all" kind="danger" disabled={running === 0} onPress={() => cancel(null)} />
      </View>
      {goals.length === 0 && <Words tone="muted">No goal yet: those its servers accept show here, whoever sends them</Words>}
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
    </Pane>
  );
}

export function SendPane({ action, type, goals }: { action: string; type: string; goals: ActionGoal[] | null }) {
  const cancel = useCancelGoal(action, type, useDialogs());
  const now = useServerNow(1000);
  const { info, part, missing, goal, edit, sending, send, failure, latest, waiting } = useSendGoal(action, type, goals);
  if (missing || !info || !part) {
    return <Missing text={missing?.text ?? ''} error={missing?.error} />;
  }
  return (
    <Pane>
      <MessageForm info={info} type={part.type} value={goal} initial={part.default} disabled={sending} onChange={edit} />
      <Button icon={SendIcon} kind="primary" label={sending ? 'Sending…' : 'Send the goal'} disabled={sending} onPress={send} />
      {failure && <Words tone="danger">{failure}</Words>}
      {latest && <GoalCard goal={latest} open now={now} onCancel={() => cancel(latest.id)} />}
      {waiting && <Words tone="muted">Sent: waiting for its status…</Words>}
    </Pane>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  beside: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  goal: { paddingBottom: 8, borderBottomWidth: 1 },
  goalMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  goalBody: { gap: 8, paddingLeft: 18 },
});
