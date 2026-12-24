// The page's Terminal (src/client/widgets/terminal), drawn natively

import { lazy, Suspense } from 'react';

import { terminal, type TerminalConfig } from '../../../src/client/widgets/terminal/terminal.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Message } from '../panels/Reached.tsx';

// With xterm.js, only when one is shown
const Terminal = lazy(() => import('./terminal/Terminal.tsx').then((part) => ({ default: part.Terminal })));

function TerminalWidget(props: WidgetProps<TerminalConfig>) {
  return (
    <Suspense fallback={<Message text="Loading the terminal…" />}>
      <Terminal {...props} />
    </Suspense>
  );
}

export const terminalWidget = defineWidget<TerminalConfig>({ ...terminal, component: TerminalWidget });
