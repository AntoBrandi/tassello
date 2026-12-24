// A twist_mux as a multiplexer: its locks above, gating it from its top; its
// inputs in order of priority, each wired to its pin on the mux, a dashed line
// under those the locks leave; the mux, its arm joining the input that has the
// priority to its output; the output. Each message moves along its wire as it
// came: those that pass go on through the arm to the output, the others stop
// at the mux, red if a lock stopped them. In the widget's own pixels: the
// cards are HTML, over an SVG of the wires; the messages are drawn frame by
// frame, outside React (scene.ts moves them).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';

import type { MuxInput, MuxLock, MuxRelay, TwistMuxState } from '../../../shared/twist_mux.ts';
import { LockIcon, UnlockIcon, WarningIcon } from '../../icons.tsx';
import { NOT_ALLOWED, type MuxControls } from './controls.ts';
import { useConfirm } from './MuxControls.tsx';
import {
  activity,
  formatTimeout,
  lockControl,
  lockStatus,
  muxLayout,
  PAD,
  publishersText,
  shortType,
  twistText,
  type InputStatus,
  type Point,
  type Rect,
} from './model.ts';
import { MuxFlow, muxScene, type Dot } from './scene.ts';

const SVG = 'http://www.w3.org/2000/svg';
// Narrower, a lock of one line shows its name only
const NARROW_LOCK_PX = 140;

function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function points(list: Point[]): string {
  return list.map((p) => `${p.x},${p.y}`).join(' ');
}

function InputCard({
  input,
  status,
  state,
  now,
  rect,
  compact,
}: {
  input: MuxInput;
  status: InputStatus;
  state: TwistMuxState;
  now: number;
  rect: Rect;
  compact: boolean;
}) {
  const latest = input.lastAt === null ? '' : `Latest: ${twistText(input.twist)}, ${activity(input.lastAt, 0, now)}`;
  const title = [
    `${input.name}: priority ${input.priority}, timeout ${formatTimeout(input.timeout)}`,
    `${input.topic}${input.publishers.length > 0 ? `, published by ${publishersText(input.publishers, state.self)}` : ', no publisher'}`,
    `${status.tag}. ${status.text}`,
    latest,
    input.error,
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <div
      className={`mux-card mux-input ${status.kind}${compact ? ' compact' : ''}`}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      title={title}
    >
      <span className="mux-priority" aria-label={`Priority ${input.priority}`}>
        {input.priority}
      </span>
      <span className="mux-name">{input.name}</span>
      {input.error && <WarningIcon className="mux-warning" width={13} height={13} />}
      <span className="mux-tag">{status.tag}</span>
      {!compact && (
        <span className="mux-sub">
          <code>{input.topic}</code>
          <span className="mux-dim"> · {activity(input.lastAt, input.rate, now)}</span>
          {input.timeout > 0 && <span className="mux-dim"> · ⏱ {formatTimeout(input.timeout)}</span>}
        </span>
      )}
    </div>
  );
}

// Locks it, or releases it: its icon, what it will be. A release asks twice
// (but the relay's priority, toggled as a joystick's button does), saying so.
function LockButton({ lock, relay, controls }: { lock: MuxLock; relay: MuxRelay | null; controls: MuxControls }) {
  const control = lockControl(lock, relay);
  const { armed, arm, disarm } = useConfirm();
  const key = `lock ${lock.name}`;
  const why = controls.allowed ? control.disabled : NOT_ALLOWED;
  const confirm = !control.locked && !control.viaRelay;
  const Icon = control.locked ? LockIcon : UnlockIcon;
  return (
    <button
      type="button"
      className={`mux-lock-button${armed ? ' armed' : ''}${controls.pending === key ? ' pending' : ''}`}
      disabled={controls.pending !== null || why !== ''}
      title={why || (armed ? `Click again to release ${lock.name}` : control.title)}
      aria-label={armed ? `Confirm: ${control.label} ${lock.name}` : `${control.label} ${lock.name}`}
      onClick={(e) => {
        e.stopPropagation();
        if (confirm && !armed) {
          arm();
          return;
        }
        disarm();
        controls.send(key, { kind: 'lock', lock: lock.name, locked: control.locked });
      }}
    >
      <Icon width={12} height={12} />
      {armed && <span>{control.label}?</span>}
    </button>
  );
}

function LockCard({
  lock,
  state,
  now,
  rect,
  compact,
  controls,
}: {
  lock: MuxLock;
  state: TwistMuxState;
  now: number;
  rect: Rect;
  compact: boolean;
  controls: MuxControls | null;
}) {
  const status = lockStatus(lock, now);
  const title = [
    `Lock ${lock.name}: priority ${lock.priority}, timeout ${formatTimeout(lock.timeout)}`,
    `${lock.topic} (std_msgs/Bool)${lock.publishers.length > 0 ? `, published by ${publishersText(lock.publishers, state.self)}` : ', no publisher'}`,
    status.text,
    lock.lastAt === null ? '' : `Latest: ${String(lock.value)}, ${activity(lock.lastAt, 0, now)}`,
    lock.error,
  ]
    .filter(Boolean)
    .join('\n');
  const Icon = lock.locked ? LockIcon : UnlockIcon;
  return (
    <div
      className={`mux-card mux-lock ${lock.locked ? 'locked' : 'free'}${compact ? ' compact' : ''}${controls ? ' controlled' : ''}`}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      title={title}
    >
      <Icon className="mux-lock-icon" width={14} height={14} />
      <span className="mux-name">{lock.name}</span>
      {lock.error && <WarningIcon className="mux-warning" width={13} height={13} />}
      {compact ? (
        // Narrow, its name first
        rect.w >= NARROW_LOCK_PX && (
          <span className="mux-priority" aria-label={`Priority ${lock.priority}`}>
            {lock.priority}
          </span>
        )
      ) : (
        <span className="mux-sub">
          <span className="mux-state">{status.tag}</span>{' '}
          <span className="mux-priority inline" aria-label={`Priority ${lock.priority}`}>
            {lock.priority}
          </span>
          <code className="mux-dim"> {lock.topic}</code>
        </span>
      )}
      {controls && (
        <LockButton lock={lock} relay={state.relay} controls={controls} />
      )}
    </div>
  );
}

function OutputCard({ state, now, rect, compact }: { state: TwistMuxState; now: number; rect: Rect; compact: boolean }) {
  const { output } = state;
  const from = output.lastAt === null ? '' : output.source ? `from ${output.source}` : 'from another publisher';
  const title = [
    `Output ${output.topic ?? '(not found)'}${state.outputType ? `: ${state.outputType}` : ''}`,
    output.lastAt === null ? 'No message since watched' : `Latest: ${twistText(output.twist)}, ${activity(output.lastAt, 0, now)}, ${from}`,
    output.publishers.length > 0 ? `Also published by ${publishersText(output.publishers, state.self)}, bypassing the mux` : '',
    output.error,
  ]
    .filter(Boolean)
    .join('\n');
  const recent = output.lastAt !== null && now - output.lastAt < 1500;
  return (
    <div
      className={`mux-card mux-output${recent ? ' flowing' : ''}${compact ? ' compact' : ''}`}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      title={title}
    >
      <code className="mux-name">{output.topic ?? 'output'}</code>
      <span className="mux-rate">{activity(output.lastAt, output.rate, now)}</span>
      {!compact && (
        <>
          <span className="mux-sub mux-dim">
            {shortType(state.outputType)}
            {from && ` · ${from}`}
          </span>
          <span className="mux-sub mux-twist">{output.twist ? twistText(output.twist) : '–'}</span>
        </>
      )}
      {(output.publishers.length > 0 || output.error) && (
        <span className="mux-sub mux-bypass">
          <WarningIcon width={12} height={12} />
          {output.error || `also ${publishersText(output.publishers, state.self)}`}
        </span>
      )}
    </div>
  );
}

export function MuxDiagram({
  state,
  now,
  animate,
  controls,
}: {
  state: TwistMuxState;
  now: number;
  animate: boolean;
  // Its locks' buttons; null: none
  controls: MuxControls | null;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { width, height } = useSize(scrollRef);
  const layout = useMemo(
    () => muxLayout(width, height, state.inputs.length, state.locks.length),
    [width, height, state.inputs.length, state.locks.length],
  );
  const scene = muxScene(state, layout, now);
  const { ordered, statuses, lane, passing, armEnd, bypass, labelY, lineY } = scene;
  const { mux, outPin } = layout;

  // ── The messages, frame by frame ──
  const flow = useMemo(() => new MuxFlow(), []);
  const dotsRef = useRef<SVGGElement>(null);
  const armRef = useRef<SVGLineElement>(null);
  const live = useRef(scene);
  live.current = scene;

  useEffect(() => {
    // Not drawn while hidden: not queued either
    if (animate && !document.hidden) {
      flow.add(live.current, performance.now());
    }
    // Once per update: not again when the widget renders for other reasons
  }, [state, animate, flow]);

  // The arm and the dots. Their SVG is drawn once the widget is measured,
  // after this first runs: looked for at each frame.
  useEffect(() => {
    if (!animate) {
      return;
    }
    const circles = new Map<Dot, SVGCircleElement>();
    let frame = 0;
    const step = (t: number) => {
      flow.step(live.current, t);
      const { outPin: pivot } = live.current.layout;
      if (flow.arm) {
        place(armRef.current, { x1: pivot.x, y1: pivot.y, x2: flow.arm.x, y2: flow.arm.y });
      }
      for (const [dot, circle] of circles) {
        if (!flow.dots.includes(dot)) {
          circle.remove();
          circles.delete(dot);
        }
      }
      for (const dot of flow.dots) {
        let circle = circles.get(dot);
        if (!circle) {
          circle = document.createElementNS(SVG, 'circle');
          dotsRef.current?.appendChild(circle);
          circles.set(dot, circle);
        }
        circle.setAttribute('class', `mux-dot ${dot.kind}${dot.burst ? ' stopped' : ''}`);
        place(circle, { cx: dot.x, cy: dot.y, r: dot.r, opacity: dot.opacity });
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      for (const circle of circles.values()) {
        circle.remove();
      }
      flow.clear();
    };
  }, [animate, flow]);

  const muxPath = `M${mux.x0} ${mux.top}L${mux.x1} ${mux.top + mux.slant}L${mux.x1} ${mux.bottom - mux.slant}L${mux.x0} ${mux.bottom}Z`;
  const arm = `mux-arm${passing ? ' passing' : lane >= 0 ? ' holding' : ' open'}`;

  return (
    <div className="mux-scroll" ref={scrollRef}>
      {width > 0 && (
        <div className="mux-diagram" style={{ width: layout.width, height: layout.height }}>
          <svg className="mux-svg" width={layout.width} height={layout.height} aria-hidden="true">
            {state.locks.map((lock, i) =>
              layout.lockPaths[i] ? (
                <polyline key={lock.name} className={`mux-wire lock${lock.locked ? ' locked' : ''}`} points={points(layout.lockPaths[i])} />
              ) : null,
            )}
            {ordered.map((input, i) => (
              <Wire key={input.name} className={`mux-wire input ${statuses[i].kind}`} between={layout.inputWires[i]} />
            ))}
            {lineY !== null && <line className="mux-lockline" x1={PAD} y1={lineY} x2={mux.x0} y2={lineY} />}
            <polyline className={`mux-wire output${passing ? ' passing' : ''}`} points={points(layout.outputPath)} />
            {bypass && <Wire className="mux-wire bypass" between={bypass} />}
            <path className={`mux-shape${state.lockPriority > 0 ? ' locked' : ''}${state.found ? '' : ' gone'}`} d={muxPath} />
            {ordered.map((input, i) => (
              <circle
                key={input.name}
                className={`mux-pin${i === lane ? ' selected' : ''}`}
                cx={layout.inputWires[i][1].x}
                cy={layout.inputWires[i][1].y}
                r={3.2}
              />
            ))}
            {animate ? <line ref={armRef} className={arm} /> : <Wire className={arm} between={[outPin, armEnd]} />}
            <circle className={`mux-pin out${passing ? ' selected' : ''}`} cx={outPin.x} cy={outPin.y} r={4} />
            <text className="mux-label" x={(mux.x0 + mux.x1) / 2} y={labelY}>
              MUX
            </text>
            {!state.found && (
              <text className="mux-label gone" x={(mux.x0 + mux.x1) / 2} y={(mux.top + mux.bottom) / 2}>
                off
              </text>
            )}
            <g ref={dotsRef} className="mux-dots" />
          </svg>
          {state.locks.map((lock, i) =>
            layout.locks[i] ? (
              <LockCard
                key={lock.name}
                lock={lock}
                state={state}
                now={now}
                rect={layout.locks[i]}
                compact={layout.compactSides}
                controls={controls}
              />
            ) : null,
          )}
          {ordered.map((input, i) => (
            <InputCard
              key={input.name}
              input={input}
              status={statuses[i]}
              state={state}
              now={now}
              rect={layout.inputs[i]}
              compact={layout.compact}
            />
          ))}
          <OutputCard state={state} now={now} rect={layout.output} compact={layout.compactSides} />
          {lineY !== null && (
            <div
              className="mux-lockline-label"
              style={{ left: PAD + 4, top: lineY }}
              title={`Below priority ${state.lockPriority}, the inputs are masked while ${state.lockedBy} is locked`}
            >
              <LockIcon width={11} height={11} />
              {state.lockedBy} · {state.lockPriority}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Wire({ className, between: [from, to] }: { className: string; between: [Point, Point] }) {
  return <line className={className} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />;
}

function place(element: SVGElement | null, attributes: Record<string, number>): void {
  for (const [name, value] of Object.entries(attributes)) {
    element?.setAttribute(name, value.toFixed(2));
  }
}
