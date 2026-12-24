// The page's Twist Mux inspector (src/client/widgets/twist_mux), drawn natively:
// the wires and the messages on a canvas, the cards over it. What the page says
// when a card is pointed at is in a sheet, with what locks or releases a lock.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';

import type { MuxRelay, TwistMuxState } from '../../../src/shared/twist_mux.ts';
import { GamepadIcon, LockIcon, MinusIcon, PlusIcon, UndoIcon, UnlockIcon, WarningIcon } from '../../../src/client/icons.tsx';
import {
  MAX_SEGMENTS,
  NOT_ALLOWED,
  relayControls,
  segmentHeight,
  stepKind,
  type MuxControls,
  type RelayButton,
  type RelayStepper,
} from '../../../src/client/widgets/twist_mux/controls.ts';
import {
  activity,
  formatTimeout,
  inputStatus,
  lockControl,
  lockStatus,
  muxLayout,
  PAD,
  publishersText,
  shortType,
  stepText,
  turboSpeeds,
  twistText,
  typesText,
  typesTitle,
  type InputKind,
  type Rect,
} from '../../../src/client/widgets/twist_mux/model.ts';
import { MuxFlow, muxScene, type MuxScene } from '../../../src/client/widgets/twist_mux/scene.ts';
import { twistMux, useTwistMux, type TwistMuxConfig } from '../../../src/client/widgets/twist_mux/twist_mux.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Select } from '../fields.tsx';
import { Message } from '../panels/Reached.tsx';
import { Button, Dot, Fact, IconButton, Scroll, Tag, Toolbar, Words, type Tone } from '../parts.tsx';
import { Sheet } from '../sheet.tsx';
import { SurfaceView, useSurface } from '../surface.tsx';
import { Icon, type PageIcon } from '../svg.tsx';
import { useTheme, type Theme } from '../theme.ts';
import { drawMux, faded } from './twist_mux/draw.ts';

// Narrower, a lock of one line shows its name only
const NARROW_LOCK = 140;
const LINE_TONES: Record<string, Tone> = { ok: 'success', idle: 'muted', warn: 'warning', error: 'danger' };

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
    const listening = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => listening.remove();
  }, []);
  return reduced;
}

// The card whose sheet is open
type Card = { kind: 'input' | 'lock'; name: string } | { kind: 'output' };

function TwistMuxWidget({ config }: WidgetProps<TwistMuxConfig>) {
  const theme = useTheme();
  const [chosen, setChosen] = useState('');
  const { node, candidates, state, message, now, controls, line, diagnostics } = useTwistMux(config, chosen);
  const reduced = useReducedMotion();
  const [card, setCard] = useState<Card | null>(null);
  return (
    <View style={styles.whole}>
      <Toolbar style={styles.bar}>
        {candidates.length > 1 ? (
          <Select
            title="twist_mux node"
            value={node}
            options={candidates.map((value) => ({ value, label: value }))}
            onChange={setChosen}
            style={styles.shrinks}
          />
        ) : (
          <Words bold mono size={12} lines={1} style={styles.shrinks}>
            {node}
          </Words>
        )}
        {state && (state.inputType || state.outputType) && (
          <Tag text={typesText(state.inputType, state.outputType)} title={typesTitle(state.inputType, state.outputType)} />
        )}
        <View style={styles.space} />
        {diagnostics && (
          <View accessible accessibilityLabel={diagnostics.title} style={styles.said}>
            <View style={[styles.saidDot, { backgroundColor: theme.levels[(['ok', 'warn', 'error', 'stale'] as const)[diagnostics.level]] }]} />
            <Words size={11} tone="muted">
              {diagnostics.label}
            </Words>
          </View>
        )}
      </Toolbar>
      {controls && state?.relay && <RelayBar relay={state.relay} controls={controls} />}
      {message && <Message {...message} />}
      {!message && state && <Diagram state={state} now={now} animate={config.animate && !reduced} onOpen={setCard} />}
      {line && (
        <View style={[styles.line, { borderColor: theme.border }]}>
          <Dot tone={LINE_TONES[line.tone]} />
          <Words size={12} lines={2} tone={line.tone === 'ok' ? 'muted' : LINE_TONES[line.tone]} style={styles.shrinks}>
            {line.text}
          </Words>
        </View>
      )}
      {state && card && <CardSheet card={card} state={state} now={now} controls={controls} onClose={() => setCard(null)} />}
    </View>
  );
}

function Diagram({ state, now, animate, onOpen }: {
  state: TwistMuxState;
  now: number;
  animate: boolean;
  onOpen: (card: Card) => void;
}) {
  const theme = useTheme();
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const layout = useMemo(
    () => muxLayout(width, height, state.inputs.length, state.locks.length),
    [width, height, state.inputs.length, state.locks.length],
  );
  const scene = muxScene(state, layout, now);
  const { ordered, statuses, lineY } = scene;

  const surface = useSurface();
  const flow = useMemo(() => new MuxFlow(), []);
  const live = useRef({ scene, theme, animate });
  live.current = { scene, theme, animate };
  // The frame asked for, 0 if none: only while something moves
  const frame = useRef(0);
  const run = useCallback(() => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      const shown = live.current;
      const moves = shown.animate && flow.step(shown.scene, performance.now());
      surface.draw((context, _width, _height, ratio) =>
        drawMux(context, ratio, shown.scene, shown.animate ? flow : null, shown.theme),
      );
      if (moves) {
        run();
      }
    });
  }, [flow, surface]);
  useEffect(() => {
    if (animate) {
      flow.add(live.current.scene, performance.now());
    }
  }, [state, animate, flow]);
  // Whatever it is drawn again for
  useEffect(run);
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      flow.clear();
    },
    [flow],
  );

  return (
    <View style={styles.space} onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}>
      {width > 0 && (
        <Scroll contentContainerStyle={{ width: layout.width, height: layout.height }}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <SurfaceView surface={surface} style={styles.space} />
          </View>
          {state.locks.map((lock, i) =>
            layout.locks[i] ? <LockCard key={lock.name} scene={scene} i={i} now={now} onOpen={onOpen} /> : null,
          )}
          {ordered.map((input, i) => (
            <InputCard key={input.name} scene={scene} i={i} now={now} onOpen={onOpen} />
          ))}
          <OutputCard scene={scene} now={now} onOpen={onOpen} />
          {lineY !== null && (
            <View pointerEvents="none" style={[styles.lockLine, { top: lineY - 9, backgroundColor: theme.dangerStrong }]}>
              <Icon of={LockIcon} size={10} color="#fff" />
              <Words size={10} bold style={styles.white}>
                {state.lockedBy} · {state.lockPriority}
              </Words>
            </View>
          )}
          {statuses.length === 0 && (
            <Words tone="muted" style={styles.none}>
              No inputs
            </Words>
          )}
        </Scroll>
      )}
    </View>
  );
}

interface CardProps {
  scene: MuxScene;
  now: number;
  onOpen: (card: Card) => void;
}

function Frame({ rect, label, tint, dashed, glow, dim, onPress, children }: {
  rect: Rect;
  label: string;
  // Of its border, and of what is behind it if it glows
  tint?: string;
  dashed?: boolean;
  glow?: boolean;
  dim?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.card,
        {
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
          backgroundColor: pressed ? theme.surface3 : theme.surface,
          borderColor: tint ?? theme.border,
          borderStyle: dashed ? 'dashed' : 'solid',
          opacity: dim ? 0.62 : 1,
        },
      ]}
      onPress={onPress}
    >
      {glow && tint && <View style={[StyleSheet.absoluteFill, { backgroundColor: faded(tint, 0.125) }]} />}
      {children}
    </Pressable>
  );
}

function Priority({ value, on }: { value: number; on?: string }) {
  const theme = useTheme();
  return (
    <Words
      size={11}
      bold
      mono
      style={[styles.priority, { backgroundColor: on ?? theme.surface3 }, on !== undefined && styles.white]}
      title={`Priority ${value}`}
    >
      {value}
    </Words>
  );
}

function State({ text, color }: { text: string; color?: string }) {
  const theme = useTheme();
  return (
    <Words size={10} bold style={[styles.state, { color: color ?? theme.textMuted }]}>
      {text.toUpperCase()}
    </Words>
  );
}

function tagColor(kind: InputKind, theme: Theme): string {
  const { ok, error } = theme.levels;
  return kind === 'passing' || kind === 'holding' ? ok : kind === 'locked' ? error : kind === 'blocked' ? theme.text : theme.textMuted;
}

function InputCard({ scene, i, now, onOpen }: CardProps & { i: number }) {
  const theme = useTheme();
  const { layout, ordered, statuses } = scene;
  const input = ordered[i];
  const { kind, tag, text } = statuses[i];
  const tint = kind === 'passing' || kind === 'holding' ? theme.levels.ok : kind === 'locked' ? theme.levels.error : undefined;
  return (
    <Frame
      rect={layout.inputs[i]}
      label={`${input.name}, priority ${input.priority}: ${tag}. ${text}`}
      tint={tint}
      dashed={kind === 'holding'}
      glow={kind === 'passing' || kind === 'locked'}
      dim={kind === 'idle' || kind === 'never'}
      onPress={() => onOpen({ kind: 'input', name: input.name })}
    >
      <View style={styles.row}>
        <Priority value={input.priority} on={kind === 'passing' ? theme.levels.ok : undefined} />
        <Words size={12.5} bold lines={1} style={styles.space}>
          {input.name}
        </Words>
        {input.error !== '' && <Icon of={WarningIcon} size={13} color={theme.levels.warn} />}
        <State text={tag} color={tagColor(kind, theme)} />
      </View>
      {!layout.compact && (
        <View style={styles.row}>
          <Words size={11} mono lines={1} style={styles.shrinks}>
            {input.topic}
          </Words>
          <Words size={11} tone="muted" lines={1}>
            · {activity(input.lastAt, input.rate, now)}
          </Words>
        </View>
      )}
    </Frame>
  );
}

function LockCard({ scene: { layout, state }, i, now, onOpen }: CardProps & { i: number }) {
  const theme = useTheme();
  const lock = state.locks[i];
  const rect = layout.locks[i];
  const { tag, text } = lockStatus(lock, now);
  const red = theme.levels.error;
  const priority = <Priority value={lock.priority} on={lock.locked ? red : undefined} />;
  return (
    <Frame
      rect={rect}
      label={`Lock ${lock.name}, priority ${lock.priority}: ${text}`}
      tint={lock.locked ? red : undefined}
      glow={lock.locked}
      onPress={() => onOpen({ kind: 'lock', name: lock.name })}
    >
      <View style={styles.row}>
        <Icon of={lock.locked ? LockIcon : UnlockIcon} size={14} color={lock.locked ? red : theme.textMuted} />
        <Words size={12} bold lines={1} style={styles.space}>
          {lock.name}
        </Words>
        {lock.error !== '' && <Icon of={WarningIcon} size={13} color={theme.levels.warn} />}
        {layout.compactSides && rect.w >= NARROW_LOCK && priority}
      </View>
      {!layout.compactSides && (
        <View style={styles.row}>
          <State text={tag} color={lock.locked ? red : theme.levels.ok} />
          {priority}
        </View>
      )}
    </Frame>
  );
}

function OutputCard({ scene: { layout, state }, now, onOpen }: CardProps) {
  const theme = useTheme();
  const { output, self } = state;
  const { ok, warn } = theme.levels;
  const recent = output.lastAt !== null && now - output.lastAt < 1500;
  const from = output.lastAt === null ? '' : output.source ? `from ${output.source}` : 'from another publisher';
  const rate = activity(output.lastAt, output.rate, now);
  return (
    <Frame
      rect={layout.output}
      label={`Output ${output.topic ?? 'not found'}: ${rate}${from && `, ${from}`}`}
      tint={recent ? ok : undefined}
      onPress={() => onOpen({ kind: 'output' })}
    >
      <View style={styles.row}>
        <Words size={12} bold mono lines={1} style={styles.space}>
          {output.topic ?? 'output'}
        </Words>
        <Words size={11} style={{ color: recent ? ok : theme.textMuted }}>
          {rate}
        </Words>
      </View>
      {!layout.compactSides && (
        <>
          <Words size={11} tone="muted" lines={1}>
            {[shortType(state.outputType), from].filter(Boolean).join(' · ')}
          </Words>
          <Words size={11} mono lines={1}>
            {output.twist ? twistText(output.twist) : '–'}
          </Words>
        </>
      )}
      {(output.publishers.length > 0 || output.error !== '') && (
        <View style={styles.row}>
          <Icon of={WarningIcon} size={12} color={warn} />
          <Words size={11} lines={1} style={[styles.shrinks, { color: warn }]}>
            {output.error || `also ${publishersText(output.publishers, self)}`}
          </Words>
        </View>
      )}
    </Frame>
  );
}

// All about a card, as it is now; and a lock's button
function CardSheet({ card, state, now, controls, onClose }: {
  card: Card;
  state: TwistMuxState;
  now: number;
  controls: MuxControls | null;
  onClose: () => void;
}) {
  const input = card.kind === 'input' ? state.inputs.find(({ name }) => name === card.name) : undefined;
  const lock = card.kind === 'lock' ? state.locks.find(({ name }) => name === card.name) : undefined;
  const latest = (lastAt: number | null, what: string) =>
    lastAt === null ? 'No message since watched' : `${what}, ${activity(lastAt, 0, now)}`;
  const publishers = (list: string[]) => publishersText(list, state.self) || 'None';
  if (input) {
    const { tag, text } = inputStatus(input, state, now);
    return (
      <Sheet title={input.name} open onClose={onClose}>
        <About problem={input.error}>{`${tag}. ${text}`}</About>
        <Fact name="Priority" value={`${input.priority}`} />
        <Fact name="Timeout" value={formatTimeout(input.timeout)} />
        <Fact name="Topic" value={input.topic} mono />
        <Fact name="Publishers" value={publishers(input.publishers)} mono />
        <Fact name="Latest" value={latest(input.lastAt, twistText(input.twist))} />
        <Fact name="Rate" value={activity(input.lastAt, input.rate, now)} />
      </Sheet>
    );
  }
  if (lock) {
    const control = lockControl(lock, state.relay);
    const why = controls?.allowed ? control.disabled : NOT_ALLOWED;
    return (
      <Sheet title={`Lock ${lock.name}`} open onClose={onClose}>
        <About problem={lock.error}>{lockStatus(lock, now).text}</About>
        <Fact name="Priority" value={`${lock.priority}`} />
        <Fact name="Timeout" value={formatTimeout(lock.timeout)} />
        <Fact name="Topic" value={lock.topic} mono />
        <Fact name="Publishers" value={publishers(lock.publishers)} mono />
        <Fact name="Latest" value={latest(lock.lastAt, String(lock.value))} />
        {controls && (
          <View style={styles.control}>
            <Words size={12.5} tone="muted">
              {why || control.title}
            </Words>
            <Button
              label={control.label}
              icon={control.locked ? LockIcon : UnlockIcon}
              kind={control.locked ? 'primary' : 'danger'}
              disabled={why !== '' || controls.pending !== null}
              onPress={() => {
                controls.send(`lock ${lock.name}`, { kind: 'lock', lock: lock.name, locked: control.locked });
                onClose();
              }}
            />
          </View>
        )}
      </Sheet>
    );
  }
  const { output } = state;
  return (
    <Sheet title="Output" open={card.kind === 'output'} onClose={onClose}>
      <About problem={output.error}>
        {output.publishers.length > 0 ? `Also published by ${publishers(output.publishers)}, bypassing the mux` : ''}
      </About>
      <Fact name="Topic" value={output.topic ?? 'Not found'} mono />
      <Fact name="Type" value={state.outputType ?? 'Not known'} mono />
      <Fact name="Latest" value={latest(output.lastAt, twistText(output.twist))} />
      <Fact name="From" value={output.lastAt === null ? '–' : (output.source ?? 'Another publisher')} />
      <Fact name="Rate" value={activity(output.lastAt, output.rate, now)} />
    </Sheet>
  );
}

function About({ children, problem }: { children: string; problem: string }) {
  return (
    <>
      {children !== '' && <Words style={styles.about}>{children}</Words>}
      {problem !== '' && (
        <Words tone="warning" style={styles.about}>
          {problem}
        </Words>
      )}
    </>
  );
}

// The joystick relay's priority and turbo
function RelayBar({ relay, controls }: { relay: MuxRelay; controls: MuxControls }) {
  const theme = useTheme();
  const { title, modes, steppers, reset } = relayControls(relay, controls);
  const speeds = turboSpeeds(relay);
  return (
    <Toolbar style={styles.relay}>
      <View accessible accessibilityLabel={title}>
        <Icon of={GamepadIcon} size={17} color={relay.error ? theme.levels.warn : theme.textMuted} />
      </View>
      <View style={[styles.modes, { backgroundColor: theme.surface2, borderColor: theme.border, opacity: modes[0].pending ? 0.6 : 1 }]}>
        {modes.map((mode) => (
          <Pressable
            key={mode.label}
            accessibilityRole="button"
            accessibilityLabel={mode.title}
            accessibilityState={{ selected: mode.active, disabled: mode.disabled }}
            disabled={mode.disabled}
            style={({ pressed }) => [
              styles.mode,
              { backgroundColor: mode.active ? theme.accentStrong : pressed ? theme.surface3 : 'transparent' },
              mode.disabled && !mode.active && styles.disabled,
            ]}
            onPress={mode.press}
          >
            <Words size={12.5} bold tone="muted" style={mode.active && styles.white}>
              {mode.label}
            </Words>
          </Pressable>
        ))}
      </View>
      {steppers.map((stepper) => (
        <Stepper key={stepper.label} stepper={stepper} />
      ))}
      {reset && <StepButton button={reset} label={reset.title} icon={UndoIcon} />}
      {speeds && (
        <Words size={11} tone="muted" title={speeds.title}>
          {speeds.text}
        </Words>
      )}
    </Toolbar>
  );
}

function StepButton({ button, label, icon }: { button: RelayButton; label: string; icon: PageIcon }) {
  const theme = useTheme();
  return (
    <IconButton
      icon={icon}
      label={label}
      tone="plain"
      size={36}
      disabled={button.disabled}
      style={{ backgroundColor: theme.surface3 }}
      onPress={button.press}
    />
  );
}

function Stepper({ stepper: { label, title, range, steps, down, up } }: { stepper: RelayStepper }) {
  const theme = useTheme();
  const text = stepText(range, steps);
  const colors = { on: theme.accent, maybe: faded(theme.accent, 0.4), off: theme.borderStrong };
  return (
    <View style={styles.stepper}>
      <Words size={11} bold tone="muted" title={title}>
        {label}
      </Words>
      <StepButton button={down} label={`${label}: ${down.title}`} icon={MinusIcon} />
      <View accessible accessibilityLabel={`${label}: step ${text}`} style={styles.meter}>
        {steps <= MAX_SEGMENTS &&
          Array.from({ length: steps }, (_, i) => (
            <View key={i} style={[styles.segment, { height: segmentHeight(i, steps), backgroundColor: colors[stepKind(range, i + 1)] }]} />
          ))}
        <Words size={11.5} mono>
          {text}
        </Words>
      </View>
      <StepButton button={up} label={`${label}: ${up.title}`} icon={PlusIcon} />
    </View>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  space: { flex: 1 },
  shrinks: { flexShrink: 1 },
  white: { color: '#fff' },
  disabled: { opacity: 0.45 },
  bar: { flexWrap: 'nowrap', gap: 8, minHeight: 34, paddingHorizontal: 10 },
  said: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  saidDot: { width: 8, height: 8, borderRadius: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 28, paddingHorizontal: 10, paddingVertical: 4, borderTopWidth: 1 },
  card: { position: 'absolute', justifyContent: 'center', gap: 3, overflow: 'hidden', paddingHorizontal: 8, borderWidth: 1, borderRadius: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  priority: { overflow: 'hidden', minWidth: 26, paddingHorizontal: 5, borderRadius: 5, textAlign: 'center' },
  state: { letterSpacing: 0.5 },
  lockLine: {
    position: 'absolute',
    left: PAD + 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 18,
    paddingHorizontal: 7,
    borderRadius: 9,
  },
  none: { padding: 24, textAlign: 'center' },
  about: { marginBottom: 6 },
  control: { gap: 8, marginTop: 12 },
  relay: { gap: 8, paddingHorizontal: 10 },
  modes: { flexDirection: 'row', padding: 2, borderWidth: 1, borderRadius: 9 },
  mode: { justifyContent: 'center', minHeight: 32, paddingHorizontal: 12, borderRadius: 7 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  meter: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  segment: { width: 5, borderRadius: 1.5 },
});

export const twistMuxWidget = defineWidget<TwistMuxConfig>({ ...twistMux, component: TwistMuxWidget });
