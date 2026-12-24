// The Terminal, on the page. xterm.js is large: its code (TerminalView.tsx) is
// only fetched when a panel shows a terminal.

import { lazy, Suspense } from 'react';

import { defineWidget, type WidgetProps } from '../types.ts';
import { terminal, type TerminalConfig } from './terminal.ts';

const TerminalView = lazy(() => import('./TerminalView.tsx'));

function TerminalWidget({ config, instance, panelId, editing }: WidgetProps<TerminalConfig>) {
  return (
    <Suspense fallback={<div className="widget-message">Loading the terminal…</div>}>
      <TerminalView config={config} panelId={panelId} widgetId={instance.id} editing={editing} />
    </Suspense>
  );
}

export const terminalWidget = defineWidget<TerminalConfig>({ ...terminal, component: TerminalWidget });
