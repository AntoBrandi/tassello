// The Twist Mux inspector (twist_mux.ts), drawn by the page

import { useSyncExternalStore } from 'react';

import { TwistMuxIcon } from '../../icons.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { RelayBar } from './MuxControls.tsx';
import { MuxDiagram } from './MuxDiagram.tsx';
import { typesText, typesTitle } from './model.ts';
import { twistMux, useTwistMux, type TwistMuxConfig } from './twist_mux.ts';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (listener) => {
      reducedMotion.addEventListener('change', listener);
      return () => reducedMotion.removeEventListener('change', listener);
    },
    () => reducedMotion.matches,
  );
}

function TwistMuxWidget({ config, updateConfig }: WidgetProps<TwistMuxConfig>) {
  const { node, candidates, state, message, now, controls, line, diagnostics } = useTwistMux(config);
  const reduced = usePrefersReducedMotion();
  return (
    <div className="mux">
      <div className="mux-toolbar">
        <TwistMuxIcon width={16} height={16} className="mux-toolbar-icon" />
        {candidates.length > 1 ? (
          <select
            className="mux-node-select"
            value={node}
            aria-label="twist_mux node"
            onChange={(e) => updateConfig({ node: e.target.value })}
          >
            {candidates.map((candidate) => (
              <option key={candidate} value={candidate}>
                {candidate}
              </option>
            ))}
          </select>
        ) : (
          <span className="mux-node" title={config.node.trim() ? node : `${node}: the graph’s twist_mux`}>
            {node}
          </span>
        )}
        {state && (state.inputType || state.outputType) && (
          <span className="mux-pill" title={typesTitle(state.inputType, state.outputType)}>
            {typesText(state.inputType, state.outputType)}
          </span>
        )}
        <span className="mux-spacer" />
        {diagnostics && (
          <span className={`mux-diag level-${diagnostics.level}`} title={diagnostics.title}>
            <span className="mux-diag-dot" aria-hidden="true" />
            {diagnostics.label}
          </span>
        )}
      </div>
      {controls && state?.relay && <RelayBar relay={state.relay} controls={controls} />}
      <div className="mux-body">
        {message && <p className={`mux-message${message.error ? ' error' : ''}`}>{message.text}</p>}
        {!message && state && <MuxDiagram state={state} now={now} animate={config.animate && !reduced} controls={controls} />}
      </div>
      {line && (
        <div className={`mux-status ${line.tone}`} title={line.text}>
          <span className="mux-status-dot" aria-hidden="true" />
          <span className="mux-status-text">{line.text}</span>
        </div>
      )}
    </div>
  );
}

export const twistMuxWidget = defineWidget<TwistMuxConfig>({ ...twistMux, component: TwistMuxWidget });
