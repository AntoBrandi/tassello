// The Twist Mux inspector, but for its drawing: a twist_mux node as the
// multiplexer it is, live. Its inputs, the highest priority first, with their
// topics, timeouts and rates; its locks, locked or free, and the priority
// below which they mask the inputs; the input that has the priority, joined
// to the output by the mux's arm; the output, its rate, its latest command
// and where it came from; and the messages moving along the wires, those that
// pass on to the output, the others stopping at the mux. What twist_mux does
// is worked out on the robot, as twist_mux works it out, and checked against
// its output (see src/server/twist_mux.ts).

import { useCallback, useEffect, useState } from 'react';

import type { TwistMuxUpdate } from '../../../shared/protocol.ts';
import type { MuxControl } from '../../../shared/twist_mux.ts';
import { TwistMuxIcon } from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { useConnection, useConnectionStatus, useGraph, useMay, useServerNow } from '../../target.tsx';
import { isHiddenNode } from '../parameters/model.ts';
import type { WidgetBase } from '../types.ts';
import type { MuxControls } from './controls.ts';
import { muxCandidates, summary } from './model.ts';

export interface TwistMuxConfig {
  node: string;
  animate: boolean;
  controls: boolean;
}

// When nothing else does, the ages of the messages shown
const TICK_MS = 1000;
const DIAGNOSTIC_LEVELS = ['OK', 'Warning', 'Error', 'Stale'];

// The graph's nodes, its twist_muxes first; null until it comes. Of the
// target of the widget, or of the widget the properties are of.
function useNodes(enabled: boolean): string[] | null {
  return useGraph(enabled)?.nodes ?? null;
}

// Of the node property: the graph's twist_muxes, then its other nodes (but
// the hidden ones, as ros2 node list)
function useNodeOptions(): { value: string; label: string }[] {
  const nodes = (useNodes(true) ?? []).filter((node) => !isHiddenNode(node));
  const muxes = muxCandidates(nodes);
  return [...muxes, ...nodes.filter((node) => !muxes.includes(node))].map((node) => ({ value: node, label: node }));
}

function useMuxControls(node: string): MuxControls {
  const connection = useConnection();
  const allowed = useMay('operator');
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => setPending(null), [node]);
  const send = useCallback(
    (key: string, control: MuxControl) => {
      setPending(key);
      connection
        .controlTwistMux(node, control)
        .catch((e: unknown) => notify(`${node}: ${e instanceof Error ? e.message : String(e)}`, 'error'))
        .finally(() => setPending((current) => (current === key ? null : current)));
    },
    [connection, node],
  );
  return { allowed, pending, send };
}

export interface ShownMux {
  node: string;
  // The twist_muxes to choose from, if it is not configured
  candidates: string[];
  // Without one, or while its configuration is not known, there is a message
  // instead of the diagram
  state: TwistMuxUpdate | null;
  message: { text: string; error: boolean } | null;
  now: number;
  // null: not shown
  controls: MuxControls | null;
  // What passes, or why nothing does
  line: ReturnType<typeof summary> | null;
  // twist_mux's own; level: 0 to 3, stale
  diagnostics: { level: number; label: string; title: string } | null;
}

// chosen: by hand, among several
export function useTwistMux(config: TwistMuxConfig, chosen = ''): ShownMux {
  const connection = useConnection();
  const configured = config.node.trim();
  const nodes = useNodes(!configured);
  const candidates = nodes ? muxCandidates(nodes) : [];
  // Auto: the graph's twist_mux; until there is one, the usual name, waited for
  const node = configured || chosen || candidates[0] || '/twist_mux';
  const [state, setState] = useState<TwistMuxUpdate | null>(null);
  useEffect(() => {
    setState(null);
    return connection.subscribeTwistMux(node, setState);
  }, [connection, node]);
  const connected = useConnectionStatus() === 'open';
  const controls = useMuxControls(node);
  // At each update too
  useServerNow(TICK_MS);
  const now = connection.serverNow();

  let message: ShownMux['message'] = null;
  if (!state) {
    message = { text: connected ? 'Connecting…' : 'Not connected to the robot', error: false };
  } else if (!state.configFrom) {
    message = state.found
      ? { text: state.problems[0] ?? `Reading the configuration of ${state.node}…`, error: false }
      : { text: `${state.node} is not in the ROS graph: is twist_mux running? Its node is chosen in edit mode.`, error: true };
  }
  // Of the node running
  const said = state?.found ? state.diagnostics : null;
  const level = said?.stale ? 3 : Math.min(3, Math.max(0, said?.level ?? 0));
  return {
    node,
    candidates: configured ? [] : candidates,
    state,
    message,
    now,
    // Missing in panels saved before it: on
    controls: config.controls !== false && state?.found ? controls : null,
    line: state?.configFrom ? summary(state, now) : null,
    diagnostics: said && {
      level,
      label: DIAGNOSTIC_LEVELS[level],
      title: `twist_mux’s diagnostics: ${DIAGNOSTIC_LEVELS[level]}${said.message ? `, ${said.message}` : ''}${said.priority !== null ? `. Current priority ${said.priority}` : ''}`,
    },
  };
}

export const twistMux: WidgetBase<TwistMuxConfig> = {
  type: 'twist-mux',
  name: 'Twist Mux',
  description:
    'A twist_mux as a multiplexer: which input passes, its locks, and the messages flowing through it. Locks its locks, and switches its joystick relay’s priority and turbo.',
  icon: TwistMuxIcon,
  defaultSize: { w: 10, h: 7 },
  minSize: { w: 4, h: 3 },
  roomy: true,
  properties: [
    {
      key: 'node',
      label: 'twist_mux node',
      kind: 'select',
      default: '',
      options: [{ value: '', label: 'Auto: the graph’s twist_mux' }],
      useOptions: useNodeOptions,
      help: 'Auto: the node named twist_mux, else one whose name has mux in it',
    },
    {
      key: 'animate',
      label: 'Animate the messages',
      kind: 'boolean',
      default: true,
      help: 'Each message moving along its wire, on to the output if it passes. Off, or with reduced motion: the wires only',
    },
    {
      key: 'controls',
      label: 'Controls',
      kind: 'boolean',
      default: true,
      help: 'For operators: a button on each lock, to lock or release it, and the joystick relay’s priority (Autonomous or Manual) and turbo steps, if one feeds the mux',
    },
  ],
};
